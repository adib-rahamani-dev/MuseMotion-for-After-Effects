'use strict';

const { loadStore, saveStore, verifyToken, sendJson } = require('../_store');

module.exports = (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
  }

  const store = loadStore();
  store.bridgeStatus = {
    connected: true,
    lastHeartbeatAt: new Date().toISOString()
  };

  const pending = store.commands.filter((c) => c.status === 'pending');
  for (const cmd of pending) {
    cmd.status = 'running';
    cmd.updatedAt = new Date().toISOString();
  }
  saveStore(store);

  return sendJson(res, 200, { ok: true, commands: pending });
};
