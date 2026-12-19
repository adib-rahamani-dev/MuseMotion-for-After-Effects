'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');
const { MuseMotionMcpCore } = require('../../shared/mcp-core');
const { validateSafeOutboundUrl } = require('../../shared/security');

function resolveBridgeSettings(overrides = {}) {
  let token = overrides.token || process.env.MUSEMOTION_AGENT_TOKEN || process.env.MUSEMOTION_TOKEN || '';
  let bridgeUrl = overrides.bridgeUrl || process.env.MUSEMOTION_BRIDGE_URL || 'http://127.0.0.1:47890';
  let deviceId = overrides.deviceId || process.env.MUSEMOTION_DEVICE_ID || 'default';

  if (!token) {
    const cfgPath = process.env.MUSEMOTION_CONFIG || path.join(os.homedir(), '.musemotion', 'config.json');
    try {
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (cfg.tokens && cfg.tokens.remote_agent) token = cfg.tokens.remote_agent;
        else if (cfg.agentToken) token = cfg.agentToken;
        else if (cfg.token) token = cfg.token;
        if (cfg.deviceId) deviceId = cfg.deviceId;
        if (!process.env.MUSEMOTION_BRIDGE_URL && cfg.host && cfg.port) {
          const proto = cfg.tls && cfg.tls.enabled ? 'https' : 'http';
          bridgeUrl = `${proto}://${cfg.host}:${cfg.port}`;
        }
      }
    } catch (_err) {}
  }

  const check = validateSafeOutboundUrl(bridgeUrl, { allowLoopbackHttp: true });
  if (!check.ok) {
    throw new Error(`Unsafe MuseMotion Bridge URL blocked: ${check.reason}`);
  }

  return { bridgeUrl: check.url.replace(/\/+$/, ''), token, deviceId };
}

function httpJsonRequest(baseUrl, reqPath, { method = 'GET', token = '', deviceId = 'default', headers = {}, body = null, timeoutMs = 35000 } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(reqPath, baseUrl);
    const isHttps = target.protocol === 'https:';
    const transport = isHttps ? https : http;
    const payload = body !== null ? JSON.stringify(body) : null;

    const reqHeaders = {
      'Accept': 'application/json',
      'X-MuseMotion-Device': deviceId,
      'X-MuseMotion-Client': 'mcp-server',
      ...headers
    };
    if (token) {
      reqHeaders['Authorization'] = `Bearer ${token}`;
      reqHeaders['X-MuseMotion-Token'] = token;
    }
    if (payload !== null) {
      reqHeaders['Content-Type'] = 'application/json; charset=utf-8';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = transport.request(
      target,
      { method, headers: reqHeaders, timeout: timeoutMs, rejectUnauthorized: true },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed = null;
          try {
            parsed = text ? JSON.parse(text) : {};
          } catch (_err) {
            parsed = { raw: text };
          }
          resolve({ statusCode: res.statusCode, data: parsed });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Bridge request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

class MuseMotionMcpServer {
  constructor(options = {}) {
    if (options.inProcessTransport) {
      this.bridgeUrl = 'http://127.0.0.1:47890';
      this.token = options.token || 'in-process';
      this.deviceId = options.deviceId || 'default';
      this.core = new MuseMotionMcpCore(options.inProcessTransport);
    } else {
      const resolved = resolveBridgeSettings(options);
      this.bridgeUrl = resolved.bridgeUrl;
      this.token = resolved.token;
      this.deviceId = resolved.deviceId;
      this.core = new MuseMotionMcpCore((method, reqPath, body, headers, timeoutMs) => {
        if (!this.token) {
          return Promise.resolve({
            statusCode: 401,
            data: { error: { code: 'UNAUTHORIZED', message: 'MuseMotion token is missing. Set MUSEMOTION_AGENT_TOKEN or run `npm run generate:token`.' } }
          });
        }
        return httpJsonRequest(this.bridgeUrl, reqPath, {
          method,
          token: this.token,
          deviceId: this.deviceId,
          headers,
          body,
          timeoutMs
        });
      });
    }
    this.output = options.output || process.stdout;
  }

  getMcpTools() {
    return this.core.getMcpTools();
  }

  handleJsonRpc(msg) {
    return this.core.handleJsonRpc(msg);
  }

  startStdio(input = process.stdin) {
    let buffer = '';
    input.setEncoding('utf8');
    input.on('data', async (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          const reply = await this.handleJsonRpc(msg);
          if (reply !== null) {
            this.output.write(JSON.stringify(reply) + '\n');
          }
        } catch (err) {
          this.output.write(JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: `Parse error: ${err.message}` }
          }) + '\n');
        }
      }
    });
  }
}

module.exports = {
  MuseMotionMcpServer,
  resolveBridgeSettings
};
