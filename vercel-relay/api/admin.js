'use strict';

const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('./_auth');
const { generateAgentToken, listAgentTokens, revokeAgentToken, rotateAgentToken } = require('./_tokens');
const { listAuditLogs } = require('./_store');
const { hasRequiredScopes } = require('../lib/scopes');

async function handleAudit(req, res) {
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
}

async function handleTokens(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  if (!['GET', 'POST', 'DELETE'].includes(method)) {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET, POST, or DELETE.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    requireSessionController: true,
    rateBucket: 'tokens',
    ipLimit: 60,
    identityLimit: 30
  });
  if (!ctx) return;

  try {
    if (method === 'GET') {
      const tokens = await listAgentTokens(ctx.redis, ctx.deviceId);
      return sendJson(req, res, 200, { ok: true, deviceId: ctx.deviceId, tokens });
    }

    if (method === 'DELETE') {
      const u = new URL(req.url, 'https://relay.invalid');
      const tokenId = u.searchParams.get('id');
      if (!tokenId) return sendJson(req, res, 400, { error: { code: 'INVALID_ARGUMENT', message: 'id query param required.' } });
      const out = await revokeAgentToken(ctx.redis, { deviceId: ctx.deviceId, tokenId });
      return sendJson(req, res, out.ok ? 200 : 404, out.ok ? out : { error: { code: out.code, message: out.message } });
    }

    const parsed = await readSafeBody(req);
    if (!parsed.ok) return sendJson(req, res, 400, { error: { code: 'INVALID_BODY', message: parsed.error } });
    const body = parsed.value || {};

    if (body.action === 'revoke') {
      const out = await revokeAgentToken(ctx.redis, { deviceId: ctx.deviceId, tokenId: body.tokenId });
      return sendJson(req, res, out.ok ? 200 : 404, out.ok ? out : { error: { code: out.code, message: out.message } });
    }

    if (body.action === 'rotate') {
      const rotated = await rotateAgentToken(ctx.redis, {
        deviceId: ctx.deviceId,
        tokenId: body.tokenId || null,
        actorId: ctx.identity.id
      });
      return sendJson(req, res, 200, { ok: true, ...rotated });
    }

    const created = await generateAgentToken(ctx.redis, {
      deviceId: ctx.deviceId,
      label: body.label || 'External AI Agent',
      role: body.role || 'remote_agent',
      scopes: body.scopes || null,
      expiresInDays: body.nonExpiring ? null : (body.expiresInDays || 90),
      actorId: ctx.identity.id
    });
    return sendJson(req, res, 201, { ok: true, ...created });
  } catch (err) {
    return sendJson(req, res, 500, { error: { code: 'INTERNAL_ERROR', message: err.message } });
  }
}

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  const url = new URL(req.url, 'https://relay.invalid');
  const route = url.searchParams.get('route');
  if (route === 'audit' || url.pathname.endsWith('/audit')) {
    return handleAudit(req, res);
  }
  return handleTokens(req, res);
};
