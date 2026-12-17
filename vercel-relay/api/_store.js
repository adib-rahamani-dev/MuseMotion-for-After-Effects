'use strict';

const {
  generateCommandId,
  hashPayload,
  sha256Hex,
  signApprovalProof,
  redactValue
} = require('../lib/security');
const { normalizeAccessMode } = require('../lib/scopes');

const HEARTBEAT_TTL_MS = 35000;
const COMMAND_RECORD_TTL_SEC = 86400; // 24h retention for completed records
const DEFAULT_COMMAND_EXEC_TTL_MS = 60000; // 60s before unclaimed command expires
const DEFAULT_APPROVAL_TTL_MS = 180000; // 3m for human approval before expiring
const APPROVAL_PROOF_TTL_MS = 60000; // Approved proof expires quickly (60s)
const NONCE_TTL_SEC = 600;
const IDEM_TTL_SEC = 3600;
const MAX_QUEUE_DEPTH = 60;
const AUDIT_MAX_ENTRIES = 500;
const AUDIT_TTL_SEC = 7 * 86400;

function keyCmd(id) { return `mm:cmd:${id}`; }
function keyQueue(deviceId, executor) { return `mm:q:${deviceId}:${executor}`; }
function keyRecent(deviceId) { return `mm:recent:${deviceId}`; }
function keyStatus(deviceId) { return `mm:dev:${deviceId}:status`; }
function keyControl(deviceId) { return `mm:dev:${deviceId}:control`; }
function keyIdem(identityId, idemHash) { return `mm:idem:${identityId}:${idemHash}`; }
function keyNonce(identityId, nonceHash) { return `mm:nonce:${identityId}:${nonceHash}`; }

function getApprovalSecret(env = process.env) {
  return (
    env.MUSEMOTION_APPROVAL_SECRET ||
    env.MUSEMOTION_ADMIN_TOKEN ||
    env.MUSEMOTION_OWNER_TOKEN ||
    env.MUSEMOTION_TOKEN ||
    ''
  );
}

/**
 * Atomic claim Lua script:
 * Pops queued command IDs for a device+executor, skips/expires stale commands,
 * refuses claim if emergencyStopped/paused, ensures only ONE worker ever claims a command.
 */
const CLAIM_LUA = `
local queueKey = KEYS[1]
local controlKey = KEYS[2]
local workerDevice = ARGV[1]
local workerRole = ARGV[2]
local nowMs = tonumber(ARGV[3])
local nowIso = ARGV[4]
local maxClaim = tonumber(ARGV[5])
local recordTtl = tonumber(ARGV[6])

local ctrlRaw = redis.call('GET', controlKey)
if ctrlRaw then
  local ctrl = cjson.decode(ctrlRaw)
  if ctrl.emergencyStopped == true or ctrl.paused == true then
    return {}
  end
end

local claimed = {}
local scanned = 0
local maxScan = 50

while #claimed < maxClaim and scanned < maxScan do
  local cmdId = redis.call('LPOP', queueKey)
  if not cmdId then
    break
  end
  scanned = scanned + 1
  local ck = 'mm:cmd:' .. cmdId
  local raw = redis.call('GET', ck)
  if raw then
    local cmd = cjson.decode(raw)
    if cmd.status == 'pending' then
      local expMs = tonumber(cmd.expiresAtMs or 0)
      if expMs > 0 and expMs <= nowMs then
        cmd.status = 'expired'
        cmd.updatedAt = nowIso
        cmd.error = { code = 'COMMAND_EXPIRED', message = 'Command expired before execution.' }
        redis.call('SET', ck, cjson.encode(cmd), 'EX', recordTtl)
      elseif cmd.approvalState == 'pending' then
        -- Still waiting for human approval; do not dispatch (approval re-queues it)
      elseif cmd.approvalState == 'approved' and cmd.approvalExpiresAtMs and tonumber(cmd.approvalExpiresAtMs) <= nowMs then
        cmd.status = 'expired'
        cmd.updatedAt = nowIso
        cmd.error = { code = 'APPROVAL_EXPIRED', message = 'Approval expired before execution.' }
        redis.call('SET', ck, cjson.encode(cmd), 'EX', recordTtl)
      else
        cmd.status = 'running'
        cmd.claimedByDevice = workerDevice
        cmd.claimedByRole = workerRole
        cmd.claimedAt = nowIso
        cmd.updatedAt = nowIso
        redis.call('SET', ck, cjson.encode(cmd), 'EX', recordTtl)
        table.insert(claimed, cjson.encode(cmd))
      end
    end
  end
end

return claimed
`;

