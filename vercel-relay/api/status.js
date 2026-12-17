'use strict';

const { authenticateRequest, sendJson, handlePreflight } = require('./_auth');
const { getDeviceStatus } = require('./_store');
const { hasRequiredScopes } = require('../lib/scopes');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'GET') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' } });
  }

  const ctx = await authenticateRequest(req, res, { rateBucket: 'status', ipLimit: 180, identityLimit: 120 });
  if (!ctx) return;

  const canReadStatus =
    hasRequiredScopes(ctx.identity.scopes, ['project:read']) ||
    hasRequiredScopes(ctx.identity.scopes, ['computer:observe']) ||
    hasRequiredScopes(ctx.identity.scopes, ['avatar:control']);

  if (!canReadStatus) {
    return sendJson(req, res, 403, { error: { code: 'INSUFFICIENT_SCOPE', message: 'Insufficient authorization scope.' } });
  }

  try {
    const info = await getDeviceStatus(ctx.redis, ctx.deviceId);
    return sendJson(req, res, 200, {
      ok: true,
      deviceId: ctx.deviceId,
      bridgeOnline: info.status.connected,
      bridgeStatus: info.status,
      control: info.control,
      queueCount: info.queueCount
    });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Failed retrieving status.' }
    });
  }
};
