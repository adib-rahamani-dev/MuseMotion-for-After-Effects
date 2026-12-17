'use strict';

const {
  authenticateRequest,
  sendJson,
  handlePreflight,
  readSafeBody,
  enforceRateLimit
} = require('./_auth');
const {
  enqueueCommand,
  getCommandById,
  listRecentCommands,
  canReadCommand,
  sanitizeCommandView,
  getControlState,
  getDeviceStatus
} = require('./_store');
const { validateCommandRequest } = require('../lib/tool-catalog');
const { hasRequiredScopes, isAccessAllowed } = require('../lib/scopes');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);

  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    rateBucket: method === 'POST' ? 'cmd_write' : 'cmd_read',
    ipLimit: method === 'POST' ? 90 : 180,
    identityLimit: method === 'POST' ? 60 : 120
  });
  if (!ctx) return;

  try {
    if (method === 'GET') {
      const url = new URL(req.url, 'https://relay.invalid');
      const id = url.searchParams.get('id');
      if (id) {
        const cmd = await getCommandById(ctx.redis, id);
        if (!cmd || !canReadCommand(ctx.identity, cmd, ctx.deviceId)) {
          return sendJson(req, res, 404, { error: { code: 'NOT_FOUND', message: 'Command not found.' } });
        }
        return sendJson(req, res, 200, { ok: true, command: sanitizeCommandView(cmd) });
      }

      const limit = Number(url.searchParams.get('limit') || 25);
      const [statusInfo, commands] = await Promise.all([
        getDeviceStatus(ctx.redis, ctx.deviceId),
        listRecentCommands(ctx.redis, ctx.deviceId, { limit, requester: ctx.identity })
      ]);
      return sendJson(req, res, 200, {
        ok: true,
        deviceId: ctx.deviceId,
        bridgeOnline: statusInfo.status.connected,
        bridgeStatus: statusInfo.status,
        commands
      });
    }

    // POST /api/commands
    const parsed = await readSafeBody(req);
    if (!parsed.ok) {
      return sendJson(req, res, parsed.statusCode || 400, {
        error: { code: 'INVALID_BODY', message: parsed.error }
      });
    }
    const body = parsed.value;
    const control = await getControlState(ctx.redis, ctx.deviceId);

    const validation = validateCommandRequest(body, {
      skipPathCheck: true, // Local bridge enforces canonical OS allowedPaths locally
      currentAccessMode: control.accessMode
    });
    if (!validation.ok) {
      const status = ['ARBITRARY_SCRIPT_FORBIDDEN', 'UNSAFE_EXPRESSION', 'PATH_NOT_ALLOWED'].includes(validation.code) ? 403 : 400;
      return sendJson(req, res, status, { error: { code: validation.code, message: validation.message } });
    }

    // Per-command-type rate limit (tighter for mutating/render/computer tools)
    const cmdTypeLimit = validation.toolDef.category === 'render' ? 10 : (validation.toolDef.mutating ? 40 : 120);
    const typeRl = await enforceRateLimit(
      ctx.redis,
      `tool:${ctx.identity.id}:${validation.toolDef.category}`,
      { limit: cmdTypeLimit, windowSec: 60 }
    );
    if (!typeRl.ok) {
      res.setHeader('Retry-After', String(typeRl.retryAfterSec));
      return sendJson(req, res, 429, { error: { code: 'RATE_LIMITED', message: 'Command category rate limit exceeded.' } });
    }

    // Enforce least-privilege scopes on the authenticated identity
    if (!hasRequiredScopes(ctx.identity.scopes, validation.toolDef.requiredScopes)) {
      return sendJson(req, res, 403, {
        error: {
          code: 'INSUFFICIENT_SCOPE',
          message: `Missing required scope(s) for "${validation.toolDef.name}".`
        }
      });
    }

    // Enforce current device access mode (unless dryRun on read-compatible checks)
    if (!validation.arguments.dryRun && !isAccessAllowed(control.accessMode, validation.toolDef.accessLevel)) {
      return sendJson(req, res, 403, {
        error: {
          code: 'ACCESS_MODE_DENIED',
          message: `Tool "${validation.toolDef.name}" requires access mode "${validation.toolDef.accessLevel}", current mode is "${control.accessMode}".`
        }
      });
    }

    const idemKey = req.headers['idempotency-key'] || body.idempotencyKey || null;
    const nonce = body.nonce || req.headers['x-musemotion-nonce'] || null;

    const enq = await enqueueCommand(ctx.redis, {
      deviceId: ctx.deviceId,
      requester: ctx.identity,
      toolDef: validation.toolDef,
      arguments: validation.arguments,
      requiresApproval: validation.requiresApproval,
      irreversible: validation.irreversible,
      destructive: validation.destructive,
      idempotencyKey: idemKey,
      nonce,
      ttlMs: body.ttlMs,
      source: body.source || ctx.identity.role
    });

    if (!enq.ok) {
      return sendJson(req, res, enq.statusCode || 400, {
        error: { code: enq.code, message: enq.message }
      });
    }

    return sendJson(req, res, enq.deduplicated ? 200 : 202, {
      ok: true,
      deduplicated: enq.deduplicated,
      command: sanitizeCommandView(enq.command)
    });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Command operation failed.' }
    });
  }
};
