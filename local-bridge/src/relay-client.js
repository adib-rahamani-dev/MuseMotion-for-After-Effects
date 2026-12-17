'use strict';

const { URL } = require('node:url');
const http = require('node:http');
const https = require('node:https');
const { validateSafeOutboundUrl, isAccessAllowed } = require('./security');
const { validateCommandRequest } = require('./tools/catalog');

class CloudRelayClient {
  constructor({
    relayUrl,
    token,
    deviceId = 'default',
    bridge,
    pollIntervalMs = 2000,
    heartbeatIntervalMs = 12000,
    allowLoopbackHttp = false
  }) {
    const urlCheck = validateSafeOutboundUrl(relayUrl, { allowLoopbackHttp });
    if (!urlCheck.ok) {
      throw new Error(`Refusing unsafe Cloud Relay URL: ${urlCheck.reason}`);
    }
    this.relayUrl = urlCheck.url.replace(/\/+$/, '');
    this.token = token;
    this.deviceId = deviceId;
    this.bridge = bridge;
    this.pollIntervalMs = pollIntervalMs;
    this.heartbeatIntervalMs = heartbeatIntervalMs;
    this.timer = null;
    this.heartbeatTimer = null;
    this.stopped = false;
    this.polling = false;
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }

  start() {
    if (!this.relayUrl) return;
    this.stopped = false;
    this.sendHeartbeat();
    this._scheduleNext(300);
    this._startHeartbeatLoop();
    this.bridge.logger.info('cloud_relay_started', { relayUrl: this.relayUrl, deviceId: this.deviceId });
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
      if (!this.stopped) {
        this.sendHeartbeat();
      }
    }, this.heartbeatIntervalMs);
    if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();
  }

  async sendHeartbeat() {
    if (this.stopped) return;
    if (Date.now() < this.circuitOpenUntil) return;
    try {
      const panelLive = Boolean(this.bridge.panelMeta && this.bridge.panelMeta.connected);
      const compLive = Boolean(this.bridge.companionMeta && this.bridge.companionMeta.connected);
      const proj = (this.bridge.panelMeta && this.bridge.panelMeta.projectSummary) || {};
      await this._request('/api/relay/heartbeat', 'POST', {
        workerType: 'ae',
        accessMode: this.bridge.accessLevel,
        aeVersion: this.bridge.panelMeta ? this.bridge.panelMeta.aeVersion : null,
        platform: (this.bridge.panelMeta && this.bridge.panelMeta.platform) || process.platform,
        bridgeConnected: true,
        panelConnected: panelLive,
        aeLive: panelLive,
        companionConnected: compLive,
        activeProject: proj.projectName || null,
        activeComposition: proj.activeCompName || null,
        source: 'local_bridge'
      });
      this.consecutiveFailures = 0;
    } catch (err) {
      this._recordFailure('cloud_relay_heartbeat_error', err);
    }
  }

  async notifyOffline(reason = 'panel_disconnected') {
    if (!this.relayUrl) return;
    try {
      await this._request('/api/relay/offline', 'POST', { workerType: 'ae', reason });
    } catch (_err) {}
  }

  _recordFailure(event, err) {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= 8) {
      this.circuitOpenUntil = Date.now() + 30000;
      this.bridge.logger.warn('cloud_relay_circuit_open', { failures: this.consecutiveFailures });
    } else {
      this.bridge.logger.warn(event, { error: err.message, attempt: this.consecutiveFailures });
    }
  }

  _scheduleNext(delayMs) {
    if (this.stopped) return;
    const exp = this.consecutiveFailures > 0
      ? Math.min(delayMs * Math.pow(2, Math.min(this.consecutiveFailures, 4)), 30000)
      : delayMs;
    const jitter = Math.floor(Math.random() * 250);
    this.timer = setTimeout(() => this._tick(), exp + jitter);
    if (this.timer.unref) this.timer.unref();
  }

  async _tick() {
    if (this.stopped || this.polling) return;
    if (Date.now() < this.circuitOpenUntil) {
      this._scheduleNext(5000);
      return;
    }
    if (!this.bridge.panelMeta || !this.bridge.panelMeta.connected) {
      this._scheduleNext(this.pollIntervalMs);
      return;
    }

    this.polling = true;
    try {
      const resp = await this._request('/api/relay/poll', 'POST', {
        executor: 'ae',
        accessMode: this.bridge.accessLevel,
        aeVersion: this.bridge.panelMeta.aeVersion || null,
        platform: this.bridge.panelMeta.platform || null,
        source: 'local_bridge',
        aeLive: true
      });
      this.consecutiveFailures = 0;
      this.circuitOpenUntil = 0;

      // Respect remote Emergency Stop immediately!
      if (resp && resp.control && resp.control.emergencyStopped && !this.bridge.queue.emergencyStopped) {
        this.bridge.activateEmergencyStop('Emergency Stop synced from Cloud Relay.');
      }

      if (resp && Array.isArray(resp.commands)) {
        for (const remoteCmd of resp.commands) {
          this._handleRemoteCommand(remoteCmd);
        }
      }
    } catch (err) {
      this._recordFailure('cloud_relay_poll_error', err);
    } finally {
      this.polling = false;
      this._scheduleNext(this.pollIntervalMs);
    }
  }

  async _handleRemoteCommand(remoteCmd) {
    try {
      // Zero-trust local re-validation: never blindly trust relay payload!
      if (!remoteCmd || typeof remoteCmd.id !== 'string') return;
      if (remoteCmd.deviceId && remoteCmd.deviceId !== this.deviceId) {
        await this._postResult(remoteCmd.id, 'failed', null, {
          code: 'DEVICE_MISMATCH',
          message: 'Command target device does not match local bridge deviceId.'
        });
        return;
      }
      if (remoteCmd.expiresAtMs && Number(remoteCmd.expiresAtMs) <= Date.now()) {
        await this._postResult(remoteCmd.id, 'cancelled', null, {
          code: 'COMMAND_EXPIRED',
          message: 'Stale command expired before local execution.'
        });
        return;
      }

      const validation = validateCommandRequest(remoteCmd, {
        ...this.bridge.config,
        currentAccessMode: this.bridge.accessLevel
      });
      if (!validation.ok) {
        await this._postResult(remoteCmd.id, 'failed', null, {
          code: validation.code,
          message: validation.message
        });
        return;
      }

      if (!validation.arguments.dryRun && !isAccessAllowed(this.bridge.accessLevel, validation.toolDef.accessLevel)) {
        await this._postResult(remoteCmd.id, 'failed', null, {
          code: 'ACCESS_LEVEL_DENIED',
          message: `Tool "${validation.toolDef.name}" requires "${validation.toolDef.accessLevel}", local mode is "${this.bridge.accessLevel}".`
        });
        return;
      }

      // Enforce local human approval on sensitive/broad/destructive commands regardless of relay flag
      const enq = this.bridge.queue.enqueue({
        relayId: remoteCmd.id,
        tool: validation.toolDef.name,
        arguments: validation.arguments,
        toolDef: validation.toolDef,
        requiresApproval: validation.requiresApproval,
        irreversible: validation.irreversible,
        destructive: validation.destructive,
        idempotencyKey: remoteCmd.idempotencyKey || remoteCmd.id,
        nonce: remoteCmd.nonce || remoteCmd.id,
        requesterId: remoteCmd.requesterId || 'vercel_relay',
        requesterRole: remoteCmd.requesterRole || 'remote_agent',
        deviceId: this.deviceId,
        ttlMs: remoteCmd.expiresAtMs ? Math.max(5000, remoteCmd.expiresAtMs - Date.now()) : undefined,
        source: 'vercel_relay'
      });

      if (!enq.ok) {
        await this._postResult(remoteCmd.id, 'failed', null, { code: enq.code, message: enq.message });
        return;
      }

      const timeoutMs = validation.toolDef.name === 'start_render'
        ? this.bridge.config.renderTimeoutMs
        : (validation.requiresApproval ? this.bridge.config.approvalTtlMs + 5000 : this.bridge.config.commandTimeoutMs + 5000);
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
        'X-MuseMotion-Token': this.token,
        'X-MuseMotion-Device': this.deviceId,
        'X-MuseMotion-Client': 'local-bridge'
      };
      if (payload !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }

      const req = transport.request(target, { method, headers, timeout: 10000, rejectUnauthorized: true }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode} on ${reqPath}`));
            return;
          }
          try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); }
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
