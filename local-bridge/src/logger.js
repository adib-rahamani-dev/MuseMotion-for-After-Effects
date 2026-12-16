'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SENSITIVE_KEYS = new Set([
  'token',
  'authtoken',
  'authorization',
  'x-musemotion-token',
  'secret',
  'password',
  'apikey',
  'api_key',
  'key',
  'framebase64',
  'base64'
]);

function redactString(str) {
  return String(str)
    .replace(/mm_tok_[a-fA-F0-9]{16,}/g, 'mm_tok_[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

function redactValue(val, depth = 0) {
  if (depth > 8) return '[MAX_DEPTH]';
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') return redactString(val);
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => redactValue(item, depth + 1));

  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = typeof v === 'string' && v.length > 0 ? '[REDACTED]' : null;
    } else {
      out[k] = redactValue(v, depth + 1);
    }
  }
  return out;
}

class Logger {
  constructor(options = {}) {
    this.logDir = options.logDir || null;
    this.silent = Boolean(options.silent);
    this.logFile = null;
    if (this.logDir) {
      fs.mkdirSync(this.logDir, { recursive: true });
      this.logFile = path.join(this.logDir, 'bridge.log');
    }
  }

  write(level, event, meta = {}) {
    const entry = {
      ts: new Date().toISOString(),
      level,
      event: redactString(event),
      meta: redactValue(meta)
    };
    const line = JSON.stringify(entry);
    if (!this.silent) {
      if (level === 'error') {
        console.error(line);
      } else {
        console.log(line);
      }
    }
    if (this.logFile) {
      try {
        fs.appendFileSync(this.logFile, line + '\n', { encoding: 'utf8', mode: 0o600 });
      } catch (_err) {
        // Non-fatal if disk write fails
      }
    }
    return entry;
  }

  info(event, meta) { return this.write('info', event, meta); }
  warn(event, meta) { return this.write('warn', event, meta); }
  error(event, meta) { return this.write('error', event, meta); }
}

module.exports = {
  Logger,
  redactValue,
  redactString
};
