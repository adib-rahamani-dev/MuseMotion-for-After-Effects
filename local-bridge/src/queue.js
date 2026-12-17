'use strict';

const EventEmitter = require('node:events');
const {
  generateCommandId,
  hashPayload,
  sha256Hex,
  signApprovalProof,
  verifyApprovalProof
} = require('./security');

const DEFAULT_COMMAND_TTL_MS = 60000;
const DEFAULT_APPROVAL_TTL_MS = 180000;
const APPROVAL_PROOF_TTL_MS = 60000;
const NONCE_TTL_MS = 10 * 60 * 1000;

class CommandQueue extends EventEmitter {
  constructor(options = {}) {
    super();
    this.maxQueueSize = Number(options.maxQueueSize || 100);
    this.commandTimeoutMs = Number(options.commandTimeoutMs || 30000);
    this.renderTimeoutMs = Number(options.renderTimeoutMs || 600000);
    this.commandTtlMs = Number(options.commandTtlMs || DEFAULT_COMMAND_TTL_MS);
    this.approvalTtlMs = Number(options.approvalTtlMs || DEFAULT_APPROVAL_TTL_MS);
    this.maxRetries = Number(options.maxRetries !== undefined ? options.maxRetries : 1);
    this.approvalSecret = options.approvalSecret || generateCommandId();

    this.commands = new Map();
    this.idempotencyIndex = new Map();
    this.seenNonces = new Map(); // nonceKey -> expiresAtMs
    this.order = [];
    this.paused = false;
    this.emergencyStopped = false;
    this.timers = new Map();
    this.waiters = new Map();
  }

  _pruneNonces(nowMs = Date.now()) {
    if (this.seenNonces.size < 200) return;
    for (const [k, exp] of this.seenNonces.entries()) {
      if (exp <= nowMs) this.seenNonces.delete(k);
    }
  }

  enqueue({
    relayId,
    tool,
    arguments: args,
    toolDef,
    requiresApproval,
    irreversible,
    destructive,
    idempotencyKey,
    nonce,
    requesterId,
    requesterRole,
    deviceId,
    ttlMs,
    source
  }) {
    if (this.emergencyStopped) {
      return {
        ok: false,
        httpStatus: 423,
        code: 'EMERGENCY_STOP_ACTIVE',
        message: 'Emergency Stop is active. Clear Emergency Stop from the After Effects panel before sending commands.'
      };
    }

    const nowMs = Date.now();
    this._pruneNonces(nowMs);

    if (nonce) {
      const nonceKey = `${requesterId || 'local'}:${sha256Hex(String(nonce))}`;
      const prevExp = this.seenNonces.get(nonceKey);
      if (prevExp && prevExp > nowMs) {
        return {
          ok: false,
          httpStatus: 409,
          code: 'REPLAY_DETECTED',
          message: 'Command nonce was already used (replay blocked).'
        };
      }
      this.seenNonces.set(nonceKey, nowMs + NONCE_TTL_MS);
    }

    const payloadHash = hashPayload(tool, args);
    if (idempotencyKey) {
      const idemKey = `${requesterId || 'local'}:${String(idempotencyKey)}`;
      const existingId = this.idempotencyIndex.get(idemKey);
      if (existingId && this.commands.has(existingId)) {
        const existing = this.commands.get(existingId);
        if (existing.payloadHash !== payloadHash) {
          return {
            ok: false,
            httpStatus: 409,
            code: 'IDEMPOTENCY_CONFLICT',
            message: `idempotencyKey "${idempotencyKey}" was already used with a different command payload.`
          };
        }
        return { ok: true, deduplicated: true, command: this.publicView(existing) };
      }
    }

    const activePending = this.listByStatus('pending').length + this.listByStatus('running').length;
    if (activePending >= this.maxQueueSize) {
      return {
        ok: false,
        httpStatus: 429,
        code: 'QUEUE_FULL',
        message: `Command queue reached maximum capacity (${this.maxQueueSize}).`
      };
    }

    // Cryptographically unpredictable command ID; accept relayId ONLY for trusted internal relay bridge sync
    const cmdId = (
      source === 'vercel_relay' &&
      typeof relayId === 'string' &&
      /^cmd_[a-f0-9]{16,64}$/.test(relayId) &&
      !this.commands.has(relayId)
    ) ? relayId : generateCommandId();

    const maxTtl = requiresApproval ? this.approvalTtlMs : this.commandTtlMs;
    const effectiveTtlMs = Math.max(5000, Math.min(Number(ttlMs) || maxTtl, maxTtl));
    const expiresAtMs = nowMs + effectiveTtlMs;
    const nowIso = new Date(nowMs).toISOString();
    const executor = toolDef.executor || (toolDef.category === 'computer' ? 'computer' : (toolDef.category === 'avatar' ? 'avatar' : 'ae'));

    const record = {
      id: cmdId,
      tool,
      arguments: args || {},
      category: toolDef.category,
      executor,
      mutating: Boolean(toolDef.mutating),
      idempotent: Boolean(toolDef.idempotent),
      requiresApproval: Boolean(requiresApproval),
      irreversible: Boolean(irreversible || toolDef.irreversible),
      destructive: Boolean(destructive || toolDef.destructive),
      approvalState: requiresApproval ? 'pending' : 'not_required',
      approvalProof: null,
      approvalExpiresAtMs: null,
      approvalExpiresAt: null,
      approvedBy: null,
      status: 'pending',
      requesterId: requesterId || 'local',
      requesterRole: requesterRole || 'owner',
      deviceId: deviceId || 'default',
      idempotencyKey: idempotencyKey || null,
      payloadHash,
      source: source || 'api',
      retries: 0,
      evalStarted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      startedAt: null,
      completedAt: null,
      result: null,
      error: null
    };

    this.commands.set(cmdId, record);
    this.order.push(cmdId);
    if (idempotencyKey) {
      this.idempotencyIndex.set(`${requesterId || 'local'}:${String(idempotencyKey)}`, cmdId);
    }

    this.emit('enqueued', this.publicView(record));
    return { ok: true, deduplicated: false, command: this.publicView(record) };
  }

