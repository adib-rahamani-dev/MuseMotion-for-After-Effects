'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { MuseMotionMcpCore } = require('../../shared/mcp-core');

const { loadConfig, generateSecureToken, isLoopbackHost } = require('./config');
const { Logger } = require('./logger');
const {
  buildIdentityRegistry,
  extractTokenFromHeaders,
  hasRequiredScopes,
  isAccessAllowed,
  normalizeAccessMode,
  isAllowedLoopbackHostHeader,
  isAllowedOrigin,
  safeJsonParse,
  MemoryRateLimiter
} = require('./security');
const { TOOL_CATALOG, validateCommandRequest } = require('./tools/catalog');
const { upgradeToWebSocket } = require('./websocket');
const { CommandQueue } = require('./queue');
const { FrameStore } = require('./frame-store');
const { CloudRelayClient } = require('./relay-client');
const { ChatQueue } = require('./chat-queue');
const { LlmFallbackResponder } = require('./llm-fallback');
const { VoiceSttService } = require('./voice-stt');
const { PresetStore } = require('./preset-store');

const BRIDGE_VERSION = '1.0.0';
const MAX_HTTP_BODY_BYTES = 1 * 1024 * 1024; // 1 MB strict cap
const MAX_VOICE_BODY_BYTES = 14 * 1024 * 1024; // 14 MB cap for base64 audio
const MAX_CHAT_BODY_BYTES = 8 * 1024 * 1024; // 8 MB cap for chat messages with image frames

function readJsonBodyWithLimit(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        const err = new Error('Request body too large.');
        err.statusCode = 413;
        return reject(err);
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      const parsed = safeJsonParse(Buffer.concat(chunks).toString('utf8'));
      if (!parsed.ok) {
        const err = new Error(parsed.error || 'Invalid JSON body.');
        err.statusCode = 400;
        return reject(err);
      }
      resolve(parsed.value);
    });
    req.on('error', reject);
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_HTTP_BODY_BYTES) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const parsed = safeJsonParse(raw, { maxBytes: MAX_HTTP_BODY_BYTES });
      if (!parsed.ok) {
        reject(Object.assign(new Error(parsed.error), { statusCode: parsed.statusCode || 400 }));
        return;
      }
      resolve(parsed.value);
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'Pragma': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders
  });
  res.end(body);
}

class MuseMotionBridge {
  constructor(overrides = {}) {
    this.config = loadConfig(overrides);
    this.generatedTokenOnBoot = false;
    if (!this.config.token && !this.config.identities && !this.config.tokens) {
      this.config.token = generateSecureToken();
      this.generatedTokenOnBoot = true;
    }
    this.token = this.config.token || '';
    this.identityRegistry = buildIdentityRegistry({
      env: overrides.ignoreEnvIdentities ? {} : process.env,
      config: {
        token: this.token,
        identities: this.config.identities,
        tokens: this.config.tokens,
        deviceId: this.config.deviceId,
        legacyTokenRole: this.config.legacyTokenRole || 'owner'
      }
    });

    this.accessLevel = this.config.accessLevel; // Normalized 4-mode ID
    this.fullAccessExpiresAt = null;
    this.lastActivityAt = Date.now();
    this.allowedApps = Array.isArray(this.config.allowedApps) ? [...this.config.allowedApps] : ['After Effects', 'Adobe After Effects'];

    this.rateLimiter = new MemoryRateLimiter();
    this.logger = new Logger({
      logDir: overrides.disableFileLogging ? null : this.config.logDir,
      silent: Boolean(overrides.silent)
    });
    this.queue = new CommandQueue({
      maxQueueSize: this.config.maxQueueSize,
      commandTimeoutMs: this.config.commandTimeoutMs,
      renderTimeoutMs: this.config.renderTimeoutMs,
      commandTtlMs: this.config.commandTtlMs,
      approvalTtlMs: this.config.approvalTtlMs,
      maxRetries: this.config.maxRetries,
      approvalSecret: this.config.approvalSecret || this.token || generateSecureToken('mm_apr_')
    });
    this.frameStore = new FrameStore({
      frameTempDir: this.config.frameTempDir,
      cleanupAfterDelivery: this.config.frameCleanupAfterDelivery,
      frameTtlMs: this.config.frameTtlMs
    });
    this.chatQueue = new ChatQueue();
    this.chatSseClients = new Set();
    this.llmFallback = new LlmFallbackResponder({
      bridgeConfig: this.config,
      chatQueue: this.chatQueue,
      logger: this.logger,
      requestFn: overrides.llmRequestFn || null
    });
    this.voiceStt = new VoiceSttService({
      bridgeConfig: this.config,
      logger: this.logger,
      transcribeFn: overrides.voiceTranscribeFn || null
    });
    this.presetStore = new PresetStore({
      filePath: overrides.presetsFilePath || null
    });
    this.chatQueue.on('message_enqueued', (msg) => {
      this._broadcastChatSse('chat_message', msg);
      this.llmFallback.schedule(msg);
    });
    this.chatQueue.on('message_updated', (msg) => {
      this._broadcastChatSse('chat_reply', msg);
      if (msg.status === 'replied' || msg.status === 'failed' || msg.status === 'processing') {
        const sent = this._sendPanelMessage({ type: 'chat_reply', message: msg });
        if (!sent && msg.status !== 'processing') {
          this.logger.warn('PANEL_DISCONNECTED', {
            reason: 'chat_reply_deferred_panel_offline',
            chatId: msg.id,
            status: msg.status
          });
        }
      }
    });

    this.panelSocket = null;
    this.panelAuthenticated = false;
    this.panelMeta = {
      connected: false,
      aeVersion: null,
      platform: null,
      lastHeartbeatAt: null,
      projectSummary: null
    };

    this.companionSocket = null;
    this.companionAuthenticated = false;
    this.companionMeta = {
      connected: false,
      platform: null,
      lastHeartbeatAt: null,
      permissions: null,
      userInterrupted: false
    };

    this.server = null;
    this.heartbeatChecker = null;
    this.relayClient = null;

    this.queue.on('enqueued', (cmd) => {
      this._broadcastStateToWorkers();
      if (cmd.approvalState === 'pending') {
        this._sendPanelMessage({ type: 'approval_required', command: cmd });
        this._sendCompanionMessage({ type: 'overlay_state', state: 'waiting_approval', narrationFa: 'منتظر تأیید شما…' });
      }
      this._dispatchAll();
    });

    this.queue.on('updated', () => {
      this._broadcastStateToWorkers();
    });

    this.queue.on('control', (ctrl) => {
      const payload = {
        type: 'control_state',
        ...ctrl,
        accessLevel: this.accessLevel,
        accessMode: this.accessLevel,
        fullAccessExpiresAt: this.fullAccessExpiresAt,
        allowedApps: this.allowedApps
      };
      this._sendPanelMessage(payload);
      this._sendCompanionMessage(payload);
      if (!ctrl.paused && !ctrl.emergencyStopped) {
        this._dispatchAll();
      }
    });
  }