/**
 * Atomic terminal completion Lua script:
 * Only allows transition from 'running' -> 'completed'|'failed'|'cancelled'
 * by the exact worker device that claimed the command. Prevents late overwrites or replays.
 */
const COMPLETE_LUA = `
local cmdKey = KEYS[1]
local workerDevice = ARGV[1]
local nextStatus = ARGV[2]
local resultJson = ARGV[3]
local errorJson = ARGV[4]
local nowIso = ARGV[5]
local recordTtl = tonumber(ARGV[6])

local raw = redis.call('GET', cmdKey)
if not raw then
  return 'NOT_FOUND'
end
local cmd = cjson.decode(raw)
if cmd.status ~= 'running' then
  return 'ALREADY_TERMINAL:' .. tostring(cmd.status)
end
if cmd.claimedByDevice and cmd.claimedByDevice ~= workerDevice then
  return 'WRONG_WORKER'
end

cmd.status = nextStatus
if resultJson ~= '' then
  cmd.result = cjson.decode(resultJson)
else
  cmd.result = cjson.null
end
if errorJson ~= '' then
  cmd.error = cjson.decode(errorJson)
else
  cmd.error = cjson.null
end
cmd.completedAt = nowIso
cmd.updatedAt = nowIso
redis.call('SET', cmdKey, cjson.encode(cmd), 'EX', recordTtl)
return cjson.encode(cmd)
`;

/**
 * Atomic approval Lua script:
 * Binds approval to exact payloadHash, ensures command is still pending approval & unexpired,
 * marks approved with single-use HMAC proof and short expiry, and pushes to worker queue.
 */
const APPROVE_LUA = `
local cmdKey = KEYS[1]
local queueKey = KEYS[2]
local expectedHash = ARGV[1]
local approverId = ARGV[2]
local proof = ARGV[3]
local approvalExpMs = tonumber(ARGV[4])
local approvalExpIso = ARGV[5]
local nowMs = tonumber(ARGV[6])
local nowIso = ARGV[7]
local recordTtl = tonumber(ARGV[8])

local raw = redis.call('GET', cmdKey)
if not raw then
  return 'NOT_FOUND'
end
local cmd = cjson.decode(raw)
if cmd.status ~= 'pending' or cmd.approvalState ~= 'pending' then
  return 'INVALID_STATE'
end
if cmd.expiresAtMs and tonumber(cmd.expiresAtMs) <= nowMs then
  cmd.status = 'expired'
  cmd.updatedAt = nowIso
  cmd.error = { code = 'COMMAND_EXPIRED', message = 'Command expired before approval.' }
  redis.call('SET', cmdKey, cjson.encode(cmd), 'EX', recordTtl)
  return 'EXPIRED'
end
if expectedHash ~= '' and cmd.payloadHash ~= expectedHash then
  return 'PAYLOAD_HASH_MISMATCH'
end

cmd.approvalState = 'approved'
cmd.approvedBy = approverId
cmd.approvedAt = nowIso
cmd.approvalProof = proof
cmd.approvalExpiresAtMs = approvalExpMs
cmd.approvalExpiresAt = approvalExpIso
cmd.expiresAtMs = approvalExpMs
cmd.expiresAt = approvalExpIso
cmd.updatedAt = nowIso

redis.call('SET', cmdKey, cjson.encode(cmd), 'EX', recordTtl)
redis.call('RPUSH', queueKey, cmd.id)
redis.call('EXPIRE', queueKey, recordTtl)
return cjson.encode(cmd)
`;

/**
 * Atomic cancel / reject Lua script:
 * Transitions pending command to cancelled/rejected so it can never be claimed or approved.
 */
