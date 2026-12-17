'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { redactValue, redactString } = require('./security');

const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024; // 5 MB rotation cap
const MAX_ROTATED_FILES = 3;

class Logger {
  constructor(options = {}) {
    this.logDir = options.logDir || null;
    this.silent = Boolean(options.silent);
    this.maxBytes = Number(options.maxBytes || MAX_LOG_FILE_BYTES);
    this.logFile = null;
    this.recentAudit = [];
    if (this.logDir) {
      fs.mkdirSync(this.logDir, { recursive: true, mode: 0o700 });
      this.logFile = path.join(this.logDir, 'bridge.log');
    }
  }

  _rotateIfNeeded() {
    if (!this.logFile) return;
    try {
      if (!fs.existsSync(this.logFile)) return;
      const stat = fs.statSync(this.logFile);
      if (stat.size < this.maxBytes) return;
      for (let i = MAX_ROTATED_FILES - 1; i >= 1; i--) {
        const src = `${this.logFile}.${i}`;
        const dst = `${this.logFile}.${i + 1}`;
        if (fs.existsSync(src)) fs.renameSync(src, dst);
      }
      fs.renameSync(this.logFile, `${this.logFile}.1`);
    } catch (_err) {}
  }

  write(level, event, meta = {}) {
    const entry = {
      ts: new Date().toISOString(),
      level,
      event: redactString(event),
      meta: redactValue(meta)
    };
    this.recentAudit.push(entry);
    if (this.recentAudit.length > 300) {
      this.recentAudit.shift();
    }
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
        this._rotateIfNeeded();
        fs.appendFileSync(this.logFile, line + '\n', { encoding: 'utf8', mode: 0o600 });
      } catch (_err) {}
    }
    return entry;
  }

  getRecentAudit(limit = 100) {
    return this.recentAudit.slice(-Math.min(limit, 300)).reverse();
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
