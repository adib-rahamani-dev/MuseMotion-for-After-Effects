'use strict';

const crypto = require('node:crypto');
const {
  authenticateRequest,
  sendJson,
  handlePreflight,
  readSafeBody
} = require('./_auth');
const {
  enqueueCommand,
  getCommandById,
  canReadCommand,
  sanitizeCommandView,
  getControlState,
  getDeviceStatus
} = require('./_store');
const { validateCommandRequest } = require('../lib/tool-catalog');
const { hasRequiredScopes, isAccessAllowed } = require('../lib/scopes');
const { MuseMotionMcpCore } = require('../lib/mcp-core');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function createRelayBackend(ctx, req) {
  return async (method, reqPath, body, headers = {}, timeoutMs = 35000) => {
    if (method === 'GET' && reqPath === '/api/status') {
      const [statusInfo, control] = await Promise.all([
        getDeviceStatus(ctx.redis, ctx.deviceId),
        getControlState(ctx.redis, ctx.deviceId)
      ]);
      return {
        statusCode: 200,
        data: {
          ok: true,
          deviceId: ctx.deviceId,
          bridgeOnline: statusInfo.status.connected,
          bridgeStatus: statusInfo.status,
          accessMode: control.accessMode,
          paused: control.paused,
          emergencyStopped: control.emergencyStopped
        }
      };
    }

    if (method === 'GET' && reqPath.startsWith('/api/commands')) {
      const u = new URL(reqPath, 'https://relay.invalid');
      const id = u.searchParams.get('id');
      const cmd = id ? await getCommandById(ctx.redis, id) : null;
      if (!cmd || !canReadCommand(ctx.identity, cmd, ctx.deviceId)) {
        return { statusCode: 404, data: { error: { code: 'NOT_FOUND', message: 'Command not found.' } } };
      }
      return { statusCode: 200, data: { ok: true, command: sanitizeCommandView(cmd) } };
    }

    if (method === 'POST' && reqPath.startsWith('/api/commands')) {
      const control = await getControlState(ctx.redis, ctx.deviceId);
      const validation = validateCommandRequest(body, {
        skipPathCheck: true,
        currentAccessMode: control.accessMode
      });
      if (!validation.ok) {
        return { statusCode: 400, data: { error: { code: validation.code, message: validation.message } } };
      }
      if (!hasRequiredScopes(ctx.identity.scopes, validation.toolDef.requiredScopes)) {
        return {
          statusCode: 403,
          data: { error: { code: 'INSUFFICIENT_SCOPE', message: `Missing required scope(s) for "${validation.toolDef.name}".` } }
        };
      }
      if (!validation.arguments.dryRun && !isAccessAllowed(control.accessMode, validation.toolDef.accessLevel)) {
        return {
          statusCode: 403,
          data: {
            error: {
              code: 'ACCESS_MODE_DENIED',
              message: `Tool "${validation.toolDef.name}" requires access mode "${validation.toolDef.accessLevel}", current mode is "${control.accessMode}".`
            }
          }
        };
      }

      const idemKey = headers['Idempotency-Key'] || req.headers['idempotency-key'] || body.idempotencyKey || null;
      const enq = await enqueueCommand(ctx.redis, {
        deviceId: ctx.deviceId,
        requester: ctx.identity,
        toolDef: validation.toolDef,
        arguments: validation.arguments,
        requiresApproval: validation.requiresApproval,
        irreversible: validation.irreversible,
        destructive: validation.destructive,
        idempotencyKey: idemKey,
        nonce: body.nonce || null,
        source: 'mcp_http'
      });

      if (!enq.ok) {
        return { statusCode: enq.statusCode || 400, data: { error: { code: enq.code, message: enq.message } } };
      }

      let cmd = enq.command;
      const maxWait = Math.min(Number(timeoutMs) || 25000, 25000);
      const deadline = Date.now() + maxWait;
      while (
        cmd &&
        (cmd.status === 'pending' || cmd.status === 'running') &&
        cmd.approvalState !== 'pending' &&
        Date.now() < deadline
      ) {
        await sleep(300);
        const latest = await getCommandById(ctx.redis, cmd.id);
        if (latest) cmd = latest;
      }

      return {
        statusCode: 200,
        data: { ok: true, deduplicated: enq.deduplicated, command: sanitizeCommandView(cmd) }
      };
    }

    return { statusCode: 404, data: { error: { code: 'NOT_FOUND', message: 'Unsupported backend route.' } } };
  };
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);

  const method = String(req.method || 'POST').toUpperCase();
  const ctx = await authenticateRequest(req, res, {
    rateBucket: 'mcp_http',
    ipLimit: 120,
    identityLimit: 90
  });
  if (!ctx) return;

  const sessionId = req.headers['mcp-session-id'] || crypto.randomUUID();
  res.setHeader('Mcp-Session-Id', sessionId);

  if (method === 'DELETE') {
    return sendJson(req, res, 200, { ok: true, sessionClosed: true, sessionId });
  }

  if (method === 'GET') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache');
    res.write(`event: endpoint\ndata: /mcp\n\n`);
    res.write(`: connected session=${sessionId}\n\n`);
    res.end();
    return;
  }

  if (method !== 'POST') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST, GET, or DELETE.' } });
  }

  const parsed = await readSafeBody(req);
  if (!parsed.ok) {
    return sendJson(req, res, parsed.statusCode || 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: parsed.error }
    });
  }

  const core = new MuseMotionMcpCore(createRelayBackend(ctx, req));
  const reply = await core.handleJsonRpc(parsed.value);

  if (reply === null) {
    res.statusCode = 202;
    res.end();
    return;
  }

  const accept = String(req.headers.accept || '');
  if (accept.includes('text/event-stream') && !accept.includes('application/json')) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache');
    res.write(`event: message\ndata: ${JSON.stringify(reply)}\n\n`);
    res.end();
    return;
  }

  return sendJson(req, res, 200, reply);
};
