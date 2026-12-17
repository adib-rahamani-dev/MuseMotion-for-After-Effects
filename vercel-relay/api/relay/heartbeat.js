'use strict';

const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('../_auth');
const { recordHeartbeat, getDeviceStatus } = require('../_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    requireWorker: true,
    rateBucket: 'worker_hb',
    ipLimit: 180,
    identityLimit: 120
  });
  if (!ctx) return;

  const parsed = await readSafeBody(req);
  if (!parsed.ok) {
    return sendJson(req, res, parsed.statusCode || 400, { error: { code: 'INVALID_BODY', message: parsed.error } });
  }
  const body = parsed.value;

  try {
    // Privacy minimization: NEVER store raw project names/content in relay heartbeat
    const workerType = body.workerType === 'companion' || ctx.identity.role === 'desktop_companion' ? 'companion' : 'ae';
    const hb = await recordHeartbeat(ctx.redis, ctx.deviceId, {
      workerType,
      accessMode: body.accessMode || body.accessLevel || null,
      aeVersion: body.aeVersion || null,
      platform: body.platform || null,
      source: body.source || ctx.identity.role,
      aeLive: body.aeLive !== false,
      panelConnected: body.panelConnected !== undefined ? Boolean(body.panelConnected) : null,
      bridgeConnected: body.bridgeConnected !== undefined ? Boolean(body.bridgeConnected) : null,
      companionConnected: body.companionConnected !== undefined ? Boolean(body.companionConnected) : null,
      activeProject: body.activeProject !== undefined ? body.activeProject : undefined,
      activeComposition: body.activeComposition !== undefined ? body.activeComposition : undefined
    });
    const info = await getDeviceStatus(ctx.redis, ctx.deviceId);
    return sendJson(req, res, 200, {
      ok: true,
      deviceId: ctx.deviceId,
      bridgeOnline: info.status.connected,
      lastHeartbeatAt: hb.lastHeartbeatAt,
      control: info.control,
      queueCount: info.queueCount
    });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Heartbeat failed.' }
    });
  }
};
