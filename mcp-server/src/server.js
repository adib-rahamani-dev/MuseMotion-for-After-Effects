'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');
const { TOOL_CATALOG } = require('../../local-bridge/src/tools/catalog');
const { generateNonce, validateSafeOutboundUrl, wrapUntrustedData } = require('../../shared/security');

const MCP_PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = {
  name: 'musemotion-after-effects',
  version: '1.0.0'
};

function resolveBridgeSettings(overrides = {}) {
  let token = overrides.token || process.env.MUSEMOTION_TOKEN || '';
  let bridgeUrl = overrides.bridgeUrl || process.env.MUSEMOTION_BRIDGE_URL || 'http://127.0.0.1:47890';
  let deviceId = overrides.deviceId || process.env.MUSEMOTION_DEVICE_ID || 'default';

  if (!token) {
    const cfgPath = process.env.MUSEMOTION_CONFIG || path.join(os.homedir(), '.musemotion', 'config.json');
    try {
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (cfg.token) token = cfg.token;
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
    const resolved = resolveBridgeSettings(options);
    this.bridgeUrl = resolved.bridgeUrl;
    this.token = resolved.token;
    this.deviceId = resolved.deviceId;
    this.output = options.output || process.stdout;
  }

  getMcpTools() {
    const tools = Object.values(TOOL_CATALOG).map((t) => {
      const schema = JSON.parse(JSON.stringify(t.inputSchema));
      if (!schema.properties) schema.properties = {};
      schema.properties.idempotencyKey = {
        type: 'string',
        description: 'Optional idempotency key to prevent duplicate execution on retries.'
      };
      return {
        name: t.name,
        description: `[${t.executor.toUpperCase()} ${t.category} | ${t.accessLevel}] ${t.description}`,
        inputSchema: schema
      };
    });

    tools.push(
      {
        name: 'get_bridge_status',
        description: '[Bridge] Check live After Effects CEP panel and Desktop Companion capabilities, access mode, pause/emergency state, and queue stats.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false }
      },
      {
        name: 'get_command_status',
        description: '[Bridge] Check status and result of a queued or approval-pending command by ID.',
        inputSchema: {
          type: 'object',
          required: ['commandId'],
          properties: {
            commandId: { type: 'string', description: 'Unique command ID (e.g. cmd_...).' }
          },
          additionalProperties: false
        }
      }
    );

    return tools;
  }

  async handleJsonRpc(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || !msg.method) {
      return {
        jsonrpc: '2.0',
        id: msg && msg.id !== undefined ? msg.id : null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' }
      };
    }

    const { id, method, params } = msg;

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }

    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO
        }
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: this.getMcpTools() }
      };
    }

    if (method === 'tools/call') {
      const toolName = params && params.name;
      const rawArgs = (params && params.arguments) ? { ...params.arguments } : {};
      try {
        const result = await this._executeTool(toolName, rawArgs);
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }]
          }
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` }
    };
  }

  async _executeTool(toolName, rawArgs) {
    if (!this.token) {
      return {
        isError: true,
        content: [{
          type: 'text',
          text: 'MuseMotion token is missing. Set MUSEMOTION_TOKEN or run `npm run generate:token`.'
        }]
      };
    }

    if (toolName === 'get_bridge_status') {
      const resp = await httpJsonRequest(this.bridgeUrl, '/api/status', { token: this.token, deviceId: this.deviceId });
      return {
        isError: resp.statusCode >= 400,
        content: [{ type: 'text', text: JSON.stringify(resp.data, null, 2) }]
      };
    }

    if (toolName === 'get_command_status') {
      const cmdId = encodeURIComponent(String(rawArgs.commandId || ''));
      const resp = await httpJsonRequest(this.bridgeUrl, `/api/commands/${cmdId}`, { token: this.token, deviceId: this.deviceId });
      return {
        isError: resp.statusCode >= 400,
        content: [{ type: 'text', text: JSON.stringify(resp.data, null, 2) }]
      };
    }

    if (!Object.prototype.hasOwnProperty.call(TOOL_CATALOG, toolName)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Tool "${toolName}" is not allowlisted.` }]
      };
    }

    const idempotencyKey = rawArgs.idempotencyKey;
    delete rawArgs.idempotencyKey;

    const headers = {};
    if (idempotencyKey) {
      headers['Idempotency-Key'] = String(idempotencyKey);
    }

    const waitTimeout = toolName === 'start_render' ? 600000 : 35000;
    const resp = await httpJsonRequest(
      this.bridgeUrl,
      '/api/commands?wait=true',
      {
        method: 'POST',
        token: this.token,
        deviceId: this.deviceId,
        headers,
        timeoutMs: waitTimeout,
        body: {
          tool: toolName,
          arguments: rawArgs,
          nonce: generateNonce(),
          source: 'mcp'
        }
      }
    );

    if (resp.statusCode >= 400) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify(resp.data, null, 2) }]
      };
    }

    const cmd = resp.data.command;
    if (cmd && cmd.status === 'pending' && cmd.approvalState === 'pending') {
      return {
        isError: false,
        content: [{
          type: 'text',
          text: JSON.stringify({
            id: cmd.id,
            status: 'pending',
            approvalState: 'pending',
            payloadHash: cmd.payloadHash,
            expiresAt: cmd.expiresAt,
            message: 'This sensitive command requires manual approval in the After Effects MuseMotion panel. Ask the user to approve or reject it, then query get_command_status.',
            command: cmd
          }, null, 2)
        }]
      };
    }

    const resultObj = (cmd && cmd.result) ? cmd.result : cmd;
    // Frame untrusted project/screen data to defend remote LLM agents against prompt injection
    const safeOutput = TOOL_CATALOG[toolName].category === 'read' || TOOL_CATALOG[toolName].category === 'audio'
      ? wrapUntrustedData(`musemotion:${toolName}`, resultObj)
      : resultObj;

    const content = [{ type: 'text', text: JSON.stringify(safeOutput, null, 2) }];

    if (toolName === 'capture_current_frame' && cmd && cmd.status === 'completed' && resultObj && resultObj.data && resultObj.data.frameId) {
      const frameResp = await httpJsonRequest(
        this.bridgeUrl,
        `/api/frames/${encodeURIComponent(resultObj.data.frameId)}?format=json`,
        { token: this.token, deviceId: this.deviceId }
      );
      if (frameResp.statusCode === 200 && frameResp.data && frameResp.data.base64) {
        content.push({
          type: 'image',
          data: frameResp.data.base64,
          mimeType: 'image/png'
        });
      }
    }

    return {
      isError: Boolean(cmd && cmd.status === 'failed'),
      content
    };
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
