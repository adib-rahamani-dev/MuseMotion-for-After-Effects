'use strict';

const crypto = require('node:crypto');
const { sha256Hex } = require('../lib/security');
const { IDENTITY_ROLES, ALL_SCOPES } = require('../lib/scopes');

const OAUTH_CLIENT_PREFIX = 'mm:oauth:client:';
const OAUTH_REQ_PREFIX = 'mm:oauth:req:';
const OAUTH_CODE_PREFIX = 'mm:oauth:code:';
const OAUTH_AT_PREFIX = 'mm:oauth:at:';
const OAUTH_RT_PREFIX = 'mm:oauth:rt:';

const ACCESS_TOKEN_TTL_SEC = 900; // 15 minutes short-lived access token
const REFRESH_TOKEN_TTL_SEC = 30 * 86400; // 30 days rotating refresh token
const AUTH_CODE_TTL_SEC = 180; // 3 minutes single-use auth code
const AUTH_REQ_TTL_SEC = 600; // 10 minutes consent request

const DEFAULT_OAUTH_SCOPES = [
  'project:read',
  'composition:read',
  'layer:read',
  'text:edit',
  'layer:edit',
  'effect:edit',
  'audio:edit',
  'avatar:control'
];

function base64UrlSha256(verifier) {
  return crypto
    .createHash('sha256')
    .update(String(verifier), 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function isValidRedirectUri(uri) {
  try {
    const u = new URL(String(uri));
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]')) {
      return true;
    }
    return false;
  } catch (_e) {
    return false;
  }
}

function normalizeRequestedScopes(scopeStr) {
  if (!scopeStr || typeof scopeStr !== 'string') return [...DEFAULT_OAUTH_SCOPES];
  const req = scopeStr
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const valid = req.filter((s) => ALL_SCOPES.includes(s));
  return valid.length > 0 ? Array.from(new Set(valid)) : [];
}

async function registerClient(redis, body = {}) {
  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (redirectUris.length === 0 || !redirectUris.every(isValidRedirectUri)) {
    return { ok: false, error: 'invalid_redirect_uri', description: 'Valid HTTPS or loopback redirect_uris required.' };
  }

  const clientId = 'mm_cli_' + crypto.randomBytes(12).toString('hex');
  const authMethod = body.token_endpoint_auth_method === 'client_secret_post' ? 'client_secret_post' : 'none';
  let clientSecret = null;
  let clientSecretHash = null;
  if (authMethod === 'client_secret_post') {
    clientSecret = 'mm_sec_' + crypto.randomBytes(24).toString('hex');
    clientSecretHash = sha256Hex(clientSecret);
  }

  const client = {
    client_id: clientId,
    client_name: String(body.client_name || 'External MCP Client').slice(0, 100),
    redirect_uris: redirectUris,
    token_endpoint_auth_method: authMethod,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: Array.isArray(body.scope) ? body.scope.join(' ') : String(body.scope || DEFAULT_OAUTH_SCOPES.join(' ')),
    client_secret_hash: clientSecretHash,
    created_at: new Date().toISOString()
  };

  await redis.command('SET', `${OAUTH_CLIENT_PREFIX}${clientId}`, JSON.stringify(client));
  const resp = {
    client_id: client.client_id,
    client_name: client.client_name,
    redirect_uris: client.redirect_uris,
    token_endpoint_auth_method: client.token_endpoint_auth_method,
    grant_types: client.grant_types,
    response_types: client.response_types,
    scope: client.scope
  };
  if (clientSecret) resp.client_secret = clientSecret;
  return { ok: true, client: resp };
}

async function getClient(redis, clientId) {
  if (!clientId) return null;
  const raw = await redis.command('GET', `${OAUTH_CLIENT_PREFIX}${String(clientId)}`);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (_e) { return null; }
}

