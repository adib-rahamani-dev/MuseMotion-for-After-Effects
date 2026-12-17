'use strict';

const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('./_auth');
const {
  getControlState,
  updateControlState,
  triggerEmergencyStop,
  appendAudit
} = require('./_store');
const { normalizeAccessMode, hasRequiredScopes } = require('../lib/scopes');
const { sha256Hex } = require('../lib/security');

const MAX_FULL_ACCESS_SESSION_MS = 60 * 60 * 1000; // Hard cap: 60 min

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);
  if (req.method !== 'POST') {
    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST.' } });
  }

  const ctx = await authenticateRequest(req, res, {
    requireSessionController: true,
    rateBucket: 'control',
    ipLimit: 60,
    identityLimit: 40
  });
  if (!ctx) return;

  const parsed = await readSafeBody(req);
  if (!parsed.ok) {
    return sendJson(req, res, parsed.statusCode || 400, { error: { code: 'INVALID_BODY', message: parsed.error } });
  }
  const body = parsed.value;
  const action = String(body.action || '').trim().toLowerCase();

  try {
    if (action === 'emergency_stop') {
      const stopRes = await triggerEmergencyStop(ctx.redis, ctx.deviceId, ctx.identity);
      const ctrl = await getControlState(ctx.redis, ctx.deviceId);
      return sendJson(req, res, 200, { ok: true, control: ctrl, cancelledCount: stopRes.cancelledCount });
    }

    if (action === 'clear_emergency_stop') {
      const ctrl = await updateControlState(ctx.redis, ctx.deviceId, {
        emergencyStopped: false,
        paused: false
      });
      await appendAudit(ctx.redis, 'emergency_stop_cleared', { deviceId: ctx.deviceId, actorId: ctx.identity.id });
      return sendJson(req, res, 200, { ok: true, control: ctrl });
    }

    if (action === 'pause') {
      const ctrl = await updateControlState(ctx.redis, ctx.deviceId, { paused: true });
      await appendAudit(ctx.redis, 'session_paused', { deviceId: ctx.deviceId, actorId: ctx.identity.id });
      return sendJson(req, res, 200, { ok: true, control: ctrl });
    }

    if (action === 'resume') {
      const current = await getControlState(ctx.redis, ctx.deviceId);
      if (current.emergencyStopped) {
        return sendJson(req, res, 423, { error: { code: 'EMERGENCY_STOP_ACTIVE', message: 'Cannot resume while Emergency Stop is active.' } });
      }
      const ctrl = await updateControlState(ctx.redis, ctx.deviceId, { paused: false });
      await appendAudit(ctx.redis, 'session_resumed', { deviceId: ctx.deviceId, actorId: ctx.identity.id });
      return sendJson(req, res, 200, { ok: true, control: ctrl });
    }

    if (action === 'revoke_full_access' || action === 'downgrade_access') {
      const targetMode = normalizeAccessMode(body.accessMode) || 'observe_only';
      const ctrl = await updateControlState(ctx.redis, ctx.deviceId, {
        accessMode: targetMode === 'full_access' ? 'api_edit' : targetMode,
        fullAccessExpiresAt: null
      });
      await appendAudit(ctx.redis, 'access_downgraded', { deviceId: ctx.deviceId, actorId: ctx.identity.id, accessMode: ctrl.accessMode });
      return sendJson(req, res, 200, { ok: true, control: ctrl });
    }

    if (action === 'set_access_mode') {
      const targetMode = normalizeAccessMode(body.accessMode);
      if (!targetMode) {
        return sendJson(req, res, 400, {
          error: { code: 'INVALID_ACCESS_MODE', message: 'accessMode must be observe_only, api_edit, guided_computer_use, or full_access.' }
        });
      }
      const patch = { accessMode: targetMode, fullAccessExpiresAt: null };
      if (targetMode === 'full_access') {
        if (body.confirmFullAccess !== true) {
          return sendJson(req, res, 400, {
            error: { code: 'DELIBERATE_CONFIRMATION_REQUIRED', message: 'Enabling Full Access requires explicit confirmFullAccess=true and a bounded session duration.' }
          });
        }
        const durationMs = Math.max(60000, Math.min(Number(body.sessionDurationMs) || (30 * 60 * 1000), MAX_FULL_ACCESS_SESSION_MS));
        patch.fullAccessExpiresAt = new Date(Date.now() + durationMs).toISOString();
      }
      if (Array.isArray(body.allowedApps)) {
        patch.allowedApps = body.allowedApps
          .filter((a) => typeof a === 'string' && a.trim().length > 0 && a.length <= 120)
          .slice(0, 20);
      }
      const ctrl = await updateControlState(ctx.redis, ctx.deviceId, patch);
      await appendAudit(ctx.redis, 'access_mode_changed', {
        deviceId: ctx.deviceId,
        actorId: ctx.identity.id,
        accessMode: ctrl.accessMode,
        fullAccessExpiresAt: ctrl.fullAccessExpiresAt
      });
      return sendJson(req, res, 200, { ok: true, control: ctrl });
    }

    if (action === 'revoke_token') {
      if (!hasRequiredScopes(ctx.identity.scopes, ['admin:manage']) && ctx.identity.role !== 'owner') {
        return sendJson(req, res, 403, { error: { code: 'FORBIDDEN', message: 'Owner or admin role required to revoke tokens.' } });
      }
      const tokenOrHash = String(body.tokenHash || body.token || '').trim();
      if (!tokenOrHash) {
        return sendJson(req, res, 400, { error: { code: 'INVALID_REQUEST', message: 'Provide tokenHash (preferred) or token to revoke.' } });
      }
      const hash = /^[a-f0-9]{64}$/i.test(tokenOrHash) ? tokenOrHash.toLowerCase() : sha256Hex(tokenOrHash);
      await ctx.redis.command('SADD', 'mm:revoked', hash);
      await appendAudit(ctx.redis, 'token_revoked', { actorId: ctx.identity.id, tokenHashPrefix: hash.slice(0, 12) });
      return sendJson(req, res, 200, { ok: true, revokedHashPrefix: hash.slice(0, 12) });
    }

    return sendJson(req, res, 400, { error: { code: 'UNKNOWN_ACTION', message: `Unsupported control action "${action}".` } });
  } catch (err) {
    return sendJson(req, res, err.statusCode || 500, {
      error: { code: err.code || 'INTERNAL_ERROR', message: 'Control action failed.' }
    });
  }
};
