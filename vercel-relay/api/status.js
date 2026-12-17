'use strict';

const { authenticateRequest, sendJson, handlePreflight } = require('./_auth');
const { getDeviceStatus } = require('./_store');
const { hasRequiredScopes } = require('../lib/scopes');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'GET') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' } });
  }

  try {
    const u = new URL(req.url, 'https://relay.invalid');
    if (u.searchParams.get('route') === 'health' || u.pathname.endsWith('/health')) {
      return sendJson(req, res, 200, {
        ok: true,
        service: 'musemotion-vercel-relay',
        version: '1.0.0'
      });
    }
  } catch (_e) {}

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
    const [info, lastAuthFailRaw, lifecycleRaw] = await Promise.all([
      getDeviceStatus(ctx.redis, ctx.deviceId),
      ctx.redis.command('GET', 'mm:diag:last_auth_fail'),
      ctx.redis.command('GET', `mm:diag:token_lifecycle:${ctx.deviceId}`)
    ]);
    let lastAuthFailure = null;
    let lastTokenLifecycle = null;
    try { if (lastAuthFailRaw) lastAuthFailure = JSON.parse(lastAuthFailRaw); } catch (_e) {}
    try { if (lifecycleRaw) lastTokenLifecycle = JSON.parse(lifecycleRaw); } catch (_e) {}

    return sendJson(req, res, 200, {
      ok: true,
      relayOnline: true,
      relayVersion: '2.0.0',
      deploymentId: process.env.VERCEL_DEPLOYMENT_ID || 'local',
      environment: process.env.VERCEL_ENV || 'production',
      redisNamespace: 'mm:',
      deviceId: ctx.deviceId,
      auth: {
        authenticated: true,
        tokenId: ctx.identity.id,
        role: ctx.identity.role,
        dynamic: Boolean(ctx.identity.dynamic)
      },
      lastAuthFailure,
      lastTokenLifecycle,
      bridgeOnline: info.status.connected,
      bridgeConnected: info.status.bridgeConnected,
      panelConnected: info.status.panelConnected,
      aeConnected: info.status.aeConnected,
      companionConnected: info.status.companionConnected,
      bridgeStatus: info.status,
      control: info.control,
      queueCount: info.queueCount,
      oldestPendingAgeSec: info.oldestPendingAgeSec,
      serverTime: info.status.serverTime
    });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Failed retrieving status.' }
    });
  }
};