  expireStaleCommands(nowMs = Date.now()) {
    let expiredCount = 0;
    for (const id of this.order) {
      const rec = this.commands.get(id);
      if (!rec || rec.status !== 'pending') continue;
      const approvalExpired = rec.approvalState === 'approved' && rec.approvalExpiresAtMs && rec.approvalExpiresAtMs <= nowMs;
      const cmdExpired = rec.expiresAtMs && rec.expiresAtMs <= nowMs;
      if (approvalExpired || cmdExpired) {
        this._clearTimer(id);
        const nowIso = new Date(nowMs).toISOString();
        rec.status = 'expired';
        rec.updatedAt = nowIso;
        rec.completedAt = nowIso;
        rec.error = {
          code: approvalExpired ? 'APPROVAL_EXPIRED' : 'COMMAND_EXPIRED',
          message: approvalExpired
            ? 'Command approval expired before execution.'
            : 'Command expired before execution (stale command blocked).'
        };
        rec.result = {
          id,
          status: 'expired',
          summary: rec.error.message,
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          error: rec.error
        };
        expiredCount++;
        this.emit('updated', this.publicView(rec));
        this._resolveWaiters(id, this.publicView(rec));
      }
    }
    return expiredCount;
  }

  getNextDispatchable(executorFilter = null) {
    if (this.paused || this.emergencyStopped) return null;
    this.expireStaleCommands();

    // Sequential dispatch per executor lane so AE undo groups & desktop cursor actions stay deterministic
    const matchLane = (rec) => {
      if (!executorFilter) return true;
      if (executorFilter === 'panel') return rec.executor === 'ae' || rec.executor === 'avatar';
      return rec.executor === executorFilter;
    };

    const hasRunningInLane = this.listByStatus('running').some((rec) => matchLane(rec));
    if (hasRunningInLane) return null;

    const nowMs = Date.now();
    for (const id of this.order) {
      const rec = this.commands.get(id);
      if (!rec || rec.status !== 'pending') continue;
      if (!matchLane(rec)) continue;
      if (rec.approvalState === 'pending') continue;

      // Re-verify parameter-bound HMAC approval proof right before dispatch!
      if (rec.requiresApproval) {
        if (rec.approvalState !== 'approved') continue;
        const proofCheck = verifyApprovalProof({
          commandId: rec.id,
          payloadHash: rec.payloadHash,
          approverId: rec.approvedBy,
          expiresAt: rec.approvalExpiresAt,
          proof: rec.approvalProof,
          secret: this.approvalSecret,
          nowMs
        });
        if (!proofCheck.ok) {
          this.failCommand(rec.id, 'INVALID_APPROVAL_PROOF', `Approval verification failed: ${proofCheck.reason}`);
          continue;
        }
      }
      return rec;
    }
    return null;
  }

