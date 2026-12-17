'use strict';

const {
  buildIdentityRegistry,
  extractTokenFromHeaders,
  hasRequiredScopes,
  isAllowedOrigin,
  safeJsonParse,
  sha256Hex
} = require('../lib/security');
const { getRedisClient } = require('./_redis');
const { authenticateDynamicToken } = require('./_tokens');
const { authenticateOAuthAccessToken } = require('./_oauth');

const OAUTH_RESOURCE_META_HEADER = 'Bearer resource_metadata="https://musemotion-relay.vercel.app/.well-known/oauth-protected-resource/mcp"';

const MAX_RELAY_BODY_BYTES = 256 * 1024; // 256 KB strict request cap

function getAllowedOrigins(env = process.env) {
  const raw = env.MUSEMOTION_ALLOWED_ORIGINS || '';
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (env.VERCEL_URL) {
    list.push(`https://${env.VERCEL_URL}`);
  }
  if (env.VERCEL_PROJECT_PRODUCTION_URL) {
    list.push(`https://${env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  return Array.from(new Set(list));
}

function applySecurityHeaders(req, res, env = process.env) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('Vary', 'Origin');

  const origin = req.headers && req.headers.origin;
  const allowedOrigins = getAllowedOrigins(env);
  const hostOrigin = req.headers && req.headers.host ? `https://${req.headers.host}` : null;
  if (hostOrigin) allowedOrigins.push(hostOrigin);

  if (origin && isAllowedOrigin(origin, allowedOrigins, { allowFileOrigin: false, allowNullOrigin: false })) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-MuseMotion-Token, X-MuseMotion-Device, X-MuseMotion-Client, Idempotency-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}

function sendJson(req, res, statusCode, payload, env = process.env) {
  res.statusCode = statusCode;
  applySecurityHeaders(req, res, env);
  res.end(JSON.stringify(payload));
}

function handlePreflight(req, res, env = process.env) {
  const origin = req.headers && req.headers.origin;
  const allowedOrigins = getAllowedOrigins(env);
  const hostOrigin = req.headers && req.headers.host ? `https://${req.headers.host}` : null;
  if (hostOrigin) allowedOrigins.push(hostOrigin);

  if (origin && !isAllowedOrigin(origin, allowedOrigins, { allowFileOrigin: false, allowNullOrigin: false })) {
    sendJson(req, res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin request blocked.' } }, env);
    return true;
  }
  sendJson(req, res, 204, { ok: true }, env);
  return true;
}

function validateCsrfAndContentType(req, res, env = process.env) {
  const origin = req.headers && req.headers.origin;
  if (origin) {
    const allowedOrigins = getAllowedOrigins(env);
    const hostOrigin = req.headers && req.headers.host ? `https://${req.headers.host}` : null;
    if (hostOrigin) allowedOrigins.push(hostOrigin);
    if (!isAllowedOrigin(origin, allowedOrigins, { allowFileOrigin: false, allowNullOrigin: false })) {
      sendJson(req, res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Cross-origin request blocked.' } }, env);
      return false;
    }
  }

  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
    const ct = String((req.headers && req.headers['content-type']) || '').toLowerCase();
    if (ct && !ct.includes('application/json')) {
      sendJson(req, res, 415, { error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Content-Type must be application/json.' } }, env);
      return false;
    }
  }
  return true;
}

function getClientIp(req) {
  const xff = req.headers && req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

async function readSafeBody(req) {
  if (req.body !== undefined) {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    return safeJsonParse(raw, { maxBytes: MAX_RELAY_BODY_BYTES });
  }
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_RELAY_BODY_BYTES) {
        failed = true;
        resolve({ ok: false, error: 'Request payload too large.', statusCode: 413 });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      resolve(safeJsonParse(raw, { maxBytes: MAX_RELAY_BODY_BYTES }));
    });
    req.on('error', () => {
      if (failed) return;
      failed = true;
      resolve({ ok: false, error: 'Failed reading request stream.', statusCode: 400 });
    });
  });
}

async function enforceRateLimit(redis, bucketKey, { limit = 60, windowSec = 60 } = {}) {
  const key = `mm:rl:${bucketKey}`;
  const lua = `
    local c = redis.call('INCR', KEYS[1])
    if c == 1 then
      redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
    end
    local ttl = redis.call('TTL', KEYS[1])
    return {c, ttl}
  `;
  const [count, ttl] = await redis.evalScript(lua, [key], [windowSec]);
  if (Number(count) > limit) {
    return { ok: false, retryAfterSec: Math.max(1, Number(ttl || windowSec)) };
  }
  return { ok: true, remaining: Math.max(0, limit - Number(count)) };
}

/**
 * Authenticate every non-health relay request (strictly fail-closed).
 * Verifies:
 * - CSRF / Origin / Content-Type
 * - Registry configured (503 if unconfigured; NEVER allows anonymous access)
 * - Token validity via constant-time SHA-256 comparison
 * - Redis-backed token revocation list
 * - Token expiry and optional device binding
 * - Required scopes and/or role constraints
 * - Per-IP and per-identity rate limits
 */
async function authenticateRequest(req, res, {
  requiredScopes = [],
  requireWorker = false,
  requireApprover = false,
  requireSessionController = false,
  rateBucket = 'api',
  ipLimit = 120,
  identityLimit = 90,
  env = process.env
} = {}) {
  if (!validateCsrfAndContentType(req, res, env)) {
    return null;
  }

  const registry = buildIdentityRegistry({ env });
  if (!registry.isConfigured()) {
    sendJson(req, res, 503, {
      error: {
        code: 'AUTH_NOT_CONFIGURED',
        message: 'Authentication is not configured on relay. Refusing access (fail-closed).'
      }
    }, env);
    return null;
  }

  const redis = getRedisClient(env);
  if (!redis.configured) {
    sendJson(req, res, 503, {
      error: {
        code: 'STORAGE_UNCONFIGURED',
        message: 'Durable Redis storage is not configured on relay.'
      }
    }, env);
    return null;
  }

  const clientIp = getClientIp(req);
  const ipHash = sha256Hex(clientIp).slice(0, 16);
  const ipRl = await enforceRateLimit(redis, `ip:${rateBucket}:${ipHash}`, { limit: ipLimit, windowSec: 60 });
  if (!ipRl.ok) {
    res.setHeader('Retry-After', String(ipRl.retryAfterSec));
    sendJson(req, res, 429, { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, env);
    return null;
  }

  // Never accept tokens in URL query strings!
  try {
    const parsedUrl = new URL(req.url, 'https://relay.invalid');
    if (parsedUrl.searchParams.has('token') || parsedUrl.searchParams.has('api_key') || parsedUrl.searchParams.has('auth')) {
      sendJson(req, res, 400, {
        error: { code: 'SECRET_IN_QUERY_FORBIDDEN', message: 'Credentials must never be passed in URL query strings.' }
      }, env);
      return null;
    }
  } catch (_e) {}

  const providedToken = extractTokenFromHeaders(req.headers || {});
  const deviceHeader = (req.headers && req.headers['x-musemotion-device'])
    ? String(req.headers['x-musemotion-device']).trim().slice(0, 80)
    : null;

  let externalRevokedSet = null;
  if (providedToken) {
    const tokHash = sha256Hex(providedToken);
    const isRevoked = await redis.command('SISMEMBER', 'mm:revoked', tokHash);
    if (Number(isRevoked) === 1) {
      externalRevokedSet = new Set([tokHash]);
    }
  }

  let authRes = registry.authenticate(providedToken, {
    deviceId: deviceHeader,
    externalRevokedSet
  });

  if (!authRes.ok && providedToken && (!externalRevokedSet || externalRevokedSet.size === 0)) {
    const dyn = await authenticateDynamicToken(redis, providedToken, deviceHeader);
    if (dyn.ok) {
      authRes = dyn;
    } else {
      const oauth = await authenticateOAuthAccessToken(redis, providedToken);
      if (oauth.ok) authRes = oauth;
      else if (oauth.reason) authRes.reason = oauth.reason;
    }
  }

  if (!authRes.ok) {
    const hdrs = req.headers || {};
    const headerUsed = hdrs['x-musemotion-token']
      ? 'x-musemotion-token'
      : (hdrs['authorization'] ? 'authorization' : 'none');
    const rawAuthStr = typeof hdrs['authorization'] === 'string' ? hdrs['authorization'] : '';
    try {
      await redis.command('SET', 'mm:diag:last_auth_fail', JSON.stringify({
        ts: new Date().toISOString(),
        path: String(req.url || '').split('?')[0],
        headerUsed,
        rawAuthLen: rawAuthStr.length,
        hasBearerPrefix: /^Bearer\s+/i.test(rawAuthStr.trim()),
        tokenLen: providedToken ? providedToken.length : 0,
        tokenPrefix: providedToken ? providedToken.slice(0, 7) + '…' : null,
        deviceHeader: deviceHeader || null,
        reason: authRes.reason || authRes.code || 'UNAUTHORIZED'
      }), 'EX', 3600);
    } catch (_e) {}

    const failRl = await enforceRateLimit(redis, `auth_fail:${ipHash}`, { limit: 20, windowSec: 300 });
    if (!failRl.ok) {
      res.setHeader('Retry-After', String(failRl.retryAfterSec));
      sendJson(req, res, 429, { error: { code: 'AUTH_LOCKOUT', message: 'Too many failed authentication attempts. Try again later.' } }, env);
      return null;
    }
    // Generic 401 message + OAuth Protected Resource discovery header
    res.setHeader('WWW-Authenticate', OAUTH_RESOURCE_META_HEADER);
    sendJson(req, res, 401, {
      error: { code: 'UNAUTHORIZED', message: 'Authentication required.' }
    }, env);
    return null;
  }

  const identity = authRes.identity;
  const idRl = await enforceRateLimit(redis, `id:${rateBucket}:${identity.id}`, { limit: identityLimit, windowSec: 60 });
  if (!idRl.ok) {
    res.setHeader('Retry-After', String(idRl.retryAfterSec));
    sendJson(req, res, 429, { error: { code: 'RATE_LIMITED', message: 'Identity rate limit exceeded.' } }, env);
    return null;
  }

  if (requireWorker && !identity.canExecuteWorker) {
    sendJson(req, res, 403, { error: { code: 'FORBIDDEN', message: 'Worker role required for this endpoint.' } }, env);
    return null;
  }
  if (requireApprover && !identity.canApprove) {
    sendJson(req, res, 403, { error: { code: 'APPROVAL_FORBIDDEN', message: 'This identity is not authorized to approve or reject commands.' } }, env);
    return null;
  }
  if (requireSessionController && !identity.canControlSession) {
    sendJson(req, res, 403, { error: { code: 'FORBIDDEN', message: 'Session control role required.' } }, env);
    return null;
  }
  if (requiredScopes.length > 0 && !hasRequiredScopes(identity.scopes, requiredScopes)) {
    res.setHeader('WWW-Authenticate', `Bearer error="insufficient_scope", scope="${requiredScopes.join(' ')}", resource_metadata="https://musemotion-relay.vercel.app/.well-known/oauth-protected-resource/mcp"`);
    sendJson(req, res, 403, { error: { code: 'INSUFFICIENT_SCOPE', message: 'Insufficient authorization scope.' } }, env);
    return null;
  }

  const effectiveDeviceId = identity.deviceId || deviceHeader || (env.MUSEMOTION_DEFAULT_DEVICE_ID || 'default');
  return {
    identity,
    deviceId: effectiveDeviceId,
    clientIpHash: ipHash,
    redis
  };
}

module.exports = {
  MAX_RELAY_BODY_BYTES,
  getClientIp,
  getAllowedOrigins,
  applySecurityHeaders,
  sendJson,
  handlePreflight,
  readSafeBody,
  enforceRateLimit,
  authenticateRequest
};
