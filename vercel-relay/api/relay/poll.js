'use strict';

const { loadStore, saveStore, verifyToken, sendJson } = require('../_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
  }

  const url = new URL(req.url, 'http://localhost');
  const accessLevel = url.searchParams.get('accessLevel');
  const source = url.searchParams.get('source');

  const store = await loadStore();
  store.bridgeStatus = {
    ...store.bridgeStatus,
    connected: true,
    lastHeartbeatAt: new Date().toISOString(),
    ...(accessLevel ? { accessLevel } : {}),
    ...(source ? { source } : {})
  };

  const pending = store.commands.filter((c) => c.status === 'pending');
  for (const cmd of pending) {
    cmd.status = 'running';
    cmd.updatedAt = new Date().toISOString();
  }
  await saveStore(store);

  return sendJson(res, 200, {
    ok: true,
    lastHeartbeatAt: store.bridgeStatus.lastHeartbeatAt,
    commands: pending
  });
};
