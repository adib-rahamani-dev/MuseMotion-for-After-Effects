'use strict';

const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');
const { validateSafeOutboundUrl } = require('./security');

/**
 * Optional Direct LLM Fallback for local panel chat.
 * Configured in ~/.musemotion/config.json under "llmFallback" or env vars:
 *   MUSEMOTION_LLM_API_URL, MUSEMOTION_LLM_API_KEY, MUSEMOTION_LLM_MODEL
 * Never exposes API keys in UI, status responses, or logs.
 */

function resolveLlmFallbackConfig(bridgeConfig = {}, env = process.env) {
  const fileCfg = (bridgeConfig && bridgeConfig.llmFallback && typeof bridgeConfig.llmFallback === 'object')
    ? bridgeConfig.llmFallback
    : {};

  const baseUrl = String(fileCfg.baseUrl || env.MUSEMOTION_LLM_API_URL || '').trim().replace(/\/+$/, '');
  const model = String(fileCfg.model || env.MUSEMOTION_LLM_MODEL || '').trim();
  const apiKey = String(fileCfg.apiKey || env.MUSEMOTION_LLM_API_KEY || '').trim();
  const enabled = fileCfg.enabled !== undefined
    ? Boolean(fileCfg.enabled)
    : Boolean(baseUrl && model);
  const delayMs = Number.isFinite(Number(fileCfg.delayMs))
    ? Math.max(0, Math.min(Number(fileCfg.delayMs), 60000))
    : 8000;
  const timeoutMs = Number.isFinite(Number(fileCfg.timeoutMs))
    ? Math.max(2000, Math.min(Number(fileCfg.timeoutMs), 90000))
    : 30000;

  return {
    enabled: Boolean(enabled && baseUrl && model),
    configured: Boolean(baseUrl && model),
    baseUrl,
    model,
    apiKey, // Never returned in public status!
    delayMs,
    timeoutMs
  };
}

function requestOpenAiCompatibleChat(cfg, userMessage) {
  return new Promise((resolve, reject) => {
    const endpoint = cfg.baseUrl.endsWith('/chat/completions')
      ? cfg.baseUrl
      : `${cfg.baseUrl}/chat/completions`;
    const check = validateSafeOutboundUrl(endpoint, { allowLoopbackHttp: true });
    if (!check.ok) {
      return reject(new Error(`Unsafe LLM fallback URL blocked: ${check.reason}`));
    }

    const target = new URL(check.url);
    const mod = target.protocol === 'https:' ? https : http;

    const contextSummary = userMessage.compContext
      ? JSON.stringify(userMessage.compContext).slice(0, 800)
      : 'No active project context';
    const selectedSummary = Array.isArray(userMessage.selectedLayers) && userMessage.selectedLayers.length > 0
      ? JSON.stringify(userMessage.selectedLayers).slice(0, 500)
      : 'No selected layers';

    const payload = JSON.stringify({
      model: cfg.model,
      temperature: 0.4,
      messages: [
        {
          role: 'system',
          content: [
            'You are Muse, a warm, concise Persian AI assistant inside Adobe After Effects (MuseMotion).',
            'Respond in natural Persian (RTL-safe). Keep technical identifiers in backticks.',
            'Active project context: ' + contextSummary,
            'Selected layers: ' + selectedSummary
          ].join('\n')
        },
        { role: 'user', content: String(userMessage.text || '') }
      ]
    });

    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload)
    };
    if (cfg.apiKey) {
      headers['Authorization'] = `Bearer ${cfg.apiKey}`;
    }

    const req = mod.request(target, { method: 'POST', headers, timeout: cfg.timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_e) {}
        if (res.statusCode < 200 || res.statusCode >= 300) {
          return reject(new Error(`LLM fallback returned HTTP ${res.statusCode}`));
        }
        const replyText = json && json.choices && json.choices[0] && json.choices[0].message
          ? String(json.choices[0].message.content || '').trim()
          : '';
        if (!replyText) {
          return reject(new Error('LLM fallback returned empty reply.'));
        }
        resolve(replyText);
      });
    });

    req.on('timeout', () => req.destroy(new Error(`LLM fallback timed out after ${cfg.timeoutMs}ms`)));
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

class LlmFallbackResponder {
  constructor({ bridgeConfig, chatQueue, logger, requestFn = null }) {
    this.cfg = resolveLlmFallbackConfig(bridgeConfig);
    this.chatQueue = chatQueue;
    this.logger = logger;
    this.requestFn = requestFn || requestOpenAiCompatibleChat;
    this.timers = new Map();
  }

  publicStatus() {
    return {
      enabled: this.cfg.enabled,
      configured: this.cfg.configured,
      model: this.cfg.configured ? this.cfg.model : null,
      delayMs: this.cfg.delayMs
    };
  }

  schedule(message) {
    if (!this.cfg.enabled || !message || !message.id) return;
    if (this.timers.has(message.id)) return;

    const timer = setTimeout(async () => {
      this.timers.delete(message.id);
      const current = this.chatQueue.get(message.id);
      if (!current || current.status !== 'pending') return;
      if (this.chatQueue.isAgentListening(this.cfg.delayMs + 5000)) return;

      this.chatQueue.reply({
        replyToId: message.id,
        status: 'processing',
        replyBy: 'llm_fallback'
      });

      try {
        const replyText = await this.requestFn(this.cfg, current);
        this.chatQueue.reply({
          replyToId: message.id,
          text: replyText,
          status: 'replied',
          replyBy: 'llm_fallback'
        });
        this.logger.info('chat_llm_fallback_replied', { id: message.id, model: this.cfg.model });
      } catch (err) {
        this.chatQueue.reply({
          replyToId: message.id,
          status: 'failed',
          error: err.message,
          replyBy: 'llm_fallback'
        });
        this.logger.warn('chat_llm_fallback_failed', { id: message.id, error: err.message });
      }
    }, this.cfg.delayMs);

    if (timer.unref) timer.unref();
    this.timers.set(message.id, timer);
  }

  close() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}

module.exports = {
  resolveLlmFallbackConfig,
  LlmFallbackResponder,
  requestOpenAiCompatibleChat
};