async function createAuthRequest(redis, params) {
  const reqId = 'oareq_' + crypto.randomBytes(12).toString('hex');
  const record = {
    id: reqId,
    client_id: params.client_id,
    client_name: params.client_name,
    redirect_uri: params.redirect_uri,
    code_challenge: params.code_challenge,
    code_challenge_method: 'S256',
    scope: params.scopes.join(' '),
    scopes: params.scopes,
    state: params.state || '',
    resource: params.resource || 'https://musemotion-relay.vercel.app/mcp',
    deviceId: params.deviceId || 'default',
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  await redis.command('SET', `${OAUTH_REQ_PREFIX}${reqId}`, JSON.stringify(record), 'EX', AUTH_REQ_TTL_SEC);
  return record;
}

async function getAuthRequest(redis, reqId) {
  if (!reqId) return null;
  const raw = await redis.command('GET', `${OAUTH_REQ_PREFIX}${String(reqId)}`);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (_e) { return null; }
}

async function approveAuthRequest(redis, { reqId, approved, actorId = 'owner' }) {
  const reqRec = await getAuthRequest(redis, reqId);
  if (!reqRec || reqRec.status !== 'pending') {
    return { ok: false, error: 'invalid_request', description: 'Authorization request expired or already handled.' };
  }
  await redis.command('DEL', `${OAUTH_REQ_PREFIX}${reqId}`);

  if (!approved) {
    const denyUrl = new URL(reqRec.redirect_uri);
    denyUrl.searchParams.set('error', 'access_denied');
    if (reqRec.state) denyUrl.searchParams.set('state', reqRec.state);
    return { ok: true, approved: false, redirectTo: denyUrl.toString() };
  }

  const rawCode = 'mm_code_' + crypto.randomBytes(24).toString('hex');
  const codeHash = sha256Hex(rawCode);
  const codeRec = {
    codeHash,
    client_id: reqRec.client_id,
    redirect_uri: reqRec.redirect_uri,
    code_challenge: reqRec.code_challenge,
    code_challenge_method: 'S256',
    scopes: reqRec.scopes,
    resource: reqRec.resource,
    deviceId: reqRec.deviceId,
    approvedBy: actorId,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + AUTH_CODE_TTL_SEC * 1000).toISOString()
  };
  await redis.command('SET', `${OAUTH_CODE_PREFIX}${codeHash}`, JSON.stringify(codeRec), 'EX', AUTH_CODE_TTL_SEC);

  const okUrl = new URL(reqRec.redirect_uri);
  okUrl.searchParams.set('code', rawCode);
  if (reqRec.state) okUrl.searchParams.set('state', reqRec.state);
  return { ok: true, approved: true, redirectTo: okUrl.toString() };
}

async function issueTokenPair(redis, { clientId, scopes, resource, deviceId, familyId = null }) {
  const now = Date.now();
  const fam = familyId || ('fam_' + crypto.randomBytes(8).toString('hex'));
  const accessToken = 'mm_oat_' + crypto.randomBytes(24).toString('hex');
  const refreshToken = 'mm_ort_' + crypto.randomBytes(24).toString('hex');
  const atHash = sha256Hex(accessToken);
  const rtHash = sha256Hex(refreshToken);

  const atRec = {
    id: 'oat_' + crypto.randomBytes(6).toString('hex'),
    tokenHash: atHash,
    client_id: clientId,
    scopes,
    resource,
    deviceId: deviceId || 'default',
    familyId: fam,
    iat: Math.floor(now / 1000),
    exp: Math.floor((now + ACCESS_TOKEN_TTL_SEC * 1000) / 1000),
    revokedAt: null
  };

  const rtRec = {
    id: 'ort_' + crypto.randomBytes(6).toString('hex'),
    tokenHash: rtHash,
    client_id: clientId,
    scopes,
    resource,
    deviceId: deviceId || 'default',
    familyId: fam,
    iat: Math.floor(now / 1000),
    exp: Math.floor((now + REFRESH_TOKEN_TTL_SEC * 1000) / 1000),
    usedAt: null,
    revokedAt: null
  };

  await redis.pipeline([
    ['SET', `${OAUTH_AT_PREFIX}${atHash}`, JSON.stringify(atRec), 'EX', ACCESS_TOKEN_TTL_SEC],
    ['SET', `${OAUTH_RT_PREFIX}${rtHash}`, JSON.stringify(rtRec), 'EX', REFRESH_TOKEN_TTL_SEC]
  ]);

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_TTL_SEC,
    refresh_token: refreshToken,
    scope: scopes.join(' ')
  };
}