  markRunning(cmdId) {
    const rec = this.commands.get(cmdId);
    if (!rec || rec.status !== 'pending') return null;

    rec.status = 'running';
    rec.startedAt = new Date().toISOString();
    rec.updatedAt = rec.startedAt;

    const timeoutMs = rec.tool === 'start_render' ? this.renderTimeoutMs : this.commandTimeoutMs;
    this._clearTimer(cmdId);
    const timer = setTimeout(() => {
      this.failCommand(cmdId, 'COMMAND_TIMEOUT', `Command "${rec.tool}" timed out after ${timeoutMs}ms.`);
    }, timeoutMs);
    if (timer.unref) timer.unref();
    this.timers.set(cmdId, timer);

    this.emit('updated', this.publicView(rec));
    return rec;
  }

  markEvalStarted(cmdId) {
    const rec = this.commands.get(cmdId);
    if (rec) {
      rec.evalStarted = true;
    }
  }

  handleWorkerDisconnect(lane = 'panel') {
    for (const rec of this.commands.values()) {
      if (rec.status !== 'running') continue;
      const inLane = lane === 'panel'
        ? (rec.executor === 'ae' || rec.executor === 'avatar')
        : rec.executor === lane;
      if (!inLane) continue;

      this._clearTimer(rec.id);
      // NEVER blindly retry non-idempotent mutating or destructive commands!
      const canRetry = (
        !rec.evalStarted &&
        !rec.destructive &&
        (!rec.mutating || rec.idempotent) &&
        rec.retries < this.maxRetries &&
        (!rec.expiresAtMs || rec.expiresAtMs > Date.now())
      );
      if (canRetry) {
        rec.retries += 1;
        rec.status = 'pending';
        rec.evalStarted = false;
        rec.updatedAt = new Date().toISOString();
        this.emit('updated', this.publicView(rec));
      } else {
        this.failCommand(
          rec.id,
          lane === 'computer' ? 'COMPANION_DISCONNECTED' : 'PANEL_DISCONNECTED',
          lane === 'computer'
            ? 'Desktop Companion disconnected while command was running.'
            : 'After Effects panel disconnected while command was running.'
        );
      }
    }
  }

  // Backward-compatible alias
  handlePanelDisconnect() {
    return this.handleWorkerDisconnect('panel');
  }

  completeFromWorker(cmdId, resultPayload) {
    const rec = this.commands.get(cmdId);
    if (!rec || rec.status !== 'running') return null;

    this._clearTimer(cmdId);
    const now = new Date().toISOString();
    rec.updatedAt = now;
    rec.completedAt = now;

    if (resultPayload && resultPayload.status === 'failed') {
      rec.status = 'failed';
      rec.error = resultPayload.error || {
        code: 'EXECUTION_ERROR',
        message: resultPayload.summary || 'Execution failed.'
      };
      rec.result = resultPayload;
    } else if (resultPayload && resultPayload.status === 'cancelled') {
      rec.status = 'cancelled';
      rec.error = resultPayload.error || { code: 'COMMAND_CANCELLED', message: resultPayload.summary || 'Cancelled.' };
      rec.result = resultPayload;
    } else {
      rec.status = 'completed';
      rec.result = resultPayload;
      rec.error = null;
    }

    // Consume single-use approval proof so it can never be reused
    rec.approvalProof = null;

    this.emit('updated', this.publicView(rec));
    this._resolveWaiters(cmdId, this.publicView(rec));
    return this.publicView(rec);
  }