const CANCEL_LUA = `
local cmdKey = KEYS[1]
local actorId = ARGV[1]
local nextApprovalState = ARGV[2]
local reason = ARGV[3]
local nowIso = ARGV[4]
local recordTtl = tonumber(ARGV[5])

local raw = redis.call('GET', cmdKey)
if not raw then
  return 'NOT_FOUND'
end
local cmd = cjson.decode(raw)
if cmd.status ~= 'pending' then
  return 'INVALID_STATE'
end
cmd.status = 'cancelled'
if nextApprovalState ~= '' then
  cmd.approvalState = nextApprovalState
end
cmd.cancelledBy = actorId
cmd.completedAt = nowIso
cmd.updatedAt = nowIso
cmd.error = { code = 'COMMAND_CANCELLED', message = reason }
redis.call('SET', cmdKey, cjson.encode(cmd), 'EX', recordTtl)
return cjson.encode(cmd)
`;

async function appendAudit(redis, event, meta = {}) {
  try {
    const entry = {
      ts: new Date().toISOString(),
      event: String(event),
      meta: redactValue(meta)
    };
    await redis.pipeline([
      ['LPUSH', 'mm:audit', JSON.stringify(entry)],
      ['LTRIM', 'mm:audit', '0', String(AUDIT_MAX_ENTRIES - 1)],
      ['EXPIRE', 'mm:audit', String(AUDIT_TTL_SEC)]
    ]);
  } catch (_err) {
    // Audit write error should not mask primary response but is safe
  }
}

async function listAuditLogs(redis, limit = 100) {
  const cap = Math.max(1, Math.min(Number(limit) || 100, 200));
  const rows = await redis.command('LRANGE', 'mm:audit', '0', String(cap - 1));
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => {
    try { return JSON.parse(r); } catch { return { raw: '[UNPARSEABLE]' }; }
  });
}

function defaultControlState() {
  return {
    accessMode: 'api_edit',
    paused: false,
    emergencyStopped: false,
    fullAccessExpiresAt: null,
    allowedApps: ['After Effects'],
    updatedAt: null
  };
}

async function getControlState(redis, deviceId) {
  const raw = await redis.command('GET', keyControl(deviceId));
  const base = defaultControlState();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw);
    const merged = { ...base, ...parsed };
    // Auto-expire Full Access session if past expiration!
    if (merged.accessMode === 'full_access' && merged.fullAccessExpiresAt) {
      const exp = Date.parse(merged.fullAccessExpiresAt);
      if (Number.isFinite(exp) && exp <= Date.now()) {
        merged.accessMode = 'api_edit';
        merged.fullAccessExpiresAt = null;
        merged.updatedAt = new Date().toISOString();
        await redis.command('SET', keyControl(deviceId), JSON.stringify(merged), 'EX', AUDIT_TTL_SEC);
      }
    }
    return merged;
  } catch (_err) {
    return base;
  }
}

async function updateControlState(redis, deviceId, patch) {
  const current = await getControlState(redis, deviceId);
  const next = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString()
  };
  await redis.command('SET', keyControl(deviceId), JSON.stringify(next), 'EX', AUDIT_TTL_SEC);
  return next;
}

function defaultDeviceStatus() {
  return {
    connected: false,
    aeConnected: false,
    companionConnected: false,
    lastHeartbeatAt: null,
    lastAeHeartbeatAt: null,
    lastCompanionHeartbeatAt: null,
    accessMode: 'api_edit',
    aeVersion: null,
    platform: null,
    source: null,
    capabilities: { ae: false, avatar: false, computer: false },
    lastOfflineReason: null,
    lastOfflineAt: null
  };
}

function isFreshTimestamp(iso, ttlMs = HEARTBEAT_TTL_MS) {
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && (Date.now() - t) <= ttlMs;
}

function ageSecondsFromIso(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((Date.now() - t) / 1000));
}

