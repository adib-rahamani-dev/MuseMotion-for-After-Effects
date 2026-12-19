'use strict';

const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { URL } = require('node:url');

function encodeClientFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf), 'utf8');
  const len = payload.length;
  const mask = crypto.randomBytes(4);
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2 + 4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | len;
    mask.copy(header, 2);
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4 + 4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
    mask.copy(header, 4);
  } else {
    header = Buffer.allocUnsafe(10 + 4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    mask.copy(header, 10);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([header, masked]);
}

class CompanionBridgeClient {
  constructor({ bridgeUrl, token, companionServer, logger = console } = {}) {
    this.bridgeUrl = String(bridgeUrl || 'ws://127.0.0.1:47890/ws/companion');
    this.token = String(token || '');
    this.companionServer = companionServer;
    this.logger = logger;
    this.socket = null;
    this.connected = false;
    this.stopped = false;
    this.reconnectAttempt = 0;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.buffer = Buffer.alloc(0);
    this.fragmentOpcode = null;
    this.fragments = [];
  }

  start() {
    this.stopped = false;
    this._connect();
  }

  stop() {
    this.stopped = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; }
    if (this.socket) {
      try { this.socket.destroy(); } catch (_e) {}
      this.socket = null;
    }
    this.connected = false;
  }

  _sendJson(obj) {
    if (!this.socket || this.socket.destroyed) return false;
    try {
      this.socket.write(encodeClientFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8')));
      return true;
    } catch (_e) {
      return false;
    }
  }

  _scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = Math.min(1500 * Math.pow(2, Math.min(this.reconnectAttempt, 4)), 15000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this._connect();
    }, delay);
    if (this.reconnectTimer.unref) this.reconnectTimer.unref();
  }

  _connect() {
    if (this.stopped || !this.token) return;
    let parsed;
    try {
      parsed = new URL(this.bridgeUrl);
    } catch (_e) {
      return;
    }
    const isSecure = parsed.protocol === 'wss:' || parsed.protocol === 'https:';
    const mod = isSecure ? https : http;
    const key = crypto.randomBytes(16).toString('base64');

    const req = mod.request({
      hostname: parsed.hostname,
      port: parsed.port || (isSecure ? 443 : 80),
      path: (parsed.pathname || '/ws/companion') + (parsed.search || ''),
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13'
      }
    });

    req.on('error', () => {
      this._scheduleReconnect();
    });

    req.on('response', (res) => {
      res.resume();
      this._scheduleReconnect();
    });

    req.on('upgrade', (_res, sock, head) => {
      this.socket = sock;
      this.buffer = Buffer.alloc(0);
      this.connected = true;
      this.reconnectAttempt = 0;

      const sendAuth = async () => {
        let perms = null;
        try {
          if (this.companionServer && this.companionServer.driver && this.companionServer.driver.checkPermissions) {
            perms = await this.companionServer.driver.checkPermissions();
          }
        } catch (_e) {}
        this._sendJson({
          type: 'auth',
          token: this.token,
          platform: this.companionServer && this.companionServer.driver ? this.companionServer.driver.platform : process.platform,
          permissions: perms
        });
      };
      sendAuth();

      if (head && head.length > 0) this._onData(head);
      sock.on('data', (chunk) => this._onData(chunk));
      sock.on('error', () => {});
      sock.on('close', () => {
        this.connected = false;
        this.socket = null;
        if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; }
        this._scheduleReconnect();
      });
      sock.on('end', () => {
        try { if (!sock.destroyed) sock.end(); } catch (_e) {}
      });
    });

    req.end();
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + len) return;
      let maskKey = null;
      if (masked) {
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }
      const payload = Buffer.from(this.buffer.subarray(offset, offset + len));
      this.buffer = this.buffer.subarray(offset + len);
      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      }

      if (opcode === 0x8) {
        try { this.socket.destroy(); } catch (_e) {}
        return;
      }
      if (opcode === 0x9) {
        try { this.socket.write(encodeClientFrame(0xa, payload)); } catch (_e) {}
        continue;
      }
      if (opcode === 0x1) {
        if (fin) {
          this._handleMessage(payload.toString('utf8'));
        } else {
          this.fragmentOpcode = 0x1;
          this.fragments = [payload];
        }
      } else if (opcode === 0x0 && this.fragmentOpcode === 0x1) {
        this.fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this.fragments).toString('utf8');
          this.fragmentOpcode = null;
          this.fragments = [];
          this._handleMessage(full);
        }
      }
    }
  }

  async _handleMessage(raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch (_e) { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'welcome') {
      if (this.logger && this.logger.log) {
        this.logger.log('[MuseMotion Desktop Companion] Connected to Local Bridge.');
      }
      this._syncState(msg);
      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = setInterval(async () => {
        if (!this.connected) return;
        let perms = null;
        try {
          if (this.companionServer && this.companionServer.driver && this.companionServer.driver.checkPermissions) {
            perms = await this.companionServer.driver.checkPermissions();
          }
        } catch (_e) {}
        this._sendJson({
          type: 'heartbeat',
          platform: this.companionServer && this.companionServer.driver ? this.companionServer.driver.platform : process.platform,
          permissions: perms
        });
      }, 10000);
      if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();
      return;
    }

    if (msg.type === 'state_update' || msg.type === 'control_state') {
      this._syncState(msg);
      return;
    }

    if (msg.type === 'execute_command' && msg.command && this.companionServer) {
      this._sendJson({ type: 'command_ack', id: msg.command.id });
      try {
        const result = await this.companionServer.engine.executeCommand(msg.command);
        this._sendJson({ type: 'command_result', id: msg.command.id, result });
      } catch (err) {
        this._sendJson({
          type: 'command_result',
          id: msg.command.id,
          result: {
            id: msg.command.id,
            status: 'failed',
            summary: err.message || 'Companion execution failed.',
            changed: 0,
            skipped: 0,
            warnings: [],
            details: [],
            error: { code: 'COMPANION_ERROR', message: err.message || 'Companion execution failed.' }
          }
        });
      }
    }
  }

  _syncState(msg) {
    if (!this.companionServer || !this.companionServer.engine) return;
    const eng = this.companionServer.engine;
    if (msg.accessMode) {
      eng.policy.setAccessMode(msg.accessMode, {
        confirmFullAccess: msg.accessMode === 'full_access',
        sessionDurationMs: msg.fullAccessExpiresAt ? Math.max(60000, Date.parse(msg.fullAccessExpiresAt) - Date.now()) : undefined
      });
    }
    if (Array.isArray(msg.allowedApps)) eng.policy.setAllowedApps(msg.allowedApps);
    if (msg.emergencyStopped === true) eng.guard.triggerEmergencyStop('Synced from Bridge.');
    else if (msg.emergencyStopped === false && eng.guard.emergencyStopped) eng.guard.clearEmergencyStop();
    if (msg.paused === true && !eng.guard.paused) eng.guard.pause('Synced from Bridge.');
    else if (msg.paused === false && eng.guard.paused && !eng.guard.emergencyStopped) eng.guard.resume();
  }
}

module.exports = { CompanionBridgeClient };
