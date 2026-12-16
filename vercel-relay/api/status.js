'use strict';

const { loadStore, computeOnline, verifyToken, sendJson } = require('./_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
  }

  const store = await loadStore();
  const online = computeOnline(store.bridgeStatus);
  const statusView = {
    ...store.bridgeStatus,
    connected: online
  };

  return sendJson(res, 200, {
    ok: true,
    bridgeOnline: online,
    bridgeStatus: statusView,
    queueCount: store.commands.filter((c) => c.status === 'pending' || c.status === 'running').length
  });
};
