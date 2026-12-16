'use strict';

const { loadStore, saveStore, verifyToken, sendJson } = require('./_store');

module.exports = (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
  }

  const store = loadStore();
  const lastHb = store.bridgeStatus.lastHeartbeatAt ? Date.parse(store.bridgeStatus.lastHeartbeatAt) : 0;
  const online = Boolean(lastHb && (Date.now() - lastHb) < 15000);

  return sendJson(res, 200, {
    ok: true,
    bridgeOnline: online,
    bridgeStatus: store.bridgeStatus,
    queueCount: store.commands.filter((c) => c.status === 'pending' || c.status === 'running').length
  });
};