  completeFromPanel(cmdId, resultPayload) {
    return this.completeFromWorker(cmdId, resultPayload);
  }

  failCommand(cmdId, code, message, technicalDetails = '') {
    const rec = this.commands.get(cmdId);
    if (!rec || ['completed', 'cancelled', 'failed', 'expired'].includes(rec.status)) {
      return null;
    }
    this._clearTimer(cmdId);
    const now = new Date().toISOString();
    rec.status = 'failed';
    rec.updatedAt = now;
    rec.completedAt = now;
    rec.approvalProof = null;
    rec.error = { code, message, technicalDetails };
    rec.result = {
      id: cmdId,
      status: 'failed',
      summary: message,
      changed: 0,
      skipped: 0,
      warnings: [],
      details: [],
      error: rec.error
    };

    this.emit('updated', this.publicView(rec));
    this._resolveWaiters(cmdId, this.publicView(rec));
    return this.publicView(rec);
  }

  approve(cmdId, { expectedPayloadHash = null, approverId = 'local_panel' } = {}) {
    this.expireStaleCommands();
    const rec = this.commands.get(cmdId);
    if (!rec) return { ok: false, code: 'NOT_FOUND', message: 'Command not found.' };
    if (rec.status !== 'pending' || rec.approvalState !== 'pending') {
      return { ok: false, code: 'INVALID_STATE', message: 'Command is not awaiting approval.' };
    }
    if (expectedPayloadHash && rec.payloadHash !== expectedPayloadHash) {
      return { ok: false, code: 'PAYLOAD_HASH_MISMATCH', message: 'Approval payloadHash does not match exact command arguments.' };
    }

    const nowMs = Date.now();
    const expMs = nowMs + APPROVAL_PROOF_TTL_MS;
    const expIso = new Date(expMs).toISOString();
    const proof = signApprovalProof({
      commandId: rec.id,
      payloadHash: rec.payloadHash,
      approverId,
      expiresAt: expIso,
      secret: this.approvalSecret
    });

    rec.approvalState = 'approved';
    rec.approvedBy = approverId;
    rec.approvalProof = proof;
    rec.approvalExpiresAtMs = expMs;
    rec.approvalExpiresAt = expIso;
    rec.expiresAtMs = expMs;
    rec.expiresAt = expIso;
    rec.updatedAt = new Date(nowMs).toISOString();

    this.emit('updated', this.publicView(rec));
    return { ok: true, command: this.publicView(rec) };
  }

  reject(cmdId, reason = 'Rejected by user in After Effects panel.') {
    const rec = this.commands.get(cmdId);
    if (!rec) return { ok: false, code: 'NOT_FOUND', message: 'Command not found.' };
    if (rec.status !== 'pending') {
      return { ok: false, code: 'INVALID_STATE', message: 'Only pending commands can be rejected.' };
    }
    rec.approvalState = 'rejected';
    return { ok: true, command: this.cancel(cmdId, reason) };
  }

  cancel(cmdId, reason = 'Cancelled') {
    const rec = this.commands.get(cmdId);
    if (!rec || rec.status !== 'pending') return null;

    this._clearTimer(cmdId);
    const now = new Date().toISOString();
    rec.status = 'cancelled';
    rec.updatedAt = now;
    rec.completedAt = now;
    rec.approvalProof = null;
    rec.error = { code: 'COMMAND_CANCELLED', message: reason };
    rec.result = {
      id: cmdId,
      status: 'cancelled',
      summary: reason,
      changed: 0,
      skipped: 0,
      warnings: [],
      details: []
    };

    this.emit('updated', this.publicView(rec));
    this._resolveWaiters(cmdId, this.publicView(rec));
    return this.publicView(rec);
  }