async function exchangeAuthorizationCode(redis, { code, client_id, redirect_uri, code_verifier, resource }) {
  if (!code || !code_verifier) {
    return { ok: false, error: 'invalid_request', description: 'code and code_verifier are required.' };
  }
  const codeHash = sha256Hex(String(code).trim());
  const key = `${OAUTH_CODE_PREFIX}${codeHash}`;

  // Atomic single-use claim via Lua GET+DEL to prevent code replay
  const raw = await redis.evalScript(
    "local v = redis.call('GET', KEYS[1]); if v then redis.call('DEL', KEYS[1]); end; return v;",
    [key],
    []
  );
  if (!raw) {
    return { ok: false, error: 'invalid_grant', description: 'Authorization code is invalid, expired, or already used.' };
  }

  let rec;
  try { rec = JSON.parse(raw); } catch (_e) {
    return { ok: false, error: 'invalid_grant', description: 'Corrupt authorization code.' };
  }
  if (Date.parse(rec.expiresAt) <= Date.now()) {
    return { ok: false, error: 'invalid_grant', description: 'Authorization code expired.' };
  }
  if (client_id && rec.client_id !== client_id) {
    return { ok: false, error: 'invalid_grant', description: 'client_id mismatch.' };
  }
  if (redirect_uri && rec.redirect_uri !== redirect_uri) {
    return { ok: false, error: 'invalid_grant', description: 'redirect_uri mismatch.' };
  }
  if (resource && rec.resource && rec.resource !== resource) {
    return { ok: false, error: 'invalid_target', description: 'resource mismatch.' };
  }

  // PKCE S256 constant-time check
  const computed = base64UrlSha256(code_verifier);
  const expected = String(rec.code_challenge || '');
  if (computed.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(computed, 'utf8'), Buffer.from(expected, 'utf8'))) {
    return { ok: false, error: 'invalid_grant', description: 'PKCE code_verifier verification failed.' };
  }

  const tokens = await issueTokenPair(redis, {
    clientId: rec.client_id,
    scopes: rec.scopes,
    resource: rec.resource,
    deviceId: rec.deviceId
  });
  return { ok: true, tokens };
}

async function refreshOAuthToken(redis, { refresh_token, client_id }) {
  if (!refresh_token) {
    return { ok: false, error: 'invalid_request', description: 'refresh_token is required.' };
  }
  const rtHash = sha256Hex(String(refresh_token).trim());
  const key = `${OAUTH_RT_PREFIX}${rtHash}`;
  const [isRevoked, raw] = await redis.pipeline([
    ['SISMEMBER', 'mm:revoked', rtHash],
    ['GET', key]
  ]);
  if (Number(isRevoked) === 1 || !raw) {
    return { ok: false, error: 'invalid_grant', description: 'Refresh token is invalid or revoked.' };
  }
  let rec;
  try { rec = JSON.parse(raw); } catch (_e) {
    return { ok: false, error: 'invalid_grant', description: 'Corrupt refresh token.' };
  }
  if (rec.revokedAt || rec.usedAt) {
    // Replay detected: revoke refresh token immediately
    await redis.command('SADD', 'mm:revoked', rtHash);
    return { ok: false, error: 'invalid_grant', description: 'Refresh token already rotated or revoked.' };
  }
  if (rec.exp * 1000 <= Date.now()) {
    return { ok: false, error: 'invalid_grant', description: 'Refresh token expired.' };
  }
  if (client_id && rec.client_id !== client_id) {
    return { ok: false, error: 'invalid_grant', description: 'client_id mismatch.' };
  }

  rec.usedAt = new Date().toISOString();
  await redis.pipeline([
    ['SADD', 'mm:revoked', rtHash],
    ['SET', key, JSON.stringify(rec), 'EX', 3600]
  ]);

  const tokens = await issueTokenPair(redis, {
    clientId: rec.client_id,
    scopes: rec.scopes,
    resource: rec.resource,
    deviceId: rec.deviceId,
    familyId: rec.familyId
  });
  return { ok: true, tokens };
}

