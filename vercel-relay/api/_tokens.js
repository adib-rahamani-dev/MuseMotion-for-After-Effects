'use strict';

const crypto = require('node:crypto');
const { sha256Hex } = require('../lib/security');
const { IDENTITY_ROLES } = require('../lib/scopes');

const TOKEN_HASH_PREFIX = 'mm:token_hash:';
const TOKEN_LIST_PREFIX = 'mm:tokens:';

function makeTokenId() {
  return 'tok_' + crypto.randomBytes(6).toString('hex');
}

function generateRawAgentToken() {
  return 'mm_agt_' + crypto.randomBytes(24).toString('hex');
}

async function generateAgentToken(redis, {
  deviceId = 'default',
  label = 'External AI Agent',
  role = 'remote_agent',
  scopes = null,
  expiresInDays = 90,
  actorId = 'owner'
} = {}) {
  const allowedRole = role === 'remote_agent_readonly' ? 'remote_agent_readonly' : 'remote_agent';
  const roleDef = IDENTITY_ROLES[allowedRole];
  const effectiveScopes = Array.isArray(scopes) && scopes.length > 0
    ? scopes.filter((s) => roleDef.defaultScopes.includes(s))
    : [...roleDef.defaultScopes];

  const rawToken = generateRawAgentToken();
  const tokenHash = sha256Hex(rawToken);
  const id = makeTokenId();
  const now = new Date();
  const expiresAt = (expiresInDays !== null && expiresInDays !== undefined && Number(expiresInDays) > 0)
    ? new Date(now.getTime() + Number(expiresInDays) * 86400 * 1000).toISOString()
    : null;

  const record = {
    id,
    tokenHash,
    prefix: rawToken.slice(0, 12) + '…',
    label: String(label || 'External AI Agent').slice(0, 80),
    role: allowedRole,
    scopes: effectiveScopes,
    deviceId: String(deviceId || 'default'),
    createdAt: now.toISOString(),
    createdBy: String(actorId || 'owner'),
    expiresAt,
    nonExpiringWarning: expiresAt === null,
    lastUsedAt: null,
    revokedAt: null
  };

  await redis.pipeline([
    ['SET', `${TOKEN_HASH_PREFIX}${tokenHash}`, JSON.stringify(record)],
    ['LPUSH', `${TOKEN_LIST_PREFIX}${record.deviceId}`, tokenHash],
    ['LTRIM', `${TOKEN_LIST_PREFIX}${record.deviceId}`, 0, 49],
    ['SET', `mm:diag:token_lifecycle:${record.deviceId}`, JSON.stringify({
      action: 'created',
      reason: 'panel_or_admin_generate',
      tokenId: id,
      ts: now.toISOString()
    })]
  ]);

  // Verify-after-write: ensure Redis actually persisted the token before returning it
  const persisted = await redis.command('GET', `${TOKEN_HASH_PREFIX}${tokenHash}`);
  if (!persisted) {
    throw Object.assign(new Error('Token persistence verification failed in Redis.'), { statusCode: 503, code: 'TOKEN_PERSIST_FAILED' });
  }

  const { tokenHash: _omit, ...safeMeta } = record;
  return {
    token: rawToken,
    verifiedActive: true,
    oneTimeDisplayWarning: 'این توکن فقط همین یک بار نمایش داده می‌شود. آن را فقط در صفحهٔ امن اعتبارنامهٔ ایجنت خارجی وارد کنید و هرگز در چت ارسال نکنید.',
    metadata: safeMeta
  };
}

async function listAgentTokens(redis, deviceId = 'default') {
  const hashes = await redis.command('LRANGE', `${TOKEN_LIST_PREFIX}${deviceId}`, 0, 49);
  if (!Array.isArray(hashes) || hashes.length === 0) return [];
  const pipe = hashes.map((h) => ['GET', `${TOKEN_HASH_PREFIX}${h}`]);
  const raws = await redis.pipeline(pipe);
  const out = [];
  for (const r of raws || []) {
    if (!r) continue;
    try {
      const rec = JSON.parse(r);
      const { tokenHash: _omit, ...safeMeta } = rec;
      const expired = rec.expiresAt ? Date.parse(rec.expiresAt) <= Date.now() : false;
      safeMeta.active = !rec.revokedAt && !expired;
      out.push(safeMeta);
    } catch (_e) {}
  }
  return out;
}