  pause(reason = 'Paused by user.') {
    this.paused = true;
    this.emit('control', { paused: true, emergencyStopped: this.emergencyStopped, reason });
  }

  resume() {
    if (this.emergencyStopped) {
      return false;
    }
    this.paused = false;
    this.emit('control', { paused: false, emergencyStopped: this.emergencyStopped });
    return true;
  }

  emergencyStop(reason = 'Cancelled by Emergency Stop.') {
    this.emergencyStopped = true;
    this.paused = true;
    let cancelledCount = 0;
    for (const id of this.order) {
      const rec = this.commands.get(id);
      if (rec && rec.status === 'pending') {
        this.cancel(id, reason);
        cancelledCount += 1;
      }
    }
    this.emit('control', { paused: true, emergencyStopped: true, cancelledCount, reason });
    return cancelledCount;
  }

  clearEmergencyStop() {
    this.emergencyStopped = false;
    this.paused = false;
    this.emit('control', { paused: false, emergencyStopped: false });
  }

  waitForCompletion(cmdId, timeoutMs = 35000) {
    const rec = this.commands.get(cmdId);
    if (!rec) return Promise.resolve(null);
    if (['completed', 'failed', 'cancelled', 'expired'].includes(rec.status)) {
      return Promise.resolve(this.publicView(rec));
    }

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._removeWaiter(cmdId, done);
        resolve(this.get(cmdId));
      }, timeoutMs);
      if (timer.unref) timer.unref();

      const done = (finalView) => {
        clearTimeout(timer);
        resolve(finalView);
      };

      if (!this.waiters.has(cmdId)) {
        this.waiters.set(cmdId, new Set());
      }
      this.waiters.get(cmdId).add(done);
    });
  }

  _resolveWaiters(cmdId, view) {
    const set = this.waiters.get(cmdId);
    if (!set) return;
    for (const fn of set) fn(view);
    this.waiters.delete(cmdId);
  }

  _removeWaiter(cmdId, fn) {
    const set = this.waiters.get(cmdId);
    if (set) {
      set.delete(fn);
      if (set.size === 0) this.waiters.delete(cmdId);
    }
  }

  _clearTimer(cmdId) {
    const timer = this.timers.get(cmdId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(cmdId);
    }
  }

  get(cmdId) {
    this.expireStaleCommands();
    const rec = this.commands.get(cmdId);
    return rec ? this.publicView(rec) : null;
  }

  listByStatus(status) {
    const out = [];
    for (const id of this.order) {
      const rec = this.commands.get(id);
      if (rec && rec.status === status) out.push(this.publicView(rec));
    }
    return out;
  }

  listRecent(limit = 50) {
    this.expireStaleCommands();
    const slice = this.order.slice(-limit).reverse();
    return slice.map((id) => this.publicView(this.commands.get(id)));
  }

  stats() {
    this.expireStaleCommands();
    const counts = { pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0, expired: 0, awaitingApproval: 0 };
    for (const rec of this.commands.values()) {
      counts[rec.status] = (counts[rec.status] || 0) + 1;
      if (rec.status === 'pending' && rec.approvalState === 'pending') {
        counts.awaitingApproval += 1;
      }
    }
    return counts;
  }

  publicView(rec) {
    if (!rec) return null;
    return {
      id: rec.id,
      tool: rec.tool,
      arguments: rec.arguments,
      category: rec.category,
      executor: rec.executor,
      mutating: rec.mutating,
      requiresApproval: rec.requiresApproval,
      irreversible: rec.irreversible,
      destructive: rec.destructive,
      approvalState: rec.approvalState,
      approvalExpiresAt: rec.approvalExpiresAt,
      approvedBy: rec.approvedBy,
      payloadHash: rec.payloadHash,
      status: rec.status,
      requesterId: rec.requesterId,
      idempotencyKey: rec.idempotencyKey,
      retries: rec.retries,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      expiresAt: rec.expiresAt,
      startedAt: rec.startedAt,
      completedAt: rec.completedAt,
      result: rec.result,
      error: rec.error
    };
  }

  close() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}

module.exports = { CommandQueue };
