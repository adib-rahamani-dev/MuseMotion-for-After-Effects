'use strict';

const { validateSafeOutboundUrl } = require('../lib/security');

/**
 * Durable Upstash Redis REST client (compatible with Upstash Cloud, Vercel KV,
 * and local serverless-redis-http for isolated integration testing).
 *
 * Fails closed when credentials are missing so intermittent 404s from ephemeral
 * serverless /tmp files or non-atomic Blob overwrites can never silently happen.
 */
class UpstashRestClient {
  constructor({ url, token, allowLocalHttp = false, timeoutMs = 8000 } = {}) {
    this.url = String(url || '').replace(/\/+$/, '');
    this.token = String(token || '').trim();
    this.allowLocalHttp = Boolean(allowLocalHttp);
    this.timeoutMs = timeoutMs;
    this.configured = false;

    if (this.url && this.token) {
      const check = validateSafeOutboundUrl(this.url, { allowLoopbackHttp: this.allowLocalHttp });
      if (!check.ok) {
        throw new Error(`Invalid Upstash Redis URL: ${check.reason}`);
      }
      this.configured = true;
    }
  }

  async command(...args) {
    if (!this.configured) {
      const err = new Error('Upstash Redis storage is not configured (set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN).');
      err.code = 'STORAGE_UNCONFIGURED';
      err.statusCode = 503;
      throw err;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    if (timer.unref) timer.unref();

    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(args),
        signal: controller.signal
      });
      const text = await res.text();
      let parsed;
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch (_e) {
        throw Object.assign(new Error(`Invalid Redis REST response (HTTP ${res.status})`), { statusCode: 502, code: 'STORAGE_ERROR' });
      }
      if (!res.ok || parsed.error) {
        const msg = parsed.error || `Redis REST HTTP ${res.status}`;
        throw Object.assign(new Error(msg), { statusCode: 502, code: 'STORAGE_ERROR' });
      }
      return parsed.result;
    } catch (err) {
      if (err.name === 'AbortError') {
        throw Object.assign(new Error('Redis storage request timed out.'), { statusCode: 504, code: 'STORAGE_TIMEOUT' });
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async pipeline(commands) {
    if (!this.configured) {
      const err = new Error('Upstash Redis storage is not configured.');
      err.code = 'STORAGE_UNCONFIGURED';
      err.statusCode = 503;
      throw err;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    if (timer.unref) timer.unref();

    try {
      const res = await fetch(`${this.url}/pipeline`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(commands),
        signal: controller.signal
      });
      const text = await res.text();
      const parsed = text ? JSON.parse(text) : [];
      if (!res.ok || !Array.isArray(parsed)) {
        throw Object.assign(new Error(`Redis pipeline error (HTTP ${res.status})`), { statusCode: 502, code: 'STORAGE_ERROR' });
      }
      return parsed.map((item) => {
        if (item && item.error) {
          throw Object.assign(new Error(item.error), { statusCode: 502, code: 'STORAGE_ERROR' });
        }
        return item ? item.result : null;
      });
    } finally {
      clearTimeout(timer);
    }
  }

  evalScript(lua, keys = [], argv = []) {
    return this.command('EVAL', lua, String(keys.length), ...keys, ...argv.map(String));
  }
}

let cachedClient = null;
let cachedSignature = '';

function getRedisClient(env = process.env) {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || '';
  const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || '';
  const allowLocalHttp = env.MUSEMOTION_ALLOW_LOCAL_REDIS === '1';
  const sig = `${url}|${token.length}|${allowLocalHttp}`;
  if (cachedClient && cachedSignature === sig) {
    return cachedClient;
  }
  cachedClient = new UpstashRestClient({ url, token, allowLocalHttp });
  cachedSignature = sig;
  return cachedClient;
}

function resetRedisClientCache() {
  cachedClient = null;
  cachedSignature = '';
}

module.exports = {
  UpstashRestClient,
  getRedisClient,
  resetRedisClientCache
};
