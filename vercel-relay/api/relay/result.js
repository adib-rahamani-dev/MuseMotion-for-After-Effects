'use strict';

const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('../_auth');
const { completeCommand, sanitizeCommandView } = require('../_store');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    requireWorker: true,
    rateBucket: 'worker_result',
    ipLimit: 180,
    identityLimit: 120
  });
  if (!ctx) return;

  const parsed = await readSafeBody(req);
  if (!parsed.ok) {
    return sendJson(req, res, parsed.statusCode || 400, { error: { code: 'INVALID_BODY', message: parsed.error } });
  }
  const body = parsed.value;
  if (!body.id || typeof body.id !== 'string') {
    return sendJson(req, res, 400, { error: { code: 'INVALID_REQUEST', message: 'Missing command "id".' } });
  }

  try {
    const comp = await completeCommand(ctx.redis, {
      id: body.id.trim(),
      deviceId: ctx.deviceId,
      status: body.status || 'completed',
      result: body.result || null,
      error: body.error || null
    });
    if (!comp.ok) {
      return sendJson(req, res, comp.statusCode || 400, { error: { code: comp.code, message: comp.message } });
    }
    return sendJson(req, res, 200, { ok: true, command: sanitizeCommandView(comp.command) });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Result submission failed.' }
    });
  }
};