function computeTruthfulStatus(rawStatus, controlState) {
  const st = { ...defaultDeviceStatus(), ...(rawStatus || {}) };
  const aeFresh = Boolean(st.aeConnected && isFreshTimestamp(st.lastAeHeartbeatAt || st.lastHeartbeatAt));
  const panelFresh = Boolean((st.panelConnected || st.aeConnected) && isFreshTimestamp(st.lastPanelHeartbeatAt || st.lastAeHeartbeatAt || st.lastHeartbeatAt));
  const bridgeFresh = Boolean((st.bridgeConnected || st.aeConnected) && isFreshTimestamp(st.lastBridgeHeartbeatAt || st.lastHeartbeatAt));
  const compFresh = Boolean(st.companionConnected && isFreshTimestamp(st.lastCompanionHeartbeatAt));
  const anyOnline = aeFresh || compFresh || bridgeFresh;

  return {
    relayOnline: true,
    connected: aeFresh || compFresh,
    bridgeConnected: bridgeFresh,
    panelConnected: panelFresh,
    aeConnected: aeFresh,
    companionConnected: compFresh,
    lastHeartbeatAt: st.lastHeartbeatAt,
    lastBridgeHeartbeatAt: st.lastBridgeHeartbeatAt || st.lastHeartbeatAt || null,
    lastPanelHeartbeatAt: st.lastPanelHeartbeatAt || st.lastAeHeartbeatAt || null,
    lastAeHeartbeatAt: st.lastAeHeartbeatAt,
    lastCompanionHeartbeatAt: st.lastCompanionHeartbeatAt,
    bridgeHeartbeatAgeSec: ageSecondsFromIso(st.lastBridgeHeartbeatAt || st.lastHeartbeatAt),
    panelHeartbeatAgeSec: ageSecondsFromIso(st.lastPanelHeartbeatAt || st.lastAeHeartbeatAt),
    aeHeartbeatAgeSec: ageSecondsFromIso(st.lastAeHeartbeatAt),
    companionHeartbeatAgeSec: ageSecondsFromIso(st.lastCompanionHeartbeatAt),
    accessMode: controlState.accessMode,
    paused: Boolean(controlState.paused),
    emergencyStopped: Boolean(controlState.emergencyStopped),
    fullAccessExpiresAt: controlState.fullAccessExpiresAt || null,
    aeVersion: st.aeVersion,
    platform: st.platform,
    activeProject: st.activeProject || null,
    activeComposition: st.activeComposition || null,
    source: st.source,
    serverTime: new Date().toISOString(),
    capabilities: {
      ae: aeFresh,
      avatar: panelFresh,
      computer: compFresh
    }
  };
}

async function getDeviceStatus(redis, deviceId) {
  const [statusRaw, ctrl, aeQ, compQ, oldestAeId, oldestCompId] = await redis.pipeline([
    ['GET', keyStatus(deviceId)],
    ['GET', keyControl(deviceId)],
    ['LLEN', keyQueue(deviceId, 'ae')],
    ['LLEN', keyQueue(deviceId, 'computer')],
    ['LINDEX', keyQueue(deviceId, 'ae'), -1],
    ['LINDEX', keyQueue(deviceId, 'computer'), -1]
  ]);
  const parsedStatus = statusRaw ? (() => { try { return JSON.parse(statusRaw); } catch { return {}; } })() : {};
  let controlState = defaultControlState();
  if (ctrl) {
    try { controlState = { ...controlState, ...JSON.parse(ctrl) }; } catch {}
  }

  let oldestPendingAgeSec = null;
  const candidateIds = [oldestAeId, oldestCompId].filter(Boolean);
  if (candidateIds.length > 0) {
    const cmdRaws = await redis.pipeline(candidateIds.map((id) => ['GET', keyCmd(id)]));
    for (const r of cmdRaws || []) {
      if (!r) continue;
      try {
        const c = JSON.parse(r);
        if (c && c.createdAt) {
          const age = ageSecondsFromIso(c.createdAt);
          if (age !== null && (oldestPendingAgeSec === null || age > oldestPendingAgeSec)) {
            oldestPendingAgeSec = age;
          }
        }
      } catch (_e) {}
    }
  }

  const truthful = computeTruthfulStatus(parsedStatus, controlState);
  return {
    status: truthful,
    control: controlState,
    queueCount: Number(aeQ || 0) + Number(compQ || 0),
    oldestPendingAgeSec
  };
}