  async start() {
    const requestHandler = (req, res) => {
      this._handleHttp(req, res).catch((err) => {
        this.logger.error('http_unhandled_error', { error: err.message });
        if (!res.headersSent) {
          sendJson(res, err.statusCode || 500, { error: { code: 'INTERNAL_ERROR', message: err.message } });
        }
      });
    };

    if (this.config.tls && this.config.tls.enabled) {
      const cert = fs.readFileSync(this.config.tls.certPath);
      const key = fs.readFileSync(this.config.tls.keyPath);
      this.server = https.createServer({ cert, key }, requestHandler);
    } else {
      this.server = http.createServer(requestHandler);
    }

    this.server.on('upgrade', (req, socket, head) => {
      this._handleWsUpgrade(req, socket, head);
    });

    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.config.port, this.config.host, () => {
        this.server.removeListener('error', reject);
        resolve();
      });
    });

    const addr = this.server.address();
    this.port = addr.port;

    this.heartbeatChecker = setInterval(() => {
      this._checkHeartbeatsAndFullAccessExpiry();
    }, Math.min(this.config.heartbeatIntervalMs, 5000));
    if (this.heartbeatChecker.unref) this.heartbeatChecker.unref();

    this.logger.info('bridge_started', {
      host: this.config.host,
      port: this.port,
      tls: Boolean(this.config.tls && this.config.tls.enabled),
      accessMode: this.accessLevel,
      deviceId: this.config.deviceId
    });

    if (this.config.relayUrl) {
      this.relayClient = new CloudRelayClient({
        relayUrl: this.config.relayUrl,
        token: this.config.relayToken || this.token,
        deviceId: this.config.deviceId,
        allowLoopbackHttp: Boolean(this.config.allowLoopbackRelay),
        bridge: this
      });
      this.relayClient.start();
    }

    return {
      host: this.config.host,
      port: this.port,
      protocol: this.config.tls && this.config.tls.enabled ? 'https' : 'http'
    };
  }

  _checkHeartbeatsAndFullAccessExpiry() {
    const now = Date.now();
    this.queue.expireStaleCommands(now);

    if (this.panelSocket && this.panelMeta.lastHeartbeatAt) {
      const age = now - Date.parse(this.panelMeta.lastHeartbeatAt);
      if (age > this.config.heartbeatTimeoutMs) {
        this.logger.warn('panel_heartbeat_timeout', { ageMs: age });
        this.panelSocket.close(4001, 'Heartbeat timeout');
      }
    }
    if (this.companionSocket && this.companionMeta.lastHeartbeatAt) {
      const age = now - Date.parse(this.companionMeta.lastHeartbeatAt);
      if (age > this.config.heartbeatTimeoutMs) {
        this.logger.warn('companion_heartbeat_timeout', { ageMs: age });
        this.companionSocket.close(4001, 'Heartbeat timeout');
      }
    }

    // Automatic Full Access expiration (session limit OR inactivity timeout)
    if (this.accessLevel === 'full_access') {
      const sessionExpired = this.fullAccessExpiresAt && Date.parse(this.fullAccessExpiresAt) <= now;
      const idleExpired = this.config.fullAccessInactivityMs > 0 && (now - this.lastActivityAt) >= this.config.fullAccessInactivityMs;
      if (sessionExpired || idleExpired) {
        this.logger.warn('full_access_auto_expired', { reason: sessionExpired ? 'session_timeout' : 'inactivity_timeout' });
        this.accessLevel = 'api_edit';
        this.fullAccessExpiresAt = null;
        this._broadcastStateToWorkers();
      }
    }
  }

  async stop() {
    if (this.heartbeatChecker) {
      clearInterval(this.heartbeatChecker);
      this.heartbeatChecker = null;
    }
    if (this.panelSocket) {
      this.panelSocket.close(1001, 'Bridge shutting down');
      this.panelSocket = null;
    }
    if (this.companionSocket) {
      this.companionSocket.close(1001, 'Bridge shutting down');
      this.companionSocket = null;
    }
    if (this.relayClient) {
      this.relayClient.stop();
      this.relayClient = null;
    }
    this.queue.close();
    this.frameStore.close();
    this.llmFallback.close();
    for (const res of this.chatSseClients) {
      try { res.end(); } catch (_e) {}
    }
    this.chatSseClients.clear();
    if (this.server) {
      if (typeof this.server.closeAllConnections === 'function') {
        this.server.closeAllConnections();
      }
      await new Promise((resolve) => this.server.close(resolve));
      this.server = null;
    }
    this.logger.info('bridge_stopped');
  }

  activateEmergencyStop(reason = 'Emergency Stop activated.') {
    const cancelledCount = this.queue.emergencyStop(reason);
    // Always downgrade Full Access immediately on Emergency Stop!
    if (this.accessLevel === 'full_access' || this.accessLevel === 'guided_computer_use') {
      this.accessLevel = 'observe_only';
      this.fullAccessExpiresAt = null;
    }
    this._sendCompanionMessage({ type: 'emergency_stop', reason });
    this._broadcastStateToWorkers();
    this.logger.warn('emergency_stop_activated', { cancelledCount, reason });
    return cancelledCount;
  }

  _checkHostAndOrigin(req, res) {
    // DNS Rebinding protection when bound to loopback
    if (isLoopbackHost(this.config.host)) {
      if (!isAllowedLoopbackHostHeader(req.headers.host, this.port)) {
        this.logger.warn('dns_rebinding_blocked', { host: req.headers.host });
        sendJson(res, 403, { error: { code: 'INVALID_HOST', message: 'Host header rejected (DNS rebinding protection).' } });
        return false;
      }
    }

    // CSRF / Cross-Origin protection for browser requests
    const origin = req.headers.origin;
    if (origin) {
      const allowed = [
        `http://127.0.0.1:${this.port}`,
        `http://localhost:${this.port}`,
        `https://127.0.0.1:${this.port}`,
        `https://localhost:${this.port}`,
        ...(Array.isArray(this.config.allowedOrigins) ? this.config.allowedOrigins : [])
      ];
      // Allow CEP file:// origin only for local panel; reject arbitrary websites!
      if (!isAllowedOrigin(origin, allowed, { allowFileOrigin: true, allowNullOrigin: false })) {
        this.logger.warn('origin_blocked', { origin });
        sendJson(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin request blocked.' } });
        return false;
      }
    }
    return true;
  }

  _requireHttpAuth(req, res) {
    const remoteIp = (req.socket && req.socket.remoteAddress) || 'local';
    const rl = this.rateLimiter.check(`ip:${remoteIp}`, { limit: 240, windowMs: 60000 });
    if (!rl.ok) {
      sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { 'Retry-After': String(rl.retryAfterSec) });
      return null;
    }

    const provided = extractTokenFromHeaders(req.headers);
    const deviceHeader = req.headers['x-musemotion-device'] ? String(req.headers['x-musemotion-device']).trim() : null;
    const authRes = this.identityRegistry.authenticate(provided, { deviceId: deviceHeader });
    if (!authRes.ok) {
      this.logger.warn('auth_failed', { path: req.url, remote: remoteIp, reason: authRes.code });
      sendJson(res, 401, {
        error: {
          code: 'UNAUTHORIZED',
          message: 'Missing or invalid MuseMotion authentication token.'
        }
      });
      return null;
    }

    const idRl = this.rateLimiter.check(`id:${authRes.identity.id}`, { limit: 180, windowMs: 60000 });
    if (!idRl.ok) {
      sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'Identity rate limit exceeded.' } }, { 'Retry-After': String(idRl.retryAfterSec) });
      return null;
    }

    return authRes.identity;
  }

  async _handleHttp(req, res) {
    if (!this._checkHostAndOrigin(req, res)) return;

    const urlObj = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = urlObj.pathname;
    const method = req.method.toUpperCase();

    // Minimal unauthenticated liveness endpoint ONLY
    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true, service: 'musemotion-bridge', version: BRIDGE_VERSION });
    }

    if (method === 'OPTIONS') {
      return sendJson(res, 204, { ok: true });
    }

    // Never allow secrets in URL query parameters
    if (urlObj.searchParams.has('token') || urlObj.searchParams.has('api_key')) {
      return sendJson(res, 400, { error: { code: 'SECRET_IN_QUERY_FORBIDDEN', message: 'Never pass tokens in query strings.' } });
    }

    // Enforce JSON Content-Type for mutating requests with bodies
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (ct && !ct.includes('application/json')) {
        return sendJson(res, 415, { error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json.' } });
      }
    }

    const identity = this._requireHttpAuth(req, res);
    if (!identity) return;

    this._checkHeartbeatsAndFullAccessExpiry();

    if (pathname === '/mcp') {
      const sessionId = (req.headers && req.headers['mcp-session-id']) || crypto.randomUUID();
      res.setHeader('Mcp-Session-Id', sessionId);
      if (method === 'DELETE') {
        return sendJson(res, 200, { ok: true, sessionClosed: true, sessionId });
      }
      if (method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-cache'
        });
        res.write('event: endpoint\ndata: /mcp\n\n');
        res.end();
        return;
      }
      if (method !== 'POST') {
        return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST, GET, or DELETE.' } });
      }
      let parsedMcp;
      try {
        parsedMcp = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } });
      }
      const authToken = extractTokenFromHeaders(req.headers);
      const core = new MuseMotionMcpCore((bMethod, bPath, bBody, bHeaders = {}, timeoutMs = 35000) => new Promise((resolve, reject) => {
        const target = new URL(bPath, `http://${this.config.host}:${this.address().port}`);
        const payload = bBody !== null ? JSON.stringify(bBody) : null;
        const reqHdrs = { 'Accept': 'application/json', 'X-MuseMotion-Token': authToken, ...bHeaders };
        if (payload !== null) {
          reqHdrs['Content-Type'] = 'application/json';
          reqHdrs['Content-Length'] = Buffer.byteLength(payload);
        }
        const subReq = http.request(target, { method: bMethod, headers: reqHdrs, timeout: timeoutMs }, (subRes) => {
          const chunks = [];
          subRes.on('data', (c) => chunks.push(c));
          subRes.on('end', () => {
            try { resolve({ statusCode: subRes.statusCode, data: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }); }
            catch (_e) { resolve({ statusCode: subRes.statusCode, data: {} }); }
          });
        });
        subReq.on('error', reject);
        if (payload !== null) subReq.write(payload);
        subReq.end();
      }));
      const reply = await core.handleJsonRpc(parsedMcp);
      if (reply === null) {
        res.writeHead(202);
        res.end();
        return;
      }
      return sendJson(res, 200, reply);
    }

    if (method === 'GET' && pathname === '/api/status') {
      return sendJson(res, 200, {
        ok: true,
        version: BRIDGE_VERSION,
        deviceId: this.config.deviceId,
        accessLevel: this.accessLevel,
        accessMode: this.accessLevel,
        fullAccessExpiresAt: this.fullAccessExpiresAt,
        allowedApps: this.allowedApps,
        paused: this.queue.paused,
        emergencyStopped: this.queue.emergencyStopped,
        panel: this.panelMeta,
        companion: this.companionMeta,
        capabilities: {
          ae: Boolean(this.panelMeta.connected),
          avatar: Boolean(this.panelMeta.connected),
          computer: Boolean(this.companionMeta.connected),
          chat: true
        },
        chat: this.chatQueue.stats(),
        llmFallback: this.llmFallback.publicStatus(),
        queue: this.queue.stats()
      });
    }

    // === Bidirectional User Chat Queue Endpoints ===
    if (pathname === '/api/chat/stream' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, stats: this.chatQueue.stats() })}\n\n`);
      this.chatSseClients.add(res);
      this.chatQueue.recordAgentPoll();
      req.on('close', () => {
        this.chatSseClients.delete(res);
      });
      return;
    }

    if (pathname === '/api/chat/messages' && method === 'POST') {
      let body;
      try {
        body = await readJsonBodyWithLimit(req, MAX_CHAT_BODY_BYTES);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: { code: 'INVALID_BODY', message: err.message } });
      }
      const idemKey = (req.headers && req.headers['idempotency-key']) || body.idempotencyKey || null;
      const enq = this.chatQueue.enqueue({
        id: body.id || null,
        text: body.text,
        compContext: body.compContext || body.context || null,
        selectedLayers: body.selectedLayers || [],
        idempotencyKey: idemKey,
        source: body.source || identity.role || 'panel',
        mode: body.mode || 'chat',
        voice: body.voice || null,
        attachments: body.attachments || []
      });
      if (!enq.ok) {
        return sendJson(res, 400, { error: { code: enq.code, message: enq.message } });
      }
      if (!this._isPanelLive()) {
        this.logger.warn('PANEL_DISCONNECTED', { reason: 'chat_enqueued_while_panel_ws_offline', chatId: enq.message.id });
      }
      this.logger.info('chat_message_enqueued', { id: enq.message.id, deduplicated: enq.deduplicated });
      return sendJson(res, enq.deduplicated ? 200 : 202, {
        ok: true,
        deduplicated: enq.deduplicated,
        message: enq.message,
        agentListening: this.chatQueue.isAgentListening(),
        llmFallbackEnabled: this.llmFallback.cfg.enabled
      });
    }

    // === Voice Speech-to-Text Endpoints ===
    if (pathname === '/api/voice/status' && method === 'GET') {
      const st = await this.voiceStt.publicStatus();
      return sendJson(res, 200, { ok: true, ...st });
    }

    if (pathname === '/api/voice/transcribe' && method === 'POST') {
      let body;
      try {
        body = await readJsonBodyWithLimit(req, MAX_VOICE_BODY_BYTES);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: { code: 'INVALID_BODY', message: err.message } });
      }
      const tr = await this.voiceStt.transcribe({
        audioBase64: body.audioBase64 || body.audio || '',
        mimeType: body.mimeType || 'audio/wav',
        language: body.language || null
      });
      if (!tr.ok) {
        const status = tr.code === 'STT_NOT_CONFIGURED' ? 501 : (tr.code === 'AUDIO_TOO_LARGE' ? 413 : 400);
        return sendJson(res, status, { ok: false, error: { code: tr.code, message: tr.message } });
      }
      return sendJson(res, 200, tr);
    }

    if (pathname === '/api/voice/tts' && method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: { code: 'INVALID_BODY', message: err.message } });
      }
      const tts = await this.voiceStt.synthesizeSpeech({ text: body.text, voice: body.voice || null });
      if (!tts.ok) {
        const status = tts.code === 'TTS_NOT_CONFIGURED' ? 501 : 400;
        return sendJson(res, status, { ok: false, error: { code: tts.code, message: tts.message } });
      }
      return sendJson(res, 200, tts);
    }

    // === Preset & Effect-Chain Library Endpoints ===
    if (pathname === '/api/presets' && method === 'GET') {
      const cat = urlObj.searchParams.get('category') || null;
      return sendJson(res, 200, { ok: true, presets: this.presetStore.list(cat) });
    }

    if (pathname === '/api/presets' && method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: { code: 'INVALID_BODY', message: err.message } });
      }
      const added = this.presetStore.add(body);
      if (!added.ok) return sendJson(res, 400, { ok: false, error: { code: added.code, message: added.message } });
      return sendJson(res, 201, { ok: true, preset: added.preset });
    }

    const presetDelMatch = /^\/api\/presets\/([^/]+)$/.exec(pathname);
    if (presetDelMatch && method === 'DELETE') {
      const del = this.presetStore.remove(decodeURIComponent(presetDelMatch[1]));
      if (!del.ok) return sendJson(res, del.code === 'NOT_FOUND' ? 404 : 400, { ok: false, error: { code: del.code, message: del.message } });
      return sendJson(res, 200, del);
    }

    // === Safe Auto-Update Check Endpoint ===
    if (pathname === '/api/update/check' && method === 'GET') {
      const currentVersion = '0.1.0';
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        if (timer.unref) timer.unref();
        try {
          const r = await fetch('https://api.github.com/repos/adib-rahamani-dev/MuseMotion-for-After-Effects/releases/latest', {
            headers: { 'User-Agent': 'MuseMotion-Bridge' },
            signal: controller.signal
          });
          if (!r.ok) {
            return sendJson(res, 200, { ok: true, currentVersion, latestVersion: currentVersion, updateAvailable: false, source: 'no_release' });
          }
          const rel = await r.json();
          const tag = String(rel.tag_name || '').replace(/^v/i, '').trim() || currentVersion;
          return sendJson(res, 200, {
            ok: true,
            currentVersion,
            latestVersion: tag,
            updateAvailable: tag !== currentVersion,
            releaseUrl: rel.html_url || null
          });
        } finally {
          clearTimeout(timer);
        }
      } catch (_e) {
        return sendJson(res, 200, { ok: true, currentVersion, latestVersion: currentVersion, updateAvailable: false, offline: true });
      }
    }

    if (pathname === '/api/chat/messages' && method === 'GET') {
      const id = urlObj.searchParams.get('id');
      if (id) {
        const msg = this.chatQueue.get(id);
        if (!msg) return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Chat message not found.' } });
        return sendJson(res, 200, { ok: true, message: msg });
      }
      const status = urlObj.searchParams.get('status') || null;
      const limit = Number(urlObj.searchParams.get('limit') || 25);
      const markProcessing = urlObj.searchParams.get('markProcessing') === 'true';
      if (status === 'pending') {
        const messages = this.chatQueue.getPending({ limit, markProcessing, fromAgent: true });
        return sendJson(res, 200, { ok: true, count: messages.length, messages, stats: this.chatQueue.stats() });
      }
      const messages = this.chatQueue.listRecent({ limit, status });
      return sendJson(res, 200, { ok: true, count: messages.length, messages, stats: this.chatQueue.stats() });
    }

    const chatReplyMatch = /^\/api\/chat\/messages\/([^/]+)\/reply$/.exec(pathname);
    if ((pathname === '/api/chat/reply' || chatReplyMatch) && method === 'POST') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { error: { code: 'INVALID_BODY', message: err.message } });
      }
      const replyToId = chatReplyMatch ? decodeURIComponent(chatReplyMatch[1]) : (body.replyToId || body.id);
      const out = this.chatQueue.reply({
        replyToId,
        text: body.text !== undefined ? body.text : (body.reply || ''),
        status: body.status || 'replied',
        error: body.error || null,
        replyBy: body.replyBy || 'mcp_agent',
        toolSteps: Array.isArray(body.toolSteps) ? body.toolSteps : null,
        beforeImage: body.beforeImage || null,
        afterImage: body.afterImage || null,
        canUndo: Boolean(body.canUndo)
      });
      if (!out.ok) {
        return sendJson(res, 404, { error: { code: out.code, message: out.message } });
      }
      const panelLive = this._isPanelLive();
      this.logger.info('chat_reply_sent', { id: out.message.id, status: out.message.status, panelConnected: panelLive });
      return sendJson(res, 200, {
        ok: true,
        deliveredLive: panelLive,
        warning: panelLive ? null : 'PANEL_DISCONNECTED',
        message: out.message
      });
    }

    if (method === 'GET' && pathname === '/api/tools') {
      return sendJson(res, 200, {
        ok: true,
        accessLevel: this.accessLevel,
        accessMode: this.accessLevel,
        tools: Object.values(TOOL_CATALOG).map((t) => ({
          name: t.name,
          category: t.category,
          executor: t.executor,
          accessLevel: t.accessLevel,
          requiredScopes: t.requiredScopes,
          mutating: t.mutating,
          allowedAtCurrentLevel: isAccessAllowed(this.accessLevel, t.accessLevel),
          allowedForIdentity: hasRequiredScopes(identity.scopes, t.requiredScopes),
          description: t.description,
          inputSchema: t.inputSchema
        }))
      });
    }

    if (method === 'GET' && pathname === '/api/audit') {
      if (identity.role !== 'owner' && !hasRequiredScopes(identity.scopes, ['admin:manage'])) {
        return sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'Owner or admin scope required.' } });
      }
      const limit = Number(urlObj.searchParams.get('limit') || 100);
      return sendJson(res, 200, { ok: true, entries: this.logger.getRecentAudit(limit) });
    }

    if (method === 'GET' && pathname === '/api/commands') {
      const cmdId = urlObj.searchParams.get('id');
      if (cmdId) {
        const cmd = this.queue.get(cmdId);
        if (!cmd || (identity.role !== 'owner' && identity.role !== 'admin' && identity.role !== 'panel' && cmd.requesterId !== identity.id)) {
          return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Command not found.' } });
        }
        return sendJson(res, 200, { ok: true, command: cmd });
      }
      const limit = Math.min(Number(urlObj.searchParams.get('limit') || 50), 200);
      const recent = this.queue.listRecent(limit).filter((cmd) =>
        identity.role === 'owner' || identity.role === 'admin' || identity.role === 'panel' || cmd.requesterId === identity.id
      );
      return sendJson(res, 200, {
        ok: true,
        commands: recent,
        stats: this.queue.stats()
      });
    }

    if (method === 'POST' && pathname === '/api/commands') {
      const body = await readJsonBody(req);
      const validation = validateCommandRequest(body, {
        ...this.config,
        currentAccessMode: this.accessLevel
      });
      if (!validation.ok) {
        const status = ['ARBITRARY_SCRIPT_FORBIDDEN', 'UNSAFE_EXPRESSION', 'PATH_NOT_ALLOWED'].includes(validation.code) ? 403 : 400;
        this.logger.warn('command_rejected_validation', { code: validation.code, tool: body && body.tool, requesterId: identity.id });
        return sendJson(res, status, { error: { code: validation.code, message: validation.message } });
      }

      // Least-privilege scope check
      if (!hasRequiredScopes(identity.scopes, validation.toolDef.requiredScopes)) {
        this.logger.warn('command_blocked_scope', { tool: validation.toolDef.name, requesterId: identity.id });
        return sendJson(res, 403, {
          error: {
            code: 'INSUFFICIENT_SCOPE',
            message: `Identity "${identity.id}" lacks required scope(s) for "${validation.toolDef.name}".`
          }
        });
      }

      // 4-mode Access Level check
      if (!validation.arguments.dryRun && !isAccessAllowed(this.accessLevel, validation.toolDef.accessLevel)) {
        this.logger.warn('command_blocked_access_level', {
          tool: validation.toolDef.name,
          required: validation.toolDef.accessLevel,
          current: this.accessLevel
        });
        return sendJson(res, 403, {
          error: {
            code: 'ACCESS_LEVEL_DENIED',
            message: `Tool "${validation.toolDef.name}" requires access level "${validation.toolDef.accessLevel}", but current level is "${this.accessLevel}".`
          }
        });
      }

      this.lastActivityAt = Date.now();
      const idempotencyKey = req.headers['idempotency-key'] || body.idempotencyKey || null;
      const nonce = body.nonce || req.headers['x-musemotion-nonce'] || null;

      const enq = this.queue.enqueue({
        tool: validation.toolDef.name,
        arguments: validation.arguments,
        toolDef: validation.toolDef,
        requiresApproval: validation.requiresApproval,
        irreversible: validation.irreversible,
        destructive: validation.destructive,
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : null,
        nonce,
        requesterId: identity.id,
        requesterRole: identity.role,
        deviceId: this.config.deviceId,
        ttlMs: body.ttlMs,
        source: body.source || identity.role
      });

      if (!enq.ok) {
        return sendJson(res, enq.httpStatus || 400, { error: { code: enq.code, message: enq.message } });
      }

      this.logger.info('command_enqueued', {
        id: enq.command.id,
        tool: enq.command.tool,
        executor: enq.command.executor,
        requesterId: identity.id,
        deduplicated: enq.deduplicated,
        requiresApproval: enq.command.requiresApproval
      });

      const shouldWait = urlObj.searchParams.get('wait') === 'true' || body.wait === true;
      if (shouldWait && !enq.command.requiresApproval) {
        const waitMs = Math.min(Number(urlObj.searchParams.get('timeoutMs') || this.config.commandTimeoutMs + 2000), this.config.renderTimeoutMs);
        const settled = await this.queue.waitForCompletion(enq.command.id, waitMs);
        return sendJson(res, 200, { ok: true, deduplicated: enq.deduplicated, command: settled });
      }

      return sendJson(res, enq.deduplicated ? 200 : 202, {
        ok: true,
        deduplicated: enq.deduplicated,
        command: enq.command
      });
    }

    const cmdMatch = /^\/api\/commands\/([^/]+)(?:\/(approve|reject|cancel))?$/.exec(pathname);
    if (cmdMatch) {
      const cmdId = decodeURIComponent(cmdMatch[1]);
      const action = cmdMatch[2];
      const existing = this.queue.get(cmdId);

      if (!action && method === 'GET') {
        if (!existing || (identity.role !== 'owner' && identity.role !== 'admin' && identity.role !== 'panel' && existing.requesterId !== identity.id)) {
          return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Command not found.' } });
        }
        return sendJson(res, 200, { ok: true, command: existing });
      }

      if (action === 'approve' && method === 'POST') {
        if (!identity.canApprove || !hasRequiredScopes(identity.scopes, ['destructive:approve'])) {
          return sendJson(res, 403, { error: { code: 'APPROVAL_FORBIDDEN', message: 'This token is not authorized to approve commands.' } });
        }
        const body = await readJsonBody(req);
        const resApprove = this.queue.approve(cmdId, {
          expectedPayloadHash: body.payloadHash || null,
          approverId: identity.id
        });
        if (!resApprove.ok) {
          const st = resApprove.code === 'NOT_FOUND' ? 404 : (['PAYLOAD_HASH_MISMATCH', 'INVALID_STATE', 'ALREADY_APPROVED', 'COMMAND_EXPIRED'].includes(resApprove.code) ? 409 : 400);
          return sendJson(res, st, { error: { code: resApprove.code, message: resApprove.message } });
        }
        this.logger.info('command_approved', { id: cmdId, approverId: identity.id });
        this._dispatchAll();
        return sendJson(res, 200, { ok: true, command: resApprove.command });
      }

      if (action === 'reject' && method === 'POST') {
        if (!identity.canApprove || !hasRequiredScopes(identity.scopes, ['destructive:approve'])) {
          return sendJson(res, 403, { error: { code: 'APPROVAL_FORBIDDEN', message: 'This token is not authorized to reject commands.' } });
        }
        const body = await readJsonBody(req);
        const resReject = this.queue.reject(cmdId, body.reason || 'Rejected via API.');
        if (!resReject.ok) return sendJson(res, 400, { error: { code: resReject.code, message: resReject.message } });
        this.logger.info('command_rejected', { id: cmdId, approverId: identity.id });
        return sendJson(res, 200, { ok: true, command: resReject.command });
      }

      if (action === 'cancel' && method === 'POST') {
        if (!existing || (identity.role !== 'owner' && identity.role !== 'admin' && existing.requesterId !== identity.id)) {
          return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Command not found.' } });
        }
        const cancelled = this.queue.cancel(cmdId, 'Cancelled via API.');
        if (!cancelled) return sendJson(res, 400, { error: { code: 'INVALID_STATE', message: 'Command not found or not pending.' } });
        this.logger.info('command_cancelled', { id: cmdId, actorId: identity.id });
        return sendJson(res, 200, { ok: true, command: cancelled });
      }
    }

    const frameMatch = /^\/api\/frames\/([^/]+)$/.exec(pathname);
    if (frameMatch && method === 'GET') {
      if (!hasRequiredScopes(identity.scopes, ['composition:read'])) {
        return sendJson(res, 403, { error: { code: 'INSUFFICIENT_SCOPE', message: 'composition:read scope required.' } });
      }
      const frameId = decodeURIComponent(frameMatch[1]);
      const loaded = this.frameStore.getFrame(frameId);
      if (!loaded) {
        return sendJson(res, 404, { error: { code: 'FRAME_NOT_FOUND', message: 'Captured frame not found or already cleaned up.' } });
      }
      const format = urlObj.searchParams.get('format');
      if (format === 'json') {
        const b64 = loaded.buffer.toString('base64');
        this.frameStore.markDelivered(frameId);
        return sendJson(res, 200, {
          ok: true,
          frameId,
          mimeType: loaded.record.mimeType,
          width: loaded.record.width,
          height: loaded.record.height,
          compName: loaded.record.compName,
          time: loaded.record.time,
          sizeBytes: loaded.record.sizeBytes,
          cleanedUp: this.config.frameCleanupAfterDelivery,
          base64: b64
        });
      }
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': loaded.buffer.length,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.end(loaded.buffer, () => {
        this.frameStore.markDelivered(frameId);
      });
      return;
    }

    // Session & safety controls (require session-controller role!)
    if (pathname.startsWith('/api/control/')) {
      if (!identity.canControlSession) {
        return sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'This token cannot modify session control or access modes.' } });
      }

      if (method === 'POST' && pathname === '/api/control/pause') {
        this.queue.pause('Paused via control API.');
        this.logger.info('bridge_paused', { actorId: identity.id });
        return sendJson(res, 200, { ok: true, paused: true });
      }

      if (method === 'POST' && pathname === '/api/control/resume') {
        const ok = this.queue.resume();
        if (!ok) {
          return sendJson(res, 423, { error: { code: 'EMERGENCY_STOP_ACTIVE', message: 'Cannot resume while Emergency Stop is active.' } });
        }
        this.companionMeta.userInterrupted = false;
        this.logger.info('bridge_resumed', { actorId: identity.id });
        return sendJson(res, 200, { ok: true, paused: false });
      }

      if (method === 'POST' && pathname === '/api/control/emergency-stop') {
        const cancelledCount = this.activateEmergencyStop('Emergency Stop via API.');
        return sendJson(res, 200, { ok: true, emergencyStopped: true, accessMode: this.accessLevel, cancelledCount });
      }

      if (method === 'POST' && pathname === '/api/control/clear-emergency-stop') {
        this.queue.clearEmergencyStop();
        this.logger.info('emergency_stop_cleared', { actorId: identity.id });
        return sendJson(res, 200, { ok: true, emergencyStopped: false });
      }

      if (method === 'POST' && (pathname === '/api/control/revoke-full-access' || pathname === '/api/control/downgrade')) {
        const body = await readJsonBody(req);
        const requested = normalizeAccessMode(body.accessLevel || body.accessMode) || 'observe_only';
        this.accessLevel = requested === 'full_access' ? 'api_edit' : requested;
        this.fullAccessExpiresAt = null;
        this.logger.info('access_downgraded', { accessMode: this.accessLevel, actorId: identity.id });
        this._broadcastStateToWorkers();
        return sendJson(res, 200, { ok: true, accessLevel: this.accessLevel, accessMode: this.accessLevel });
      }

      if (method === 'POST' && pathname === '/api/control/access-level') {
        const body = await readJsonBody(req);
        const normalized = normalizeAccessMode(body.accessLevel || body.accessMode);
        if (!normalized) {
          return sendJson(res, 400, {
            error: {
              code: 'INVALID_ACCESS_LEVEL',
              message: 'accessLevel must be observe_only, api_edit, guided_computer_use, or full_access (legacy aliases read_only, safe_edit, full_control supported).'
            }
          });
        }
        if (normalized === 'full_access') {
          if (body.confirmFullAccess === false) {
            return sendJson(res, 400, { error: { code: 'CONFIRMATION_REQUIRED', message: 'Full Access requires deliberate activation.' } });
          }
          const durationMs = Math.max(
            60000,
            Math.min(Number(body.sessionDurationMs) || this.config.fullAccessMaxDurationMs, 60 * 60 * 1000)
          );
          this.fullAccessExpiresAt = new Date(Date.now() + durationMs).toISOString();
          this.lastActivityAt = Date.now();
        } else {
          this.fullAccessExpiresAt = null;
        }
        if (Array.isArray(body.allowedApps)) {
          this.allowedApps = body.allowedApps.filter((a) => typeof a === 'string' && a.trim()).slice(0, 20);
        }
        this.accessLevel = normalized;
        this.logger.info('access_level_changed', { accessMode: this.accessLevel, fullAccessExpiresAt: this.fullAccessExpiresAt, actorId: identity.id });
        this._broadcastStateToWorkers();
        return sendJson(res, 200, {
          ok: true,
          accessLevel: this.accessLevel,
          accessMode: this.accessLevel,
          fullAccessExpiresAt: this.fullAccessExpiresAt,
          allowedApps: this.allowedApps
        });
      }
    }

    if (method === 'POST' && pathname === '/api/auth/rotate') {
      if (identity.role !== 'owner' && !hasRequiredScopes(identity.scopes, ['admin:manage'])) {
        return sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'Owner or admin role required to rotate credentials.' } });
      }
      const newToken = generateSecureToken();
      this.token = newToken;
      this.identityRegistry = buildIdentityRegistry({
        env: {},
        config: {
          token: newToken,
          identities: this.config.identities,
          tokens: this.config.tokens,
          deviceId: this.config.deviceId,
          legacyTokenRole: 'owner'
        }
      });
      this._persistRotatedTokenIfConfigured(newToken);
      this.logger.info('auth_token_rotated', { actorId: identity.id });
      return sendJson(res, 200, {
        ok: true,
        token: newToken,
        message: 'Token rotated. Update clients and CEP panel with the new token.'
      });
    }

    if (method === 'POST' && pathname === '/api/auth/revoke') {
      if (identity.role !== 'owner' && !hasRequiredScopes(identity.scopes, ['admin:manage'])) {
        return sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'Owner or admin role required to revoke tokens.' } });
      }
      const body = await readJsonBody(req);
      const target = body.tokenHash || body.token;
      if (!target) {
        return sendJson(res, 400, { error: { code: 'INVALID_REQUEST', message: 'Provide tokenHash or token.' } });
      }
      this.identityRegistry.revokeToken(target);
      this.logger.warn('auth_token_revoked', { actorId: identity.id });
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  }

  _persistRotatedTokenIfConfigured(newToken) {
    try {
      const cfgPath = this.config.privateConfigPath;
      if (!cfgPath) return;
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true, mode: 0o700 });
      let current = {};
      if (fs.existsSync(cfgPath)) {
        current = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      }
      current.token = newToken;
      fs.writeFileSync(cfgPath, JSON.stringify(current, null, 2), { mode: 0o600 });
    } catch (_err) {}
  }

  _handleWsUpgrade(req, socket, head) {
    // DNS rebinding + Origin check for WebSocket handshake
    if (isLoopbackHost(this.config.host) && !isAllowedLoopbackHostHeader(req.headers.host, this.port)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      const allowed = [
        `http://127.0.0.1:${this.port}`,
        `http://localhost:${this.port}`,
        `https://127.0.0.1:${this.port}`,
        `https://localhost:${this.port}`,
        ...(Array.isArray(this.config.allowedOrigins) ? this.config.allowedOrigins : [])
      ];
      if (!isAllowedOrigin(origin, allowed, { allowFileOrigin: true, allowNullOrigin: false })) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    const urlObj = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const isPanel = urlObj.pathname === '/ws/panel';
    const isCompanion = urlObj.pathname === '/ws/companion';
    if (!isPanel && !isCompanion) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const headerToken = extractTokenFromHeaders(req.headers);
    let handshakeIdentity = null;
    if (headerToken) {
      const auth = this.identityRegistry.authenticate(headerToken);
      if (!auth.ok) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      handshakeIdentity = auth.identity;
    }

    const ws = upgradeToWebSocket(req, socket, head);
    if (!ws) return;
    ws.on('error', () => {});

    let connIdentity = handshakeIdentity;

    const authTimeout = setTimeout(() => {
      if (!connIdentity) {
        ws.close(4003, 'Authentication timeout');
      }
    }, 5000);
    if (authTimeout.unref) authTimeout.unref();

    const attachWorker = (meta = {}) => {
      if (isPanel) {
        if (this.panelSocket && this.panelSocket !== ws) {
          this.panelSocket.close(4000, 'Replaced by newer CEP panel connection');
        }
        this.panelSocket = ws;
        this.panelAuthenticated = true;
        this.panelMeta = {
          connected: true,
          aeVersion: meta.aeVersion || null,
          platform: meta.platform || null,
          lastHeartbeatAt: new Date().toISOString(),
          projectSummary: meta.projectSummary || null
        };
        this.logger.info('panel_connected', { aeVersion: this.panelMeta.aeVersion, platform: this.panelMeta.platform });
        ws.sendJson({
          type: 'welcome',
          version: BRIDGE_VERSION,
          accessLevel: this.accessLevel,
          accessMode: this.accessLevel,
          fullAccessExpiresAt: this.fullAccessExpiresAt,
          allowedApps: this.allowedApps,
          paused: this.queue.paused,
          emergencyStopped: this.queue.emergencyStopped,
          companionConnected: Boolean(this.companionMeta.connected),
          relayHandledByBridge: Boolean(this.relayClient),
          pendingApprovals: this.queue.listByStatus('pending').filter((c) => c.approvalState === 'pending')
        });
        if (this.relayClient) this.relayClient.sendHeartbeat();
      } else {
        if (this.companionSocket && this.companionSocket !== ws) {
          this.companionSocket.close(4000, 'Replaced by newer Desktop Companion connection');
        }
        this.companionSocket = ws;
        this.companionAuthenticated = true;
        this.companionMeta = {
          connected: true,
          platform: meta.platform || null,
          lastHeartbeatAt: new Date().toISOString(),
          permissions: meta.permissions || null,
          userInterrupted: false
        };
        this.logger.info('companion_connected', { platform: this.companionMeta.platform });
        ws.sendJson({
          type: 'welcome',
          version: BRIDGE_VERSION,
          accessMode: this.accessLevel,
          fullAccessExpiresAt: this.fullAccessExpiresAt,
          allowedApps: this.allowedApps,
          allowedPaths: this.config.allowedPaths,
          paused: this.queue.paused,
          emergencyStopped: this.queue.emergencyStopped
        });
        this._broadcastStateToWorkers();
      }
      this._dispatchAll();
    };

    if (connIdentity) {
      attachWorker({});
    }

    ws.on('message', (raw) => {
      const parsed = safeJsonParse(raw, { maxBytes: 20 * 1024 * 1024 });
      if (!parsed.ok) {
        ws.sendJson({ type: 'error', code: 'INVALID_JSON', message: 'Invalid or unsafe WebSocket JSON message.' });
        return;
      }
      const msg = parsed.value;

      if (!connIdentity) {
        if (msg.type === 'auth') {
          const auth = this.identityRegistry.authenticate(msg.token);
          if (auth.ok) {
            connIdentity = auth.identity;
            clearTimeout(authTimeout);
            attachWorker(msg);
            return;
          }
        }
        this.logger.warn(isPanel ? 'panel_ws_auth_failed' : 'companion_ws_auth_failed');
        ws.close(4001, 'Invalid authentication token');
        return;
      }

      if (isPanel) {
        this._onPanelMessage(ws, msg, connIdentity);
      } else {
        this._onCompanionMessage(ws, msg, connIdentity);
      }
    });

    ws.on('close', (code, reason) => {
      clearTimeout(authTimeout);
      if (isPanel && this.panelSocket === ws) {
        this.panelSocket = null;
        this.panelAuthenticated = false;
        this.panelMeta.connected = false;
        this.logger.warn('panel_disconnected', { code, reason });
        this.queue.handleWorkerDisconnect('panel');
        if (this.relayClient) this.relayClient.notifyOffline('panel_disconnected');
      } else if (isCompanion && this.companionSocket === ws) {
        this.companionSocket = null;
        this.companionAuthenticated = false;
        this.companionMeta.connected = false;
        this.logger.warn('companion_disconnected', { code, reason });
        this.queue.handleWorkerDisconnect('computer');
        this._broadcastStateToWorkers();
      }
    });
  }

  _onPanelMessage(ws, msg, identity) {
    if (!msg || typeof msg !== 'object' || this.panelSocket !== ws) return;

    if (msg.type === 'heartbeat') {
      this.panelMeta.lastHeartbeatAt = new Date().toISOString();
      if (msg.aeVersion) this.panelMeta.aeVersion = msg.aeVersion;
      if (msg.platform) this.panelMeta.platform = msg.platform;
      if (msg.projectSummary !== undefined) this.panelMeta.projectSummary = msg.projectSummary;
      ws.sendJson({ type: 'heartbeat_ack', ts: this.panelMeta.lastHeartbeatAt });
      return;
    }

    if (msg.type === 'command_ack') {
      this.queue.markEvalStarted(msg.id);
      return;
    }

    if (msg.type === 'command_result') {
      const result = msg.result || {};
      if (msg.frameBase64 && result.data) {
        try {
          const saved = this.frameStore.saveFromBase64(msg.frameBase64, result.data);
          result.data.frameId = saved.frameId;
          result.data.frameUrl = `/api/frames/${saved.frameId}`;
          result.data.sizeBytes = saved.sizeBytes;
          result.data.imageBase64 = msg.frameBase64;
          result.data.mimeType = result.data.mimeType || 'image/png';
          delete result.data.tempFilePath;
        } catch (err) {
          this.logger.error('frame_save_failed', { id: msg.id, error: err.message });
        }
      } else if (result.data && result.data.tempFilePath && fs.existsSync(result.data.tempFilePath)) {
        try {
          const buf = fs.readFileSync(result.data.tempFilePath);
          const b64 = buf.toString('base64');
          const saved = this.frameStore.saveFromBase64(b64, result.data);
          result.data.frameId = saved.frameId;
          result.data.frameUrl = `/api/frames/${saved.frameId}`;
          result.data.sizeBytes = saved.sizeBytes;
          result.data.imageBase64 = b64;
          result.data.mimeType = result.data.mimeType || 'image/png';
          try { fs.unlinkSync(result.data.tempFilePath); } catch (_u) {}
          delete result.data.tempFilePath;
        } catch (err) {
          this.logger.error('frame_read_failed', { id: msg.id, error: err.message });
        }
      } else if (result.data && Array.isArray(result.data.frames)) {
        for (const fr of result.data.frames) {
          if (fr && fr.tempFilePath && fs.existsSync(fr.tempFilePath)) {
            try {
              const buf = fs.readFileSync(fr.tempFilePath);
              const b64 = buf.toString('base64');
              const saved = this.frameStore.saveFromBase64(b64, fr);
              fr.frameId = saved.frameId;
              fr.frameUrl = `/api/frames/${saved.frameId}`;
              fr.sizeBytes = saved.sizeBytes;
              fr.imageBase64 = b64;
              fr.mimeType = fr.mimeType || 'image/png';
              try { fs.unlinkSync(fr.tempFilePath); } catch (_u) {}
              delete fr.tempFilePath;
            } catch (_e) {}
          }
        }
      }
      const updated = this.queue.completeFromWorker(msg.id, result);
      this.logger.info('command_finished', {
        id: msg.id,
        status: updated ? updated.status : 'unknown',
        changed: result.changed || 0,
        skipped: result.skipped || 0
      });
      this._dispatchAll();
      return;
    }

    if (msg.type === 'approval_decision') {
      if (msg.approved) {
        const res = this.queue.approve(msg.id, {
          expectedPayloadHash: msg.payloadHash || null,
          approverId: identity.id || 'cep_panel'
        });
        if (res.ok) {
          this.logger.info('command_approved_by_panel', { id: msg.id });
          this._dispatchAll();
        }
      } else {
        const res = this.queue.reject(msg.id, msg.reason || 'Rejected by user in After Effects panel.');
        if (res.ok) this.logger.info('command_rejected_by_panel', { id: msg.id });
      }
      return;
    }

    if (msg.type === 'chat_message') {
      const enq = this.chatQueue.enqueue({
        id: msg.id || null,
        text: msg.text,
        compContext: msg.compContext || this.panelMeta.projectSummary || null,
        selectedLayers: msg.selectedLayers || [],
        idempotencyKey: msg.idempotencyKey || null,
        source: 'panel_ws'
      });
      ws.sendJson({
        type: 'chat_ack',
        ok: enq.ok,
        deduplicated: Boolean(enq.deduplicated),
        message: enq.message || null,
        error: enq.ok ? null : enq.message
      });
      return;
    }

    if (msg.type === 'control') {
      this._handleWorkerControlMessage(msg, 'panel');
    }
  }

  _broadcastChatSse(eventName, payload) {
    if (!this.chatSseClients || this.chatSseClients.size === 0) return;
    const chunk = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of this.chatSseClients) {
      try { res.write(chunk); } catch (_e) { this.chatSseClients.delete(res); }
    }
  }

  _onCompanionMessage(ws, msg) {
    if (!msg || typeof msg !== 'object' || this.companionSocket !== ws) return;

    if (msg.type === 'heartbeat') {
      this.companionMeta.lastHeartbeatAt = new Date().toISOString();
      if (msg.platform) this.companionMeta.platform = msg.platform;
      if (msg.permissions) this.companionMeta.permissions = msg.permissions;
      ws.sendJson({ type: 'heartbeat_ack', ts: this.companionMeta.lastHeartbeatAt });
      return;
    }

    if (msg.type === 'command_ack') {
      this.queue.markEvalStarted(msg.id);
      return;
    }

    if (msg.type === 'command_result') {
      const result = msg.result || {};
      const updated = this.queue.completeFromWorker(msg.id, result);
      this.logger.info('computer_command_finished', { id: msg.id, status: updated ? updated.status : 'unknown' });
      this._dispatchAll();
      return;
    }

    if (msg.type === 'user_interrupted') {
      this.companionMeta.userInterrupted = true;
      this.queue.pause('User took physical control of mouse/keyboard.');
      this._sendPanelMessage({
        type: 'companion_event',
        event: 'user_interrupted',
        messageFa: 'کنترل ماوس یا کیبورد به دست شما برگشت؛ Muse بلافاصله مکث کرد.'
      });
      this.logger.warn('companion_user_interrupted', { reason: msg.reason || 'physical_input' });
      return;
    }

    if (msg.type === 'overlay_avatar_sync') {
      this._sendPanelMessage({
        type: 'companion_avatar_sync',
        state: msg.state,
        message: msg.message || ''
      });
      return;
    }

    if (msg.type === 'control') {
      this._handleWorkerControlMessage(msg, 'companion');
    }
  }

  _handleWorkerControlMessage(msg, source) {
    if (msg.action === 'pause') {
      this.queue.pause(`Paused by ${source}.`);
      this.logger.info(`${source}_paused_bridge`);
    } else if (msg.action === 'resume') {
      this.companionMeta.userInterrupted = false;
      this.queue.resume();
      this.logger.info(`${source}_resumed_bridge`);
    } else if (msg.action === 'emergency_stop') {
      this.activateEmergencyStop(`Emergency Stop triggered from ${source}.`);
    } else if (msg.action === 'clear_emergency_stop') {
      this.queue.clearEmergencyStop();
      this.logger.info(`${source}_cleared_emergency_stop`);
    } else if (msg.action === 'revoke_full_access' || msg.action === 'downgrade_access') {
      this.accessLevel = normalizeAccessMode(msg.accessLevel) || 'observe_only';
      if (this.accessLevel === 'full_access') this.accessLevel = 'api_edit';
      this.fullAccessExpiresAt = null;
      this._broadcastStateToWorkers();
    } else if (msg.action === 'set_access_level') {
      const norm = normalizeAccessMode(msg.accessLevel || msg.accessMode);
      if (norm) {
        this.accessLevel = norm;
        if (norm === 'full_access') {
          const durationMs = Math.max(60000, Math.min(Number(msg.sessionDurationMs) || this.config.fullAccessMaxDurationMs, 60 * 60 * 1000));
          this.fullAccessExpiresAt = new Date(Date.now() + durationMs).toISOString();
          this.lastActivityAt = Date.now();
        } else {
          this.fullAccessExpiresAt = null;
        }
        this.logger.info(`${source}_changed_access_level`, { accessMode: this.accessLevel });
        this._broadcastStateToWorkers();
      }
    }
  }

  _isPanelLive() {
    if (!this.panelMeta.connected || !this.panelSocket || !this.panelAuthenticated) return false;
    if (typeof this.panelSocket.isWritable === 'function') {
      return this.panelSocket.isWritable();
    }
    return !this.panelSocket.closed;
  }

  _isCompanionLive() {
    if (!this.companionMeta.connected || !this.companionSocket || !this.companionAuthenticated) return false;
    if (typeof this.companionSocket.isWritable === 'function') {
      return this.companionSocket.isWritable();
    }
    return !this.companionSocket.closed;
  }

  _sendPanelMessage(payload) {
    if (this._isPanelLive()) {
      return this.panelSocket.sendJson(payload);
    }
    return false;
  }

  _sendCompanionMessage(payload) {
    if (this._isCompanionLive()) {
      return this.companionSocket.sendJson(payload);
    }
    return false;
  }

  _broadcastStateToWorkers() {
    const stateMsg = {
      type: 'state_update',
      accessLevel: this.accessLevel,
      accessMode: this.accessLevel,
      fullAccessExpiresAt: this.fullAccessExpiresAt,
      allowedApps: this.allowedApps,
      paused: this.queue.paused,
      emergencyStopped: this.queue.emergencyStopped,
      companionConnected: Boolean(this.companionMeta.connected),
      userInterrupted: Boolean(this.companionMeta.userInterrupted),
      queue: this.queue.stats(),
      pendingApprovals: this.queue.listByStatus('pending').filter((c) => c.approvalState === 'pending')
    };
    this._sendPanelMessage(stateMsg);
    this._sendCompanionMessage(stateMsg);
  }

  _dispatchAll() {
    this._dispatchPanelNext();
    this._dispatchCompanionNext();
  }

  _dispatchPanelNext() {
    if (!this.panelSocket || !this.panelAuthenticated) return;
    const next = this.queue.getNextDispatchable('panel');
    if (!next) return;

    const running = this.queue.markRunning(next.id);
    if (!running) return;

    const msgType = running.category === 'avatar' ? 'avatar_command' : 'execute_command';
    const sent = this._sendPanelMessage({
      type: msgType,
      command: {
        id: running.id,
        tool: running.tool,
        arguments: running.arguments,
        payloadHash: running.payloadHash,
        requiresApproval: running.requiresApproval
      }
    });

    if (!sent) {
      this.queue.handleWorkerDisconnect('panel');
    }
  }

  _dispatchCompanionNext() {
    if (!this.companionSocket || !this.companionAuthenticated) return;
    const next = this.queue.getNextDispatchable('computer');
    if (!next) return;

    const running = this.queue.markRunning(next.id);
    if (!running) return;

    const sent = this._sendCompanionMessage({
      type: 'execute_computer_command',
      command: {
        id: running.id,
        tool: running.tool,
        arguments: running.arguments,
        payloadHash: running.payloadHash,
        accessMode: this.accessLevel,
        allowedApps: this.allowedApps
      }
    });

    if (!sent) {
      this.queue.handleWorkerDisconnect('computer');
    }
  }
}

module.exports = {
  MuseMotionBridge,
  BRIDGE_VERSION
};
