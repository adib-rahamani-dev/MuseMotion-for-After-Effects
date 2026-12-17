'use strict';

const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('../_auth');
const {
  claimPendingCommands,
  recordHeartbeat,
  getControlState
} = require('../_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'POST' && method !== 'GET') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST or GET.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    requireWorker: true,
    rateBucket: 'worker_poll',
    ipLimit: 240,
    identityLimit: 180
  });
  if (!ctx) return;

  try {
    let body = {};
    if (method === 'POST') {
      const parsed = await readSafeBody(req);
      if (!parsed.ok) {
        return sendJson(req, res, parsed.statusCode || 400, { error: { code: 'INVALID_BODY', message: parsed.error } });
      }
      body = parsed.value;
    }

    const url = new URL(req.url, 'https://relay.invalid');
    const requestedExec = body.executor || url.searchParams.get('executor') || (ctx.identity.role === 'desktop_companion' ? 'computer' : 'ae');
    const executor = requestedExec === 'computer' ? 'computer' : 'ae';

    // Desktop Companion may only poll computer queue; AE bridge/panel may only poll AE queue
    if (ctx.identity.role === 'desktop_companion' && executor !== 'computer') {
      return sendJson(req, res, 403, { error: { code: 'EXECUTOR_MISMATCH', message: 'Companion can only poll computer queue.' } });
    }
    if (ctx.identity.role === 'ae_bridge' && executor !== 'ae') {
      return sendJson(req, res, 403, { error: { code: 'EXECUTOR_MISMATCH', message: 'AE bridge can only poll AE queue.' } });
    }

    const hb = await recordHeartbeat(ctx.redis, ctx.deviceId, {
      workerType: executor === 'computer' ? 'companion' : 'ae',
      accessMode: body.accessMode || url.searchParams.get('accessMode') || url.searchParams.get('accessLevel'),
      aeVersion: body.aeVersion || null,
      platform: body.platform || null,
      source: body.source || url.searchParams.get('source') || ctx.identity.role,
      aeLive: body.aeLive !== false
    });

    const control = await getControlState(ctx.redis, ctx.deviceId);
    const commands = await claimPendingCommands(ctx.redis, {
      deviceId: ctx.deviceId,
      executor,
      workerRole: ctx.identity.role,
      maxClaim: Number(body.maxClaim || 3)
    });

    return sendJson(req, res, 200, {
      ok: true,
      deviceId: ctx.deviceId,
      executor,
      lastHeartbeatAt: hb.lastHeartbeatAt,
      control,
      commands
    });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Poll failed.' }
    });
  }
};
