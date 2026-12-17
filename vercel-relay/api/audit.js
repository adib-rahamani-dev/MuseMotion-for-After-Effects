'use strict';

const { authenticateRequest, sendJson, handlePreflight } = require('./_auth');
const { listAuditLogs } = require('./_store');
const { hasRequiredScopes } = require('../lib/scopes');

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'GET') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    rateBucket: 'audit',
    ipLimit: 60,
    identityLimit: 30
  });
  if (!ctx) return;

  if (ctx.identity.role !== 'owner' && !hasRequiredScopes(ctx.identity.scopes, ['admin:manage'])) {
    return sendJson(req, res, 403, { error: { code: 'FORBIDDEN', message: 'Owner or admin scope required.' } });
  }

  try {
    const url = new URL(req.url, 'https://relay.invalid');
    const limit = Number(url.searchParams.get('limit') || 100);
    const logs = await listAuditLogs(ctx.redis, limit);
    return sendJson(req, res, 200, { ok: true, count: logs.length, entries: logs });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Failed retrieving audit logs.' }
    });
  }
};