async function recordHeartbeat(redis, deviceId, {
  workerType = 'ae', // 'ae' | 'companion'
  accessMode = null,
  aeVersion = null,
  platform = null,
  source = 'local_bridge',
  aeLive = true,
  panelConnected = null,
  bridgeConnected = null,
  companionConnected = null,
  activeProject = null,
  activeComposition = null
} = {}) {
  const nowIso = new Date().toISOString();
  const raw = await redis.command('GET', keyStatus(deviceId));
  const current = raw ? (() => { try { return JSON.parse(raw); } catch { return defaultDeviceStatus(); } })() : defaultDeviceStatus();

  const updated = {
    ...current,
    connected: true,
    lastHeartbeatAt: nowIso,
    source: String(source || current.source || 'local_bridge').slice(0, 40)
  };
  if (source === 'local_bridge' || bridgeConnected === true) {
    updated.bridgeConnected = true;
    updated.lastBridgeHeartbeatAt = nowIso;
  }
  if (workerType === 'companion' || companionConnected === true) {
    updated.companionConnected = true;
    updated.lastCompanionHeartbeatAt = nowIso;
    if (platform) updated.platform = String(platform).slice(0, 60);
  }
  if (workerType !== 'companion') {
    const isPanelOrAeLive = Boolean(aeLive);
    updated.aeConnected = isPanelOrAeLive;
    updated.panelConnected = panelConnected !== null ? Boolean(panelConnected) : isPanelOrAeLive;
    if (isPanelOrAeLive) {
      updated.lastAeHeartbeatAt = nowIso;
      updated.lastPanelHeartbeatAt = nowIso;
    }
    if (aeVersion) updated.aeVersion = String(aeVersion).slice(0, 40);
    if (platform) updated.platform = String(platform).slice(0, 60);
    if (activeProject !== undefined) updated.activeProject = activeProject ? String(activeProject).slice(0, 120) : null;
    if (activeComposition !== undefined) updated.activeComposition = activeComposition ? String(activeComposition).slice(0, 120) : null;
  }
  const normMode = normalizeAccessMode(accessMode);
  if (normMode) updated.accessMode = normMode;

  await redis.command('SET', keyStatus(deviceId), JSON.stringify(updated), 'EX', COMMAND_RECORD_TTL_SEC);
  return updated;
}

async function recordOffline(redis, deviceId, { workerType = 'ae', reason = 'disconnected' } = {}) {
  const nowIso = new Date().toISOString();
  const raw = await redis.command('GET', keyStatus(deviceId));
  const current = raw ? (() => { try { return JSON.parse(raw); } catch { return defaultDeviceStatus(); } })() : defaultDeviceStatus();

  if (workerType === 'companion') {
    current.companionConnected = false;
  } else {
    current.aeConnected = false;
  }
  current.connected = Boolean(current.aeConnected || current.companionConnected);
  current.lastOfflineReason = String(reason || 'disconnected').slice(0, 80);
  current.lastOfflineAt = nowIso;

  await redis.command('SET', keyStatus(deviceId), JSON.stringify(current), 'EX', COMMAND_RECORD_TTL_SEC);
  return current;
}

