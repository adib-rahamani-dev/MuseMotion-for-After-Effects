'use strict';

const crypto = require('node:crypto');
const EventEmitter = require('node:events');
const { hashPayload } = require('./security');

class CommandQueue extends EventEmitter {
  constructor(options = {}) {
    super();
    this.maxQueueSize = Number(options.maxQueueSize || 100);
    this.commandTimeoutMs = Number(options.commandTimeoutMs || 30000);
    this.renderTimeoutMs = Number(options.renderTimeoutMs || 600000);
    this.maxRetries = Number(options.maxRetries !== undefined ? options.maxRetries : 1);

    this.commands = new Map();
    this.idempotencyIndex = new Map();
    this.order = [];
    this.paused = false;
    this.emergencyStopped = false;
    this.timers = new Map();
    this.waiters = new Map();
  }

  enqueue({ id, tool, arguments: args, toolDef, requiresApproval, idempotencyKey, source }) {
    if (this.emergencyStopped) {
      return {
        ok: false,
        httpStatus: 423,
        code: 'EMERGENCY_STOP_ACTIVE',
        message: 'Emergency Stop is active. Clear Emergency Stop from the After Effects panel before sending commands.'
      };
    }

    const payloadHash = hashPayload(tool, args);
    if (idempotencyKey) {
      const existingId = this.idempotencyIndex.get(idempotencyKey);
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

    const cmdId = (typeof id === 'string' && id.trim() && !this.commands.has(id.trim()))
      ? id.trim()
      : 'cmd_' + crypto.randomBytes(8).toString('hex');

    const now = new Date().toISOString();
    const record = {
      id: cmdId,
      tool,
      arguments: args || {},
      category: toolDef.category,
      mutating: Boolean(toolDef.mutating),
      requiresApproval: Boolean(requiresApproval),
      approvalState: requiresApproval ? 'pending' : 'not_required',
      status: 'pending',
      idempotencyKey: idempotencyKey || null,
      payloadHash,
      source: source || 'api',
      retries: 0,
      evalStarted: false,
      createdAt: now,
      updatedAt: now,
      startedAt: null,
      completedAt: null,
      result: null,
      error: null
    };

    this.commands.set(cmdId, record);
    this.order.push(cmdId);
    if (idempotencyKey) {
      this.idempotencyIndex.set(idempotencyKey, cmdId);
    }

    this.emit('enqueued', this.publicView(record));
    return { ok: true, deduplicated: false, command: this.publicView(record) };
  }

  getNextDispatchable() {
    if (this.paused || this.emergencyStopped) return null;
    // Dispatch sequentially so AE ExtendScript state & undo groups stay deterministic
    const hasRunning = this.listByStatus('running').length > 0;
    if (hasRunning) return null;

    for (const id of this.order) {
      const rec = this.commands.get(id);
      if (!rec) continue;
      if (rec.status !== 'pending') continue;
      if (rec.approvalState === 'pending') continue;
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

  handlePanelDisconnect() {
    // Controlled retry ONLY if evalScript had not started yet and retries < maxRetries (or read-only)
    for (const rec of this.commands.values()) {
      if (rec.status !== 'running') continue;
      this._clearTimer(rec.id);
      if ((!rec.evalStarted || !rec.mutating) && rec.retries < this.maxRetries) {
        rec.retries += 1;
        rec.status = 'pending';
        rec.evalStarted = false;
        rec.updatedAt = new Date().toISOString();
        this.emit('updated', this.publicView(rec));
      } else {
        this.failCommand(
          rec.id,
          'PANEL_DISCONNECTED',
          'After Effects panel disconnected while command was running.'
        );
      }
    }
  }

  completeFromPanel(cmdId, resultPayload) {
    const rec = this.commands.get(cmdId);
    if (!rec || (rec.status !== 'running' && rec.status !== 'pending')) return null;

    this._clearTimer(cmdId);
    const now = new Date().toISOString();
    rec.updatedAt = now;
    rec.completedAt = now;

    if (resultPayload && resultPayload.status === 'failed') {
      rec.status = 'failed';
      rec.error = resultPayload.error || {
        code: 'EXECUTION_ERROR',
        message: resultPayload.summary || 'ExtendScript execution failed.'
      };
      rec.result = resultPayload;
    } else {
      rec.status = 'completed';
      rec.result = resultPayload;
      rec.error = null;
    }

    this.emit('updated', this.publicView(rec));
    this._resolveWaiters(cmdId, this.publicView(rec));
    return this.publicView(rec);
  }

  failCommand(cmdId, code, message, technicalDetails = '') {
    const rec = this.commands.get(cmdId);
    if (!rec || rec.status === 'completed' || rec.status === 'cancelled' || rec.status === 'failed') {
      return null;
    }
    this._clearTimer(cmdId);
    const now = new Date().toISOString();
    rec.status = 'failed';
    rec.updatedAt = now;
    rec.completedAt = now;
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

  approve(cmdId) {
    const rec = this.commands.get(cmdId);
    if (!rec) return { ok: false, code: 'NOT_FOUND', message: 'Command not found.' };
    if (rec.status !== 'pending' || rec.approvalState !== 'pending') {
      return { ok: false, code: 'INVALID_STATE', message: 'Command is not awaiting approval.' };
    }
    rec.approvalState = 'approved';
    rec.updatedAt = new Date().toISOString();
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
    if (!rec) return null;
    if (rec.status !== 'pending') return null;

    this._clearTimer(cmdId);
    const now = new Date().toISOString();
    rec.status = 'cancelled';
    rec.updatedAt = now;
    rec.completedAt = now;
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

  pause() {
    this.paused = true;
    this.emit('control', { paused: true, emergencyStopped: this.emergencyStopped });
  }

  resume() {
    if (this.emergencyStopped) {
      return false;
    }
    this.paused = false;
    this.emit('control', { paused: false, emergencyStopped: this.emergencyStopped });
    return true;
  }

  emergencyStop() {
    this.emergencyStopped = true;
    this.paused = true;
    let cancelledCount = 0;
    for (const id of this.order) {
      const rec = this.commands.get(id);
      if (rec && rec.status === 'pending') {
        this.cancel(id, 'Cancelled by Emergency Stop.');
        cancelledCount += 1;
      }
    }
    this.emit('control', { paused: true, emergencyStopped: true, cancelledCount });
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
    if (['completed', 'failed', 'cancelled'].includes(rec.status)) {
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
    for (const fn of set) {
      fn(view);
    }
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
    const slice = this.order.slice(-limit).reverse();
    return slice.map((id) => this.publicView(this.commands.get(id)));
  }

  stats() {
    const counts = { pending: 0, running: 0, completed: 0, failed: 0, cancelled: 0, awaitingApproval: 0 };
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
      mutating: rec.mutating,
      requiresApproval: rec.requiresApproval,
      approvalState: rec.approvalState,
      status: rec.status,
      idempotencyKey: rec.idempotencyKey,
      retries: rec.retries,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      startedAt: rec.startedAt,
      completedAt: rec.completedAt,
      result: rec.result,
      error: rec.error
    };
  }

  close() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}

module.exports = { CommandQueue };
