'use strict';

const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const VALID_CHAT_STATUSES = new Set(['pending', 'processing', 'replied', 'failed']);

class ChatQueue extends EventEmitter {
  constructor({ maxMessages = 200, messageTtlMs = 2 * 60 * 60 * 1000 } = {}) {
    super();
    this.maxMessages = maxMessages;
    this.messageTtlMs = messageTtlMs;
    this.messages = new Map(); // id -> message
    this.order = []; // oldest -> newest ids
    this.idempotencyIndex = new Map(); // key -> id
    this.lastAgentPollAt = null;
  }

  _prune() {
    const cutoff = Date.now() - this.messageTtlMs;
    while (this.order.length > 0) {
      const oldestId = this.order[0];
      const msg = this.messages.get(oldestId);
      if (!msg || this.order.length > this.maxMessages || Date.parse(msg.timestamp) < cutoff) {
        this.order.shift();
        if (msg) {
          this.messages.delete(oldestId);
          if (msg.idempotencyKey && this.idempotencyIndex.get(msg.idempotencyKey) === oldestId) {
            this.idempotencyIndex.delete(msg.idempotencyKey);
          }
        }
      } else {
        break;
      }
    }
  }

  enqueue({
    id = null,
    text,
    compContext = null,
    selectedLayers = [],
    idempotencyKey = null,
    source = 'panel',
    mode = 'chat',
    voice = null,
    attachments = []
  } = {}) {
    this._prune();

    const cleanText = String(text || '').trim().slice(0, 4000);
    if (!cleanText) {
      return { ok: false, code: 'INVALID_ARGUMENT', message: 'Chat message text is required.' };
    }

    const idem = idempotencyKey ? String(idempotencyKey).trim().slice(0, 128) : null;
    if (idem && this.idempotencyIndex.has(idem)) {
      const existing = this.messages.get(this.idempotencyIndex.get(idem));
      if (existing) {
        return { ok: true, deduplicated: true, message: { ...existing } };
      }
    }

    const msgId = id && /^chat_[a-zA-Z0-9_-]{4,64}$/.test(String(id))
      ? String(id)
      : ('chat_' + crypto.randomBytes(6).toString('hex'));

    if (this.messages.has(msgId)) {
      return { ok: true, deduplicated: true, message: { ...this.messages.get(msgId) } };
    }

    const VALID_MODES = new Set(['chat', 'plugins', 'motion', 'type', 'audio', 'render', 'desktop']);
    const cleanMode = VALID_MODES.has(String(mode || '').toLowerCase()) ? String(mode).toLowerCase() : 'chat';
    const cleanVoice = voice && typeof voice === 'object'
      ? {
          isVoice: Boolean(voice.isVoice),
          durationSec: Number.isFinite(Number(voice.durationSec)) ? Math.max(0, Math.min(Number(voice.durationSec), 600)) : 0,
          engine: voice.engine ? String(voice.engine).slice(0, 32) : null
        }
      : null;

    const cleanAttachments = [];
    if (Array.isArray(attachments)) {
      for (const att of attachments.slice(0, 2)) {
        if (!att || typeof att !== 'object') continue;
        const mime = String(att.mimeType || 'image/png').toLowerCase();
        if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') continue;
        const b64 = String(att.base64 || '').replace(/^data:image\/[^;]+;base64,/i, '').trim();
        if (!b64 || b64.length > 2.8 * 1024 * 1024) continue;
        cleanAttachments.push({
          type: 'image',
          mimeType: mime,
          base64: b64,
          compName: att.compName ? String(att.compName).slice(0, 120) : null,
          time: Number.isFinite(Number(att.time)) ? Number(att.time) : null,
          width: Number.isFinite(Number(att.width)) ? Number(att.width) : null,
          height: Number.isFinite(Number(att.height)) ? Number(att.height) : null
        });
      }
    }

    const nowIso = new Date().toISOString();
    const record = {
      id: msgId,
      text: cleanText,
      timestamp: nowIso,
      updatedAt: nowIso,
      mode: cleanMode,
      voice: cleanVoice,
      attachments: cleanAttachments,
      compContext: compContext && typeof compContext === 'object' ? compContext : null,
      selectedLayers: Array.isArray(selectedLayers) ? selectedLayers.slice(0, 50) : [],
      idempotencyKey: idem,
      source: String(source || 'panel').slice(0, 40),
      status: 'pending',
      reply: '',
      toolSteps: [],
      beforeImage: null,
      afterImage: null,
      canUndo: false,
      replyBy: null,
      repliedAt: null,
      error: null
    };

    this.messages.set(msgId, record);
    this.order.push(msgId);
    if (idem) this.idempotencyIndex.set(idem, msgId);
    this._prune();

    this.emit('message_enqueued', { ...record });
    return { ok: true, deduplicated: false, message: { ...record } };
  }