async function enqueueCommand(redis, {
  deviceId,
  requester,
  toolDef,
  arguments: args,
  requiresApproval,
  irreversible,
  destructive,
  idempotencyKey,
  nonce,
  ttlMs,
  source
}) {
  const control = await getControlState(redis, deviceId);
  if (control.emergencyStopped) {
    return {
      ok: false,
      statusCode: 423,
      code: 'EMERGENCY_STOP_ACTIVE',
      message: 'Emergency Stop is active. Clear Emergency Stop before queueing new commands.'
    };
  }

  // Enforce nonce replay protection when provided (and recommended on all mutating calls)
  if (nonce) {
    const nonceKey = keyNonce(requester.id, sha256Hex(String(nonce)));
    const setRes = await redis.command('SET', nonceKey, '1', 'EX', String(NONCE_TTL_SEC), 'NX');
    if (setRes !== 'OK') {
      return {
        ok: false,
        statusCode: 409,
        code: 'REPLAY_DETECTED',
        message: 'Command nonce has already been used (replay blocked).'
      };
    }
  }

  const payloadHash = hashPayload(toolDef.name, args);

  // Enforce idempotency key with payload-hash match
  if (idempotencyKey) {
    const idemHash = sha256Hex(String(idempotencyKey));
    const idemRaw = await redis.command('GET', keyIdem(requester.id, idemHash));
    if (idemRaw) {
      const idemRec = JSON.parse(idemRaw);
      if (idemRec.payloadHash !== payloadHash) {
        return {
          ok: false,
          statusCode: 409,
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'Idempotency-Key was already used with a different command payload.'
        };
      }
      const existingRaw = await redis.command('GET', keyCmd(idemRec.commandId));
      if (existingRaw) {
        return { ok: true, deduplicated: true, command: JSON.parse(existingRaw) };
      }
    }
  }

  // Enforce queue depth cap
  const executor = toolDef.executor === 'computer' ? 'computer' : 'ae';
  const qKey = keyQueue(deviceId, executor);
  const depth = Number(await redis.command('LLEN', qKey) || 0);
  if (depth >= MAX_QUEUE_DEPTH) {
    return {
      ok: false,
      statusCode: 429,
      code: 'QUEUE_FULL',
      message: `Queue reached maximum depth (${MAX_QUEUE_DEPTH}).`
    };
  }

  // Server ALWAYS generates cryptographically unpredictable 128-bit command ID (ignores caller id)
  const id = generateCommandId();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const maxAllowedTtl = requiresApproval ? DEFAULT_APPROVAL_TTL_MS : DEFAULT_COMMAND_EXEC_TTL_MS;
  const effectiveTtlMs = Math.max(5000, Math.min(Number(ttlMs) || maxAllowedTtl, maxAllowedTtl));
  const expiresAtMs = nowMs + effectiveTtlMs;

  const cmd = {
    id,
    tool: toolDef.name,
    category: toolDef.category,
    executor,
    arguments: args,
    payloadHash,
    requiredScopes: toolDef.requiredScopes || [],
    mutating: Boolean(toolDef.mutating),
    requiresApproval: Boolean(requiresApproval),
    irreversible: Boolean(irreversible),
    destructive: Boolean(destructive),
    approvalState: requiresApproval ? 'pending' : 'not_required',
    approvalProof: null,
    approvalExpiresAt: null,
    approvalExpiresAtMs: null,
    approvedBy: null,
    status: 'pending',
    deviceId,
    requesterId: requester.id,
    requesterRole: requester.role,
    idempotencyKey: idempotencyKey ? String(idempotencyKey).slice(0, 128) : null,
    nonce: nonce ? sha256Hex(String(nonce)).slice(0, 16) : null,
    source: String(source || 'cloud_api').slice(0, 40),
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt: new Date(expiresAtMs).toISOString(),
    expiresAtMs,
    claimedByDevice: null,
    claimedAt: null,
    completedAt: null,
    result: null,
    error: null
  };

  const cmds = [
    ['SET', keyCmd(id), JSON.stringify(cmd), 'EX', String(COMMAND_RECORD_TTL_SEC)],
    ['LPUSH', keyRecent(deviceId), id],
    ['LTRIM', keyRecent(deviceId), '0', '99'],
    ['EXPIRE', keyRecent(deviceId), String(COMMAND_RECORD_TTL_SEC)]
  ];
  // Only push directly to worker claim queue if no approval is needed
  if (!requiresApproval) {
    cmds.push(['RPUSH', qKey, id]);
    cmds.push(['EXPIRE', qKey, String(COMMAND_RECORD_TTL_SEC)]);
  }
  if (idempotencyKey) {
    const idemHash = sha256Hex(String(idempotencyKey));
    cmds.push(['SET', keyIdem(requester.id, idemHash), JSON.stringify({ commandId: id, payloadHash }), 'EX', String(IDEM_TTL_SEC)]);
  }

  await redis.pipeline(cmds);
  await appendAudit(redis, 'command_enqueued', {
    id,
    tool: cmd.tool,
    executor,
    deviceId,
    requesterId: requester.id,
    requesterRole: requester.role,
    requiresApproval: cmd.requiresApproval
  });

  return { ok: true, deduplicated: false, command: cmd };
}

