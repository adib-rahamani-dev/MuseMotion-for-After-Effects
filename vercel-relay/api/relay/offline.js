'use strict';

const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('../_auth');
const { recordOffline } = require('../_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    requireWorker: true,
    rateBucket: 'worker_hb',
    ipLimit: 60,
    identityLimit: 40
  });
  if (!ctx) return;

  const parsed = await readSafeBody(req);
  const body = parsed.ok ? parsed.value : {};

  try {
    const workerType = body.workerType === 'companion' || ctx.identity.role === 'desktop_companion' ? 'companion' : 'ae';
    await recordOffline(ctx.redis, ctx.deviceId, {
      workerType,
      reason: body.reason || 'worker_closed'
    });
    return sendJson(req, res, 200, { ok: true, bridgeOnline: false, workerType });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Offline notification failed.' }
    });
  }
};