async function revokeOAuthToken(redis, rawToken) {
  if (!rawToken) return;
  const h = sha256Hex(String(rawToken).trim());
  await redis.pipeline([
    ['SADD', 'mm:revoked', h],
    ['DEL', `${OAUTH_AT_PREFIX}${h}`],
    ['DEL', `${OAUTH_RT_PREFIX}${h}`]
  ]);
}

async function introspectOAuthToken(redis, rawToken) {
  if (!rawToken) return { active: false };
  const h = sha256Hex(String(rawToken).trim());
  const [isRevoked, atRaw] = await redis.pipeline([
    ['SISMEMBER', 'mm:revoked', h],
    ['GET', `${OAUTH_AT_PREFIX}${h}`]
  ]);
  if (Number(isRevoked) === 1 || !atRaw) return { active: false };
  try {
    const rec = JSON.parse(atRaw);
    if (rec.revokedAt || rec.exp * 1000 <= Date.now()) return { active: false };
    return {
      active: true,
      scope: (rec.scopes || []).join(' '),
      client_id: rec.client_id,
      sub: rec.deviceId || 'default',
      aud: rec.resource,
      iat: rec.iat,
      exp: rec.exp,
      token_type: 'Bearer'
    };
  } catch (_e) {
    return { active: false };
  }
}

async function authenticateOAuthAccessToken(redis, rawToken) {
  if (!rawToken || !String(rawToken).trim().startsWith('mm_oat_')) {
    return { ok: false };
  }
  const h = sha256Hex(String(rawToken).trim());
  const [isRevoked, atRaw] = await redis.pipeline([
    ['SISMEMBER', 'mm:revoked', h],
    ['GET', `${OAUTH_AT_PREFIX}${h}`]
  ]);
  if (Number(isRevoked) === 1 || !atRaw) return { ok: false, reason: 'OAUTH_TOKEN_INVALID_OR_REVOKED' };
  let rec;
  try { rec = JSON.parse(atRaw); } catch (_e) { return { ok: false }; }
  if (rec.revokedAt || rec.exp * 1000 <= Date.now()) {
    return { ok: false, reason: 'OAUTH_TOKEN_EXPIRED' };
  }
  const roleDef = IDENTITY_ROLES.remote_agent;
  return {
    ok: true,
    identity: {
      id: rec.id,
      role: 'remote_agent',
      scopes: Array.isArray(rec.scopes) ? rec.scopes : [...roleDef.defaultScopes],
      deviceId: rec.deviceId || 'default',
      canApprove: false,
      canControlSession: false,
      canExecuteWorker: false,
      oauth: true,
      clientId: rec.client_id
    }
  };
}

module.exports = {
  DEFAULT_OAUTH_SCOPES,
  normalizeRequestedScopes,
  isValidRedirectUri,
  registerClient,
  getClient,
  createAuthRequest,
  getAuthRequest,
  approveAuthRequest,
  exchangeAuthorizationCode,
  refreshOAuthToken,
  revokeOAuthToken,
  introspectOAuthToken,
  authenticateOAuthAccessToken
};
