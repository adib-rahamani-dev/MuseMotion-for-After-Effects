'use strict';

const http = require('node:http');
const { URL } = require('node:url');
const {
  buildIdentityRegistry,
  extractTokenFromHeaders,
  hasRequiredScopes,
  isAllowedLoopbackHostHeader,
  isAllowedOrigin,
  safeJsonParse,
  MemoryRateLimiter
} = require('../../shared/security');
const { TOOL_CATALOG } = require('../../shared/tool-catalog');
const { createDesktopDriver } = require('./drivers');
const { DesktopCompanionEngine } = require('./companion-engine');

const COMPANION_VERSION = '1.0.0';

function sendJson(res, statusCode, payload, extra = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...extra
  });
  res.end(JSON.stringify(payload));
}

function readSafeHttpJson(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const parsed = safeJsonParse(Buffer.concat(chunks).toString('utf8'), { maxBytes });
      if (!parsed.ok) reject(Object.assign(new Error(parsed.error), { statusCode: parsed.statusCode || 400 }));
      else resolve(parsed.value);
    });
    req.on('error', reject);
  });
}

class DesktopCompanionServer {
  constructor(options = {}) {
    this.host = options.host || '127.0.0.1';
    this.port = options.port !== undefined ? Number(options.port) : 47891;
    this.token = options.token || process.env.MUSEMOTION_COMPANION_TOKEN || process.env.MUSEMOTION_TOKEN || '';
    this.driver = options.driver || createDesktopDriver(options.driverMode || 'auto', options.driverOptions || {});
    this.engine = new DesktopCompanionEngine({
      driver: this.driver,
      policyOptions: options.policyOptions || {},
      guardOptions: options.guardOptions || {},
      screenshotMaxAgeMs: options.screenshotMaxAgeMs
    });
    this.identityRegistry = buildIdentityRegistry({
      env: options.ignoreEnvIdentities ? {} : process.env,
      config: {
        token: this.token,
        identities: options.identities,
        tokens: options.tokens,
        deviceId: options.deviceId || 'default',
        legacyTokenRole: 'owner'
      }
    });
    this.rateLimiter = new MemoryRateLimiter();
    this.server = null;
  }

