'use strict';

const { loadStore, saveStore, verifyToken, parseBody, sendJson } = require('../_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
  }
  if (req.method !== 'POST' && req.method !== 'GET') {
    return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST or GET.' } });
  }

  const body = req.method === 'POST' ? parseBody(req) : {};
  const store = await loadStore();

  store.bridgeStatus = {
    ...store.bridgeStatus,
    connected: true,
    lastHeartbeatAt: new Date().toISOString(),
    accessLevel: body.accessLevel || store.bridgeStatus.accessLevel || 'safe_edit',
    aeVersion: body.aeVersion || store.bridgeStatus.aeVersion || null,
    projectSummary: body.projectSummary !== undefined ? body.projectSummary : store.bridgeStatus.projectSummary,
    source: body.source || store.bridgeStatus.source || 'cep_panel'
  };

  await saveStore(store);

  return sendJson(res, 200, {
    ok: true,
    bridgeOnline: true,
    lastHeartbeatAt: store.bridgeStatus.lastHeartbeatAt,
    queueCount: store.commands.filter((c) => c.status === 'pending' || c.status === 'running').length
  });
};