async function getCommandById(redis, id) {
  if (!id || typeof id !== 'string' || !/^cmd_[a-f0-9]{16,64}$/.test(id)) {
    return null;
  }
  const raw = await redis.command('GET', keyCmd(id));
  if (!raw) return null;
  try {
    const cmd = JSON.parse(raw);
    // Lazily reflect expiration on read
    if (cmd.status === 'pending' && cmd.expiresAtMs && cmd.expiresAtMs <= Date.now()) {
      cmd.status = 'expired';
      cmd.error = { code: 'COMMAND_EXPIRED', message: 'Command expired.' };
      cmd.updatedAt = new Date().toISOString();
      await redis.command('SET', keyCmd(id), JSON.stringify(cmd), 'EX', COMMAND_RECORD_TTL_SEC);
    }
    return cmd;
  } catch (_e) {
    return null;
  }
}

async function listRecentCommands(redis, deviceId, { limit = 25, requester = null } = {}) {
  const cap = Math.max(1, Math.min(Number(limit) || 25, 50));
  const ids = await redis.command('LRANGE', keyRecent(deviceId), '0', String(cap - 1));
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const pipe = ids.map((id) => ['GET', keyCmd(id)]);
  const raws = await redis.pipeline(pipe);
  const out = [];
  for (const r of raws) {
    if (!r) continue;
    try {
      const cmd = JSON.parse(r);
      if (canReadCommand(requester, cmd, deviceId)) {
        out.push(sanitizeCommandView(cmd));
      }
    } catch {}
  }
  return out;
}

function canReadCommand(identity, cmd, deviceId) {
  if (!identity || !cmd) return false;
  if (identity.role === 'admin' || identity.role === 'owner') return true;
  if (cmd.requesterId === identity.id) return true;
  if (identity.canExecuteWorker && cmd.deviceId === deviceId) return true;
  if (identity.role === 'panel' && cmd.deviceId === deviceId) return true;
  return false;
}

function sanitizeCommandView(cmd) {
  if (!cmd) return null;
  const copy = { ...cmd };
  // Never expose HMAC approval proof to general list/read viewers
  delete copy.approvalProof;
  return copy;
}

async function claimPendingCommands(redis, { deviceId, executor = 'ae', workerRole = 'ae_bridge', maxClaim = 5 }) {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const rawList = await redis.evalScript(
    CLAIM_LUA,
    [keyQueue(deviceId, executor), keyControl(deviceId)],
    [deviceId, workerRole, nowMs, nowIso, Math.min(maxClaim, 10), COMMAND_RECORD_TTL_SEC]
  );
  if (!Array.isArray(rawList)) return [];
  return rawList.map((s) => JSON.parse(s));
}

async function completeCommand(redis, { id, deviceId, status, result, error }) {
  const allowedStatuses = new Set(['completed', 'failed', 'cancelled']);
  const nextStatus = allowedStatuses.has(status) ? status : 'failed';
  const res = await redis.evalScript(
    COMPLETE_LUA,
    [keyCmd(id)],
    [
      deviceId,
      nextStatus,
      result ? JSON.stringify(result) : '',
      error ? JSON.stringify(error) : '',
      new Date().toISOString(),
      COMMAND_RECORD_TTL_SEC
    ]
  );
  if (res === 'NOT_FOUND') return { ok: false, statusCode: 404, code: 'NOT_FOUND', message: 'Command not found.' };
  if (res === 'WRONG_WORKER') return { ok: false, statusCode: 403, code: 'WRONG_WORKER', message: 'Command was claimed by a different device.' };
  if (typeof res === 'string' && res.startsWith('ALREADY_TERMINAL')) {
    return { ok: false, statusCode: 409, code: 'ALREADY_TERMINAL', message: 'Command has already reached a terminal state.' };
  }
  const cmd = JSON.parse(res);
  await appendAudit(redis, 'command_completed', { id, tool: cmd.tool, status: cmd.status, deviceId });
  return { ok: true, command: cmd };
}