  recordAgentPoll() {
    this.lastAgentPollAt = Date.now();
  }

  isAgentListening(freshMs = 15000) {
    return Boolean(this.lastAgentPollAt && (Date.now() - this.lastAgentPollAt) <= freshMs);
  }

  get(id) {
    const msg = this.messages.get(String(id || ''));
    return msg ? { ...msg } : null;
  }

  getPending({ limit = 20, markProcessing = false, fromAgent = true } = {}) {
    this._prune();
    if (fromAgent) this.recordAgentPoll();
    const max = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const out = [];
    for (const id of this.order) {
      if (out.length >= max) break;
      const msg = this.messages.get(id);
      if (msg && msg.status === 'pending') {
        if (markProcessing) {
          msg.status = 'processing';
          msg.updatedAt = new Date().toISOString();
        }
        out.push({ ...msg });
      }
    }
    return out;
  }

  listRecent({ limit = 30, status = null } = {}) {
    this._prune();
    const max = Math.min(Math.max(Number(limit) || 30, 1), 200);
    const out = [];
    for (let i = this.order.length - 1; i >= 0 && out.length < max; i--) {
      const msg = this.messages.get(this.order[i]);
      if (!msg) continue;
      if (status && msg.status !== status) continue;
      out.push({ ...msg });
    }
    return out;
  }

  reply({
    replyToId,
    text = '',
    status = 'replied',
    error = null,
    replyBy = 'mcp_agent',
    toolSteps = null,
    beforeImage = null,
    afterImage = null,
    canUndo = false
  } = {}) {
    const id = String(replyToId || '').trim();
    const msg = this.messages.get(id);
    if (!msg) {
      return { ok: false, code: 'NOT_FOUND', message: `Chat message "${id}" not found.` };
    }

    const nextStatus = VALID_CHAT_STATUSES.has(status) ? status : 'replied';
    msg.status = nextStatus;
    msg.updatedAt = new Date().toISOString();
    if (text !== undefined && text !== null && String(text).length > 0) {
      msg.reply = String(text).slice(0, 8000);
    }
    if (Array.isArray(toolSteps)) {
      msg.toolSteps = toolSteps.slice(0, 20).map((s) => ({
        label: String((s && (s.label || s.tool)) || '').slice(0, 140),
        status: (s && s.status === 'failed') ? 'failed' : ((s && s.status === 'running') ? 'running' : 'done')
      })).filter((s) => s.label);
    }
    const cleanImg = (raw) => {
      if (!raw || typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!/^data:image\/(png|jpeg|webp);base64,/i.test(trimmed)) return null;
      if (trimmed.length > 2.8 * 1024 * 1024) return null;
      return trimmed;
    };
    if (beforeImage !== null) msg.beforeImage = cleanImg(beforeImage);
    if (afterImage !== null) msg.afterImage = cleanImg(afterImage);
    if (canUndo) msg.canUndo = true;

    msg.replyBy = String(replyBy || 'mcp_agent').slice(0, 40);
    if (nextStatus === 'replied') {
      msg.repliedAt = msg.updatedAt;
      msg.error = null;
    } else if (nextStatus === 'failed') {
      msg.error = error ? String(error).slice(0, 400) : 'Assistant failed to answer.';
    }

    const snapshot = { ...msg };
    this.emit('message_updated', snapshot);
    if (nextStatus === 'replied') {
      this.emit('message_replied', snapshot);
    } else if (nextStatus === 'failed') {
      this.emit('message_failed', snapshot);
    }
    return { ok: true, message: snapshot };
  }

  stats() {
    let pending = 0;
    let processing = 0;
    let replied = 0;
    let failed = 0;
    for (const msg of this.messages.values()) {
      if (msg.status === 'pending') pending++;
      else if (msg.status === 'processing') processing++;
      else if (msg.status === 'replied') replied++;
      else if (msg.status === 'failed') failed++;
    }
    return {
      total: this.messages.size,
      pending,
      processing,
      replied,
      failed,
      lastAgentPollAt: this.lastAgentPollAt ? new Date(this.lastAgentPollAt).toISOString() : null
    };
  }
}

module.exports = { ChatQueue, VALID_CHAT_STATUSES };
