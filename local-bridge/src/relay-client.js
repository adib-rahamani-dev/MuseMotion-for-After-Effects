'use strict';

const { URL } = require('node:url');
const http = require('node:http');
const https = require('node:https');

class CloudRelayClient {
  constructor({ relayUrl, token, bridge, pollIntervalMs = 2000, heartbeatIntervalMs = 12000 }) {
    this.relayUrl = relayUrl;
    this.token = token;
    this.bridge = bridge;
    this.pollIntervalMs = pollIntervalMs;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.timer = null;
    this.heartbeatTimer = null;
    this.stopped = false;
    this.polling = false;
    this.consecutiveFailures = 0;
  }

  start() {
    if (!this.relayUrl) return;
    this.stopped = false;
    this._scheduleNext(300);
    this._startHeartbeatLoop();
    this.bridge.logger.info('cloud_relay_started', { relayUrl: this.relayUrl });
  }

  stop() {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.notifyOffline('bridge_stopped');
  }

  _startHeartbeatLoop() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (!this.stopped && this.bridge.panelMeta && this.bridge.panelMeta.connected) {
        this.sendHeartbeat();
      }
    }, this.heartbeatIntervalMs);
    if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();
  }

  async sendHeartbeat() {
    if (this.stopped || !this.bridge.panelMeta || !this.bridge.panelMeta.connected) return;
    try {
      await this._request('/api/relay/heartbeat', 'POST', {
        accessLevel: this.bridge.accessLevel,
        aeVersion: this.bridge.panelMeta.aeVersion || null,
        projectSummary: this.bridge.panelMeta.projectSummary || null,
        source: 'local_bridge'
      });
      this.consecutiveFailures = 0;
    } catch (err) {
      this.consecutiveFailures += 1;
      this.bridge.logger.warn('cloud_relay_heartbeat_error', { error: err.message });
    }
  }

  async notifyOffline(reason = 'panel_disconnected') {
    if (!this.relayUrl) return;
    try {
      await this._request('/api/relay/offline', 'POST', { reason });
    } catch (_err) {}
  }

  _scheduleNext(delayMs) {
    if (this.stopped) return;
    const backoff = this.consecutiveFailures > 0
      ? Math.min(delayMs * Math.pow(2, Math.min(this.consecutiveFailures, 4)), 30000)
      : delayMs;
    this.timer = setTimeout(() => this._tick(), backoff);
    if (this.timer.unref) this.timer.unref();
  }

  async _tick() {
    if (this.stopped || this.polling) return;
    if (!this.bridge.panelMeta || !this.bridge.panelMeta.connected) {
      this._scheduleNext(this.pollIntervalMs);
      return;
    }

    this.polling = true;
    try {
      const qs = `?accessLevel=${encodeURIComponent(this.bridge.accessLevel)}&source=local_bridge`;
      const resp = await this._request(`/api/relay/poll${qs}`, 'GET');
      this.consecutiveFailures = 0;
      if (resp && Array.isArray(resp.commands)) {
        for (const remoteCmd of resp.commands) {
          this._handleRemoteCommand(remoteCmd);
        }
      }
    } catch (err) {
      this.consecutiveFailures += 1;
      this.bridge.logger.warn('cloud_relay_poll_error', { error: err.message, attempt: this.consecutiveFailures });
    } finally {
      this.polling = false;
      this._scheduleNext(this.pollIntervalMs);
    }
  }

  async _handleRemoteCommand(remoteCmd) {
    try {
      const { validateCommandRequest } = require('./tools/catalog');
      const { isAccessAllowed } = require('./security');

      const validation = validateCommandRequest(remoteCmd, this.bridge.config);
      if (!validation.ok) {
        await this._postResult(remoteCmd.id, 'failed', null, {
          code: validation.code,
          message: validation.message
        });
        return;
      }

      if (!isAccessAllowed(this.bridge.accessLevel, validation.toolDef.accessLevel)) {
        await this._postResult(remoteCmd.id, 'failed', null, {
          code: 'ACCESS_LEVEL_DENIED',
          message: `Tool "${validation.toolDef.name}" requires "${validation.toolDef.accessLevel}"`
        });
        return;
      }

      const enq = this.bridge.queue.enqueue({
        id: remoteCmd.id,
        tool: validation.toolDef.name,
        arguments: validation.arguments,
        toolDef: validation.toolDef,
        requiresApproval: validation.requiresApproval,
        idempotencyKey: remoteCmd.idempotencyKey || remoteCmd.id,
        source: 'vercel_relay'
      });

      if (!enq.ok) {
        await this._postResult(remoteCmd.id, 'failed', null, { code: enq.code, message: enq.message });
        return;
      }

      const timeoutMs = validation.toolDef.name === 'start_render'
        ? this.bridge.config.renderTimeoutMs
        : this.bridge.config.commandTimeoutMs + 5000;
      const settled = await this.bridge.queue.waitForCompletion(enq.command.id, timeoutMs);
      await this._postResult(
        remoteCmd.id,
        settled ? settled.status : 'failed',
        settled ? settled.result : null,
        settled ? settled.error : { code: 'TIMEOUT', message: 'Timed out waiting for After Effects.' }
      );
    } catch (err) {
      await this._postResult(remoteCmd.id, 'failed', null, { code: 'RELAY_ERROR', message: err.message });
    }
  }

  async _postResult(id, status, result, error) {
    try {
      await this._request('/api/relay/result', 'POST', { id, status, result, error });
    } catch (_err) {}
  }

  _request(reqPath, method, body = null) {
    return new Promise((resolve, reject) => {
      const target = new URL(reqPath, this.relayUrl);
      const transport = target.protocol === 'https:' ? https : http;
      const payload = body !== null ? JSON.stringify(body) : null;
      const headers = {
        'Accept': 'application/json',
        'X-MuseMotion-Token': this.token
      };
      if (payload !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }

      const req = transport.request(target, { method, headers, timeout: 10000 }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode} on ${reqPath}`));
            return;
          }
          try {
            resolve(JSON.parse(raw || '{}'));
          } catch {
            resolve({});
          }
        });
      });
      req.on('timeout', () => req.destroy(new Error('Relay request timeout')));
      req.on('error', reject);
      if (payload !== null) req.write(payload);
      req.end();
    });
  }
}

module.exports = { CloudRelayClient };