async function approveCommand(redis, { id, expectedPayloadHash = '', approver, env = process.env }) {
  const cmd = await getCommandById(redis, id);
  if (!cmd) return { ok: false, statusCode: 404, code: 'NOT_FOUND', message: 'Command not found.' };

  const nowMs = Date.now();
  const approvalExpMs = nowMs + APPROVAL_PROOF_TTL_MS;
  const approvalExpIso = new Date(approvalExpMs).toISOString();
  const secret = getApprovalSecret(env);
  if (!secret) {
    return { ok: false, statusCode: 503, code: 'APPROVAL_SECRET_MISSING', message: 'Approval signing secret not configured.' };
  }
  const proof = signApprovalProof({
    commandId: cmd.id,
    payloadHash: cmd.payloadHash,
    approverId: approver.id,
    expiresAt: approvalExpIso,
    secret
  });

  const qKey = keyQueue(cmd.deviceId, cmd.executor || 'ae');
  const res = await redis.evalScript(
    APPROVE_LUA,
    [keyCmd(id), qKey],
    [
      expectedPayloadHash || '',
      approver.id,
      proof,
      approvalExpMs,
      approvalExpIso,
      nowMs,
      new Date(nowMs).toISOString(),
      COMMAND_RECORD_TTL_SEC
    ]
  );
  if (res === 'NOT_FOUND') return { ok: false, statusCode: 404, code: 'NOT_FOUND', message: 'Command not found.' };
  if (res === 'INVALID_STATE') return { ok: false, statusCode: 409, code: 'INVALID_STATE', message: 'Command is not awaiting approval.' };
  if (res === 'EXPIRED') return { ok: false, statusCode: 410, code: 'COMMAND_EXPIRED', message: 'Command expired before approval.' };
  if (res === 'PAYLOAD_HASH_MISMATCH') {
    return { ok: false, statusCode: 409, code: 'PAYLOAD_HASH_MISMATCH', message: 'Approval hash does not match exact command parameters.' };
  }
  const updated = JSON.parse(res);
  await appendAudit(redis, 'command_approved', { id, tool: updated.tool, approverId: approver.id, payloadHash: updated.payloadHash.slice(0, 16) });
  return { ok: true, command: sanitizeCommandView(updated) };
}

async function cancelOrRejectCommand(redis, { id, actor, reject = false, reason = 'Cancelled' }) {
  const res = await redis.evalScript(
    CANCEL_LUA,
    [keyCmd(id)],
    [
      actor.id,
      reject ? 'rejected' : '',
      String(reason || 'Cancelled').slice(0, 200),
      new Date().toISOString(),
      COMMAND_RECORD_TTL_SEC
    ]
  );
  if (res === 'NOT_FOUND') return { ok: false, statusCode: 404, code: 'NOT_FOUND', message: 'Command not found.' };
  if (res === 'INVALID_STATE') return { ok: false, statusCode: 409, code: 'INVALID_STATE', message: 'Only pending commands can be cancelled or rejected.' };
  const updated = JSON.parse(res);
  await appendAudit(redis, reject ? 'command_rejected' : 'command_cancelled', { id, actorId: actor.id });
  return { ok: true, command: sanitizeCommandView(updated) };
}

async function triggerEmergencyStop(redis, deviceId, actor) {
  await updateControlState(redis, deviceId, {
    emergencyStopped: true,
    paused: true,
    accessMode: 'observe_only',
    fullAccessExpiresAt: null
  });

  // Cancel all pending commands in recent list for this device
  const ids = await redis.command('LRANGE', keyRecent(deviceId), '0', '99');
  let cancelledCount = 0;
  if (Array.isArray(ids)) {
    for (const id of ids) {
      const r = await cancelOrRejectCommand(redis, {
        id,
        actor,
        reject: false,
        reason: 'Cancelled by Emergency Stop.'
      });
      if (r.ok) cancelledCount++;
    }
  }
  await redis.pipeline([
    ['DEL', keyQueue(deviceId, 'ae')],
    ['DEL', keyQueue(deviceId, 'computer')]
  ]);
  await appendAudit(redis, 'emergency_stop_activated', { deviceId, actorId: actor.id, cancelledCount });
  return { cancelledCount };
}

module.exports = {
  HEARTBEAT_TTL_MS,
  getApprovalSecret,
  appendAudit,
  listAuditLogs,
  getControlState,
  updateControlState,
  getDeviceStatus,
  recordHeartbeat,
  recordOffline,
  enqueueCommand,
  getCommandById,
  listRecentCommands,
  canReadCommand,
  sanitizeCommandView,
  claimPendingCommands,
  completeCommand,
  approveCommand,
  cancelOrRejectCommand,
  triggerEmergencyStop
};