  async start() {
    if (!this.identityRegistry.isConfigured()) {
      throw new Error('Desktop Companion refuses to start without authentication credentials (fail-closed).');
    }
    this.server = http.createServer((req, res) => {
      this._handleHttp(req, res).catch((err) => {
        if (!res.headersSent) {
          sendJson(res, err.statusCode || 500, { error: { code: 'INTERNAL_ERROR', message: err.message } });
        }
      });
    });

    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.port, this.host, () => {
        this.server.removeListener('error', reject);
        resolve();
      });
    });
    this.port = this.server.address().port;
    return { host: this.host, port: this.port, protocol: 'http' };
  }

  async stop() {
    await this.engine.guard.releaseAllHeldInputs();
    if (this.server) {
      if (typeof this.server.closeAllConnections === 'function') this.server.closeAllConnections();
      await new Promise((resolve) => this.server.close(resolve));
      this.server = null;
    }
  }

  async _handleHttp(req, res) {
    // DNS rebinding & Origin protection even on loopback!
    if (!isAllowedLoopbackHostHeader(req.headers.host, this.port)) {
      return sendJson(res, 403, { error: { code: 'INVALID_HOST', message: 'Host header rejected.' } });
    }
    if (req.headers.origin && !isAllowedOrigin(req.headers.origin, [`http://127.0.0.1:${this.port}`, `http://localhost:${this.port}`], { allowFileOrigin: true, allowNullOrigin: false })) {
      return sendJson(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin request blocked.' } });
    }

    const urlObj = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = urlObj.pathname;
    const method = req.method.toUpperCase();

    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true, service: 'musemotion-desktop-companion', version: COMPANION_VERSION });
    }

    const rl = this.rateLimiter.check(`ip:${req.socket.remoteAddress || 'local'}`, { limit: 240, windowMs: 60000 });
    if (!rl.ok) {
      return sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } });
    }

    const token = extractTokenFromHeaders(req.headers);
    const authRes = this.identityRegistry.authenticate(token);
    if (!authRes.ok) {
      return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
    }
    const identity = authRes.identity;

    if (method === 'GET' && pathname === '/api/status') {
      const perms = await this.driver.checkPermissions();
      return sendJson(res, 200, {
        ok: true,
        version: COMPANION_VERSION,
        platform: this.driver.platform,
        accessMode: this.engine.policy.accessMode,
        fullAccessExpiresAt: this.engine.policy.fullAccessExpiresAt,
        allowedApps: this.engine.policy.allowedApps,
        paused: this.engine.guard.paused,
        emergencyStopped: this.engine.guard.emergencyStopped,
        userInterrupted: this.engine.guard.userInterrupted,
        permissions: perms,
        overlay: this.engine.overlayState
      });
    }

    if (method === 'POST' && pathname === '/api/execute') {
      const body = await readSafeHttpJson(req);
      const toolDef = body && typeof body.tool === 'string' ? TOOL_CATALOG[body.tool.trim()] : null;
      if (!toolDef || toolDef.executor !== 'computer') {
        return sendJson(res, 400, { error: { code: 'UNSUPPORTED_TOOL', message: 'Unknown or non-computer tool.' } });
      }
      if (!hasRequiredScopes(identity.scopes, toolDef.requiredScopes)) {
        return sendJson(res, 403, { error: { code: 'INSUFFICIENT_SCOPE', message: 'Missing required scope.' } });
      }
      const result = await this.engine.executeCommand(body);
      const statusCode = result.status === 'completed' ? 200 : (result.status === 'cancelled' ? 423 : 403);
      return sendJson(res, statusCode, { ok: result.status === 'completed', result });
    }

    if (method === 'POST' && pathname === '/api/control') {
      if (!identity.canControlSession) {
        return sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'Session controller role required.' } });
      }
      const body = await readSafeHttpJson(req);
      const action = String(body.action || '').toLowerCase();
      if (action === 'emergency_stop') {
        await this.engine.guard.triggerEmergencyStop(body.reason || 'Emergency Stop via API.');
        return sendJson(res, 200, { ok: true, emergencyStopped: true, accessMode: this.engine.policy.accessMode });
      }
      if (action === 'clear_emergency_stop') {
        this.engine.guard.clearEmergencyStop();
        return sendJson(res, 200, { ok: true, emergencyStopped: false });
      }
      if (action === 'pause') {
        this.engine.guard.pause(body.reason || 'Paused via API.');
        return sendJson(res, 200, { ok: true, paused: true });
      }
      if (action === 'resume') {
        const ok = this.engine.guard.resume();
        if (!ok) return sendJson(res, 423, { error: { code: 'EMERGENCY_STOP_ACTIVE', message: 'Clear Emergency Stop first.' } });
        return sendJson(res, 200, { ok: true, paused: false });
      }
      if (action === 'set_access_mode') {
        const r = this.engine.policy.setAccessMode(body.accessMode, {
          confirmFullAccess: Boolean(body.confirmFullAccess),
          sessionDurationMs: body.sessionDurationMs
        });
        if (!r.ok) return sendJson(res, 400, { error: { code: r.code, message: r.message } });
        if (Array.isArray(body.allowedApps)) this.engine.policy.setAllowedApps(body.allowedApps);
        this.engine._emitOverlay({ accessMode: r.accessMode, fullAccessExpiresAt: r.fullAccessExpiresAt });
        return sendJson(res, 200, { ok: true, accessMode: r.accessMode, fullAccessExpiresAt: r.fullAccessExpiresAt, allowedApps: this.engine.policy.allowedApps });
      }
      if (action === 'revoke_full_access') {
        this.engine.policy.setAccessMode('observe_only');
        this.engine._emitOverlay({ accessMode: 'observe_only', fullAccessExpiresAt: null });
        return sendJson(res, 200, { ok: true, accessMode: 'observe_only' });
      }
      return sendJson(res, 400, { error: { code: 'UNKNOWN_ACTION', message: 'Unsupported control action.' } });
    }

    return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
  }
}

module.exports = { DesktopCompanionServer, COMPANION_VERSION };
