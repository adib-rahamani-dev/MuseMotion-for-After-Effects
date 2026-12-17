'use strict';

const crypto = require('node:crypto');
const { authenticateRequest, sendJson, handlePreflight, readSafeBody } = require('./_auth');

const CHAT_TTL_SEC = 3600;

module.exports = async (req, res) => {
  if (req.method === 'OPTIONS') return handlePreflight(req, res);

  const method = String(req.method || 'GET').toUpperCase();
  const ctx = await authenticateRequest(req, res, {
    rateBucket: 'chat',
    ipLimit: 120,
    identityLimit: 90
  });
  if (!ctx) return;

  const listKey = `mm:chat:${ctx.deviceId}:list`;

  try {
    if (method === 'GET') {
      const u = new URL(req.url, 'https://relay.invalid');
      const id = u.searchParams.get('id');
      if (id) {
        const raw = await ctx.redis.get(`mm:chat:${ctx.deviceId}:msg:${id}`);
        if (!raw) return sendJson(req, res, 404, { error: { code: 'NOT_FOUND', message: 'Chat message not found.' } });
        return sendJson(req, res, 200, { ok: true, message: JSON.parse(raw) });
      }
      const ids = await ctx.redis.lrange(listKey, 0, 19);
      const messages = [];
      for (const mid of ids || []) {
        const raw = await ctx.redis.get(`mm:chat:${ctx.deviceId}:msg:${mid}`);
        if (raw) messages.push(JSON.parse(raw));
      }
      return sendJson(req, res, 200, { ok: true, messages });
    }

    if (method === 'POST') {
      const parsed = await readSafeBody(req);
      if (!parsed.ok) return sendJson(req, res, 400, { error: { code: 'INVALID_BODY', message: parsed.error } });
      const body = parsed.value || {};

      // Agent replying or cancelling an existing chat request
      if (body.replyToId) {
        const key = `mm:chat:${ctx.deviceId}:msg:${body.replyToId}`;
        const raw = await ctx.redis.get(key);
        if (!raw) return sendJson(req, res, 404, { error: { code: 'NOT_FOUND', message: 'Target chat message not found.' } });
        const msg = JSON.parse(raw);
        if (body.cancel) {
          msg.status = 'cancelled';
        } else {
          msg.reply = String(body.reply || msg.reply || '');
          msg.status = body.status === 'streaming' ? 'streaming' : 'completed';
          msg.updatedAt = new Date().toISOString();
        }
        await ctx.redis.set(key, JSON.stringify(msg), { ex: CHAT_TTL_SEC });
        return sendJson(req, res, 200, { ok: true, message: msg });
      }

      // Panel user sending a free-form creative prompt
      const text = String(body.text || '').trim();
      if (!text) return sendJson(req, res, 400, { error: { code: 'INVALID_ARGUMENT', message: 'text is required.' } });
      const id = 'chat_' + crypto.randomBytes(6).toString('hex');
      const msg = {
        id,
        deviceId: ctx.deviceId,
        text: text.slice(0, 4000),
        context: body.context || {},
        history: Array.isArray(body.history) ? body.history.slice(-10) : [],
        status: 'pending',
        reply: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await ctx.redis.set(`mm:chat:${ctx.deviceId}:msg:${id}`, JSON.stringify(msg), { ex: CHAT_TTL_SEC });
      await ctx.redis.lpush(listKey, id);
      await ctx.redis.ltrim(listKey, 0, 49);
      return sendJson(req, res, 202, { ok: true, message: msg });
    }

    return sendJson(req, res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST.' } });
  } catch (err) {
    return sendJson(req, res, 500, { error: { code: 'INTERNAL_ERROR', message: err.message } });
  }
};
