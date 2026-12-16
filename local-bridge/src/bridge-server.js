'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const { loadConfig, generateSecureToken } = require('./config');
const { Logger } = require('./logger');
const { constantTimeTokenMatch, extractTokenFromHeaders, isAccessAllowed } = require('./security');
const { TOOL_CATALOG, validateCommandRequest } = require('./tools/catalog');
const { upgradeToWebSocket } = require('./websocket');
const { CommandQueue } = require('./queue');
const { FrameStore } = require('./frame-store');
const { CloudRelayClient } = require('./relay-client');

const BRIDGE_VERSION = '0.1.0';
const MAX_HTTP_BODY_BYTES = 2 * 1024 * 1024;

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
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_err) {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

class MuseMotionBridge {
  constructor(overrides = {}) {
    this.config = loadConfig(overrides);
    this.generatedTokenOnBoot = false;
    if (!this.config.token) {
      this.config.token = generateSecureToken();
      this.generatedTokenOnBoot = true;
    }
    this.token = this.config.token;
    this.accessLevel = this.config.accessLevel;

    this.logger = new Logger({
      logDir: overrides.disableFileLogging ? null : this.config.logDir,
      silent: Boolean(overrides.silent)
    });
    this.queue = new CommandQueue({
      maxQueueSize: this.config.maxQueueSize,
      commandTimeoutMs: this.config.commandTimeoutMs,
      renderTimeoutMs: this.config.renderTimeoutMs,
      maxRetries: this.config.maxRetries
    });
    this.frameStore = new FrameStore({
      frameTempDir: this.config.frameTempDir,
      cleanupAfterDelivery: this.config.frameCleanupAfterDelivery,
      frameTtlMs: this.config.frameTtlMs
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

    this.server = null;
    this.heartbeatChecker = null;

    this.queue.on('enqueued', (cmd) => {
      this._broadcastStateToPanel();
      if (cmd.approvalState === 'pending') {
        this._sendPanelMessage({ type: 'approval_required', command: cmd });
      }
      this._dispatchNext();
    });

    this.queue.on('updated', () => {
      this._broadcastStateToPanel();
    });

    this.queue.on('control', (ctrl) => {
      this._sendPanelMessage({ type: 'control_state', ...ctrl, accessLevel: this.accessLevel });
      if (!ctrl.paused && !ctrl.emergencyStopped) {
        this._dispatchNext();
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
      if (this.panelSocket && this.panelMeta.lastHeartbeatAt) {
        const age = Date.now() - Date.parse(this.panelMeta.lastHeartbeatAt);
        if (age > this.config.heartbeatTimeoutMs) {
          this.logger.warn('panel_heartbeat_timeout', { ageMs: age });
          this.panelSocket.close(4001, 'Heartbeat timeout');
        }
      }
    }, Math.min(this.config.heartbeatIntervalMs, 5000));
    if (this.heartbeatChecker.unref) this.heartbeatChecker.unref();

    this.logger.info('bridge_started', {
      host: this.config.host,
      port: this.port,
      tls: Boolean(this.config.tls && this.config.tls.enabled),
      accessLevel: this.accessLevel
    });

    if (this.config.relayUrl) {
      this.relayClient = new CloudRelayClient({
        relayUrl: this.config.relayUrl,
        token: this.token,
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

  async stop() {
    if (this.heartbeatChecker) {
      clearInterval(this.heartbeatChecker);
      this.heartbeatChecker = null;
    }
    if (this.panelSocket) {
      this.panelSocket.close(1001, 'Bridge shutting down');
      this.panelSocket = null;
    }
    if (this.relayClient) {
      this.relayClient.stop();
      this.relayClient = null;
    }
    this.queue.close();
    this.frameStore.close();
    if (this.server) {
      if (typeof this.server.closeAllConnections === 'function') {
        this.server.closeAllConnections();
      }
      await new Promise((resolve) => this.server.close(resolve));
      this.server = null;
    }
    this.logger.info('bridge_stopped');
  }

  _requireHttpAuth(req, res) {
    const provided = extractTokenFromHeaders(req.headers);
    if (!constantTimeTokenMatch(provided, this.token)) {
      this.logger.warn('auth_failed', { path: req.url, remote: req.socket.remoteAddress });
      sendJson(res, 401, {
        error: {
          code: 'UNAUTHORIZED',
          message: 'Missing or invalid MuseMotion authentication token.'
        }
      });
      return false;
    }
    return true;
  }

  async _handleHttp(req, res) {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    const method = req.method.toUpperCase();

    // Minimal unauthenticated liveness endpoint
    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true, service: 'musemotion-bridge', version: BRIDGE_VERSION });
    }

    // All other endpoints require valid token
    if (!this._requireHttpAuth(req, res)) {
      return;
    }

    if (method === 'GET' && pathname === '/api/status') {
      return sendJson(res, 200, {
        ok: true,
        version: BRIDGE_VERSION,
        accessLevel: this.accessLevel,
        paused: this.queue.paused,
        emergencyStopped: this.queue.emergencyStopped,
        panel: this.panelMeta,
        queue: this.queue.stats()
      });
    }

    if (method === 'GET' && pathname === '/api/tools') {
      return sendJson(res, 200, {
        ok: true,
        accessLevel: this.accessLevel,
        tools: Object.values(TOOL_CATALOG).map((t) => ({
          name: t.name,
          category: t.category,
          accessLevel: t.accessLevel,
          mutating: t.mutating,
          allowedAtCurrentLevel: isAccessAllowed(this.accessLevel, t.accessLevel),
          description: t.description,
          inputSchema: t.inputSchema
        }))
      });
    }

    if (method === 'GET' && pathname === '/api/commands') {
      const limit = Math.min(Number(urlObj.searchParams.get('limit') || 50), 200);
      return sendJson(res, 200, {
        ok: true,
        commands: this.queue.listRecent(limit),
        stats: this.queue.stats()
      });
    }

    if (method === 'POST' && pathname === '/api/commands') {
      const body = await readJsonBody(req);
      const validation = validateCommandRequest(body, this.config);
      if (!validation.ok) {
        const status = validation.code === 'ARBITRARY_SCRIPT_FORBIDDEN' || validation.code === 'PATH_NOT_ALLOWED' ? 403 : 400;
        this.logger.warn('command_rejected_validation', { code: validation.code, tool: body && body.tool });
        return sendJson(res, status, {
          error: { code: validation.code, message: validation.message }
        });
      }

      if (!isAccessAllowed(this.accessLevel, validation.toolDef.accessLevel)) {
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

      const idempotencyKey = req.headers['idempotency-key'] || body.idempotencyKey || null;
      const enq = this.queue.enqueue({
        id: body.id,
        tool: validation.toolDef.name,
        arguments: validation.arguments,
        toolDef: validation.toolDef,
        requiresApproval: validation.requiresApproval,
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : null,
        source: body.source || 'rest'
      });

      if (!enq.ok) {
        return sendJson(res, enq.httpStatus || 400, {
          error: { code: enq.code, message: enq.message }
        });
      }

      this.logger.info('command_enqueued', {
        id: enq.command.id,
        tool: enq.command.tool,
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
      if (!action && method === 'GET') {
        const cmd = this.queue.get(cmdId);
        if (!cmd) return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Command not found.' } });
        return sendJson(res, 200, { ok: true, command: cmd });
      }
      if (action === 'approve' && method === 'POST') {
        const resApprove = this.queue.approve(cmdId);
        if (!resApprove.ok) return sendJson(res, 400, { error: { code: resApprove.code, message: resApprove.message } });
        this.logger.info('command_approved', { id: cmdId });
        this._dispatchNext();
        return sendJson(res, 200, { ok: true, command: resApprove.command });
      }
      if (action === 'reject' && method === 'POST') {
        const body = await readJsonBody(req);
        const resReject = this.queue.reject(cmdId, body.reason || 'Rejected via API.');
        if (!resReject.ok) return sendJson(res, 400, { error: { code: resReject.code, message: resReject.message } });
        this.logger.info('command_rejected', { id: cmdId });
        return sendJson(res, 200, { ok: true, command: resReject.command });
      }
      if (action === 'cancel' && method === 'POST') {
        const cancelled = this.queue.cancel(cmdId, 'Cancelled via API.');
        if (!cancelled) return sendJson(res, 400, { error: { code: 'INVALID_STATE', message: 'Command not found or not pending.' } });
        this.logger.info('command_cancelled', { id: cmdId });
        return sendJson(res, 200, { ok: true, command: cancelled });
      }
    }

    const frameMatch = /^\/api\/frames\/([^/]+)$/.exec(pathname);
    if (frameMatch && method === 'GET') {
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
        'Cache-Control': 'no-store'
      });
      res.end(loaded.buffer, () => {
        this.frameStore.markDelivered(frameId);
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/control/pause') {
      this.queue.pause();
      this.logger.info('bridge_paused');
      return sendJson(res, 200, { ok: true, paused: true });
    }

    if (method === 'POST' && pathname === '/api/control/resume') {
      const ok = this.queue.resume();
      if (!ok) {
        return sendJson(res, 423, { error: { code: 'EMERGENCY_STOP_ACTIVE', message: 'Cannot resume while Emergency Stop is active.' } });
      }
      this.logger.info('bridge_resumed');
      return sendJson(res, 200, { ok: true, paused: false });
    }

    if (method === 'POST' && pathname === '/api/control/emergency-stop') {
      const cancelledCount = this.queue.emergencyStop();
      this.logger.warn('emergency_stop_activated', { cancelledCount });
      return sendJson(res, 200, { ok: true, emergencyStopped: true, cancelledCount });
    }

    if (method === 'POST' && pathname === '/api/control/clear-emergency-stop') {
      this.queue.clearEmergencyStop();
      this.logger.info('emergency_stop_cleared');
      return sendJson(res, 200, { ok: true, emergencyStopped: false });
    }

    if (method === 'POST' && pathname === '/api/control/access-level') {
      const body = await readJsonBody(req);
      if (!['read_only', 'safe_edit', 'full_control'].includes(body.accessLevel)) {
        return sendJson(res, 400, { error: { code: 'INVALID_ACCESS_LEVEL', message: 'accessLevel must be read_only, safe_edit, or full_control.' } });
      }
      this.accessLevel = body.accessLevel;
      this.logger.info('access_level_changed', { accessLevel: this.accessLevel });
      this._broadcastStateToPanel();
      return sendJson(res, 200, { ok: true, accessLevel: this.accessLevel });
    }

    if (method === 'POST' && pathname === '/api/auth/rotate') {
      const newToken = generateSecureToken();
      this.token = newToken;
      this._persistRotatedTokenIfConfigured(newToken);
      this.logger.info('auth_token_rotated');
      return sendJson(res, 200, {
        ok: true,
        token: newToken,
        message: 'Token rotated. Update clients and CEP panel with the new token.'
      });
    }

    return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  }

  _persistRotatedTokenIfConfigured(newToken) {
    try {
      const cfgPath = this.config.privateConfigPath;
      if (!cfgPath) return;
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
      let current = {};
      if (fs.existsSync(cfgPath)) {
        current = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      }
      current.token = newToken;
      fs.writeFileSync(cfgPath, JSON.stringify(current, null, 2), { mode: 0o600 });
    } catch (_err) {
      // Non-fatal if home config not writable
    }
  }

  _handleWsUpgrade(req, socket, head) {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname !== '/ws/panel') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    // Header auth check (optional at handshake if panel authenticates via first 'auth' WS frame)
    const headerToken = extractTokenFromHeaders(req.headers);
    if (headerToken && !constantTimeTokenMatch(headerToken, this.token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const ws = upgradeToWebSocket(req, socket, head);
    if (!ws) return;
    ws.on('error', () => {});

    const authenticatedAtHandshake = Boolean(headerToken && constantTimeTokenMatch(headerToken, this.token));
    let connAuth = authenticatedAtHandshake;

    const authTimeout = setTimeout(() => {
      if (!connAuth) {
        ws.close(4003, 'Authentication timeout');
      }
    }, 5000);
    if (authTimeout.unref) authTimeout.unref();

    const attachPanel = (meta = {}) => {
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
        paused: this.queue.paused,
        emergencyStopped: this.queue.emergencyStopped,
        relayHandledByBridge: Boolean(this.relayClient),
        pendingApprovals: this.queue.listByStatus('pending').filter((c) => c.approvalState === 'pending')
      });
      if (this.relayClient) {
        this.relayClient.sendHeartbeat();
      }
      this._dispatchNext();
    };

    if (connAuth) {
      attachPanel({});
    }

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch (_err) {
        ws.sendJson({ type: 'error', code: 'INVALID_JSON', message: 'Invalid WebSocket JSON message.' });
        return;
      }

      if (!connAuth) {
        if (msg.type === 'auth' && constantTimeTokenMatch(msg.token, this.token)) {
          connAuth = true;
          clearTimeout(authTimeout);
          attachPanel(msg);
        } else {
          this.logger.warn('panel_ws_auth_failed');
          ws.close(4001, 'Invalid authentication token');
        }
        return;
      }

      this._onPanelMessage(ws, msg);
    });

    ws.on('close', (code, reason) => {
      clearTimeout(authTimeout);
      if (this.panelSocket === ws) {
        this.panelSocket = null;
        this.panelAuthenticated = false;
        this.panelMeta.connected = false;
        this.logger.warn('panel_disconnected', { code, reason });
        this.queue.handlePanelDisconnect();
        if (this.relayClient) {
          this.relayClient.notifyOffline('panel_disconnected');
        }
      }
    });
  }

  _onPanelMessage(ws, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (this.panelSocket !== ws) return;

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
          delete result.data.tempFilePath;
        } catch (err) {
          this.logger.error('frame_save_failed', { id: msg.id, error: err.message });
        }
      }
      const updated = this.queue.completeFromPanel(msg.id, result);
      this.logger.info('command_finished', {
        id: msg.id,
        status: updated ? updated.status : 'unknown',
        changed: result.changed || 0,
        skipped: result.skipped || 0
      });
      this._dispatchNext();
      return;
    }

    if (msg.type === 'approval_decision') {
      if (msg.approved) {
        const res = this.queue.approve(msg.id);
        if (res.ok) {
          this.logger.info('command_approved_by_panel', { id: msg.id });
          this._dispatchNext();
        }
      } else {
        const res = this.queue.reject(msg.id, msg.reason || 'Rejected by user in After Effects panel.');
        if (res.ok) {
          this.logger.info('command_rejected_by_panel', { id: msg.id });
        }
      }
      return;
    }

    if (msg.type === 'control') {
      if (msg.action === 'pause') {
        this.queue.pause();
        this.logger.info('panel_paused_bridge');
      } else if (msg.action === 'resume') {
        this.queue.resume();
        this.logger.info('panel_resumed_bridge');
      } else if (msg.action === 'emergency_stop') {
        const cancelledCount = this.queue.emergencyStop();
        this.logger.warn('panel_emergency_stop', { cancelledCount });
      } else if (msg.action === 'clear_emergency_stop') {
        this.queue.clearEmergencyStop();
        this.logger.info('panel_cleared_emergency_stop');
      } else if (msg.action === 'set_access_level' && ['read_only', 'safe_edit', 'full_control'].includes(msg.accessLevel)) {
        this.accessLevel = msg.accessLevel;
        this.logger.info('panel_changed_access_level', { accessLevel: this.accessLevel });
        this._broadcastStateToPanel();
      }
    }
  }

  _sendPanelMessage(payload) {
    if (this.panelSocket && this.panelAuthenticated) {
      return this.panelSocket.sendJson(payload);
    }
    return false;
  }

  _broadcastStateToPanel() {
    this._sendPanelMessage({
      type: 'state_update',
      accessLevel: this.accessLevel,
      paused: this.queue.paused,
      emergencyStopped: this.queue.emergencyStopped,
      queue: this.queue.stats(),
      pendingApprovals: this.queue.listByStatus('pending').filter((c) => c.approvalState === 'pending')
    });
  }

  _dispatchNext() {
    if (!this.panelSocket || !this.panelAuthenticated) return;
    const next = this.queue.getNextDispatchable();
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
        requiresApproval: running.requiresApproval
      }
    });

    if (!sent) {
      this.queue.handlePanelDisconnect();
    }
  }
}

module.exports = {
  MuseMotionBridge,
  BRIDGE_VERSION
};
