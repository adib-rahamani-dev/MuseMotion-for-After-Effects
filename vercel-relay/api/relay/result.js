'use strict';

const { loadStore, saveStore, verifyToken, sendJson } = require('../_store');

module.exports = (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid token.' } });
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  const store = loadStore();
  const cmd = store.commands.find((c) => c.id === body.id);
  if (!cmd) {
    return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Command not found.' } });
  }

  cmd.status = body.status || 'completed';
  cmd.result = body.result || null;
  cmd.error = body.error || null;
  cmd.updatedAt = new Date().toISOString();
  saveStore(store);

  return sendJson(res, 200, { ok: true, command: cmd });
};
