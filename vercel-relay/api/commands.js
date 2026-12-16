'use strict';

const crypto = require('node:crypto');
const { loadStore, saveStore, computeOnline, verifyToken, parseBody, sendJson } = require('./_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 200, { ok: true });
  if (!verifyToken(req)) {
    return sendJson(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Invalid or missing X-MuseMotion-Token.' } });
  }

  const store = await loadStore();

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://localhost');
    const id = url.searchParams.get('id');
    if (id) {
      const cmd = store.commands.find((c) => c.id === id);
      if (!cmd) return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Command not found.' } });
      return sendJson(res, 200, { ok: true, command: cmd });
    }
    return sendJson(res, 200, {
      ok: true,
      bridgeOnline: computeOnline(store.bridgeStatus),
      bridgeStatus: { ...store.bridgeStatus, connected: computeOnline(store.bridgeStatus) },
      commands: store.commands.slice(-25).reverse()
    });
  }

  if (req.method === 'POST') {
    const body = parseBody(req);

    if (!body.tool || typeof body.tool !== 'string') {
      return sendJson(res, 400, { error: { code: 'INVALID_TOOL', message: 'Missing "tool" name.' } });
    }
    if (body.script || body.evalScript || body.code) {
      return sendJson(res, 403, { error: { code: 'ARBITRARY_SCRIPT_FORBIDDEN', message: 'Arbitrary ExtendScript is forbidden.' } });
    }

    const idemKey = req.headers['idempotency-key'] || body.idempotencyKey || null;
    if (idemKey) {
      const existing = store.commands.find((c) => c.idempotencyKey === String(idemKey));
      if (existing) {
        return sendJson(res, 200, { ok: true, deduplicated: true, command: existing });
      }
    }

    const cmd = {
      id: body.id || 'cmd_' + crypto.randomBytes(8).toString('hex'),
      tool: body.tool.trim(),
      arguments: body.arguments || {},
      requiresApproval: Boolean(body.requiresApproval),
      idempotencyKey: idemKey ? String(idemKey) : null,
      status: 'pending',
      source: body.source || 'cloud_api',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      result: null,
      error: null
    };

    store.commands.push(cmd);
    await saveStore(store);

    return sendJson(res, 202, { ok: true, deduplicated: false, command: cmd });
  }

  return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST.' } });
};
