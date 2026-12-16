'use strict';

const { loadStore, saveStore, verifyToken, parseBody, sendJson } = require('../_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
  }

  const body = req.method === 'POST' ? parseBody(req) : {};
  const store = await loadStore();

  store.bridgeStatus = {
    ...store.bridgeStatus,
    connected: false,
    lastOfflineReason: body.reason || 'panel_closed',
    lastOfflineAt: new Date().toISOString()
  };

  await saveStore(store);
  return sendJson(res, 200, { ok: true, bridgeOnline: false });
};