async function revokeAgentToken(redis, { deviceId = 'default', tokenId = null } = {}) {
  const hashes = await redis.command('LRANGE', `${TOKEN_LIST_PREFIX}${deviceId}`, 0, 49);
  for (const h of hashes || []) {
    const raw = await redis.command('GET', `${TOKEN_HASH_PREFIX}${h}`);
    if (!raw) continue;
    const rec = JSON.parse(raw);
    if (rec.id === tokenId && rec.deviceId === deviceId) {
      rec.revokedAt = new Date().toISOString();
      await redis.pipeline([
        ['SADD', 'mm:revoked', h],
        ['SET', `${TOKEN_HASH_PREFIX}${h}`, JSON.stringify(rec)]
      ]);
      return { ok: true, revokedId: rec.id };
    }
  }
  return { ok: false, code: 'NOT_FOUND', message: 'Token not found.' };
}

async function rotateAgentToken(redis, { deviceId = 'default', tokenId = null, actorId = 'owner' } = {}) {
  const hashes = await redis.command('LRANGE', `${TOKEN_LIST_PREFIX}${deviceId}`, 0, 49);
  let prevRec = null;
  for (const h of hashes || []) {
    const raw = await redis.command('GET', `${TOKEN_HASH_PREFIX}${h}`);
    if (!raw) continue;
    const rec = JSON.parse(raw);
    if ((!tokenId && !rec.revokedAt) || rec.id === tokenId) {
      prevRec = rec;
      rec.revokedAt = new Date().toISOString();
      await redis.pipeline([
        ['SADD', 'mm:revoked', h],
        ['SET', `${TOKEN_HASH_PREFIX}${h}`, JSON.stringify(rec)]
      ]);
      if (tokenId) break;
    }
  }

  const created = await generateAgentToken(redis, {
    deviceId,
    label: prevRec ? prevRec.label : 'External AI Agent',
    role: prevRec ? prevRec.role : 'remote_agent',
    scopes: prevRec ? prevRec.scopes : null,
    expiresInDays: prevRec && prevRec.expiresAt === null ? null : 90,
    actorId
  });
  return {
    ...created,
    rotatedFromId: prevRec ? prevRec.id : null
  };
}

async function authenticateDynamicToken(redis, rawToken, deviceHeader = null) {
  if (!rawToken || typeof rawToken !== 'string') return { ok: false };
  const clean = rawToken.trim();
  if (!clean) return { ok: false };
  const tokenHash = sha256Hex(clean);
  const [isRevoked, raw] = await redis.pipeline([
    ['SISMEMBER', 'mm:revoked', tokenHash],
    ['GET', `${TOKEN_HASH_PREFIX}${tokenHash}`]
  ]);
  if (Number(isRevoked) === 1 || !raw) return { ok: false };
  let rec;
  try {
    rec = JSON.parse(raw);
  } catch (_e) {
    return { ok: false };
  }
  if (!rec.tokenHash || rec.tokenHash.length !== tokenHash.length) return { ok: false };
  const eq = crypto.timingSafeEqual(Buffer.from(rec.tokenHash, 'utf8'), Buffer.from(tokenHash, 'utf8'));
  if (!eq) return { ok: false };
  if (rec.revokedAt) return { ok: false, reason: 'TOKEN_REVOKED' };
  if (rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now()) return { ok: false, reason: 'TOKEN_EXPIRED' };
  if (deviceHeader && rec.deviceId && rec.deviceId !== 'default' && rec.deviceId !== deviceHeader) {
    return { ok: false, reason: 'DEVICE_MISMATCH' };
  }

  rec.lastUsedAt = new Date().toISOString();
  try {
    await redis.command('SET', `${TOKEN_HASH_PREFIX}${tokenHash}`, JSON.stringify(rec));
  } catch (_e) {}

  const roleDef = IDENTITY_ROLES[rec.role] || IDENTITY_ROLES.remote_agent;
  return {
    ok: true,
    identity: {
      id: rec.id,
      role: rec.role,
      scopes: rec.scopes || [...roleDef.defaultScopes],
      deviceId: rec.deviceId,
      canApprove: Boolean(roleDef.canApprove),
      canControlSession: Boolean(roleDef.canControlSession),
      canExecuteWorker: Boolean(roleDef.canExecuteWorker),
      dynamic: true
    }
  };
}

module.exports = {
  generateAgentToken,
  listAgentTokens,
  revokeAgentToken,
  rotateAgentToken,
  authenticateDynamicToken
};
