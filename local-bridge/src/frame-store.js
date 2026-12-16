'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

class FrameStore {
  constructor(options = {}) {
    this.tempDir = options.frameTempDir || path.resolve(__dirname, '../tmp/frames');
    this.cleanupAfterDelivery = options.cleanupAfterDelivery !== false;
    this.ttlMs = Number(options.frameTtlMs || 300000);
    this.frames = new Map();
    fs.mkdirSync(this.tempDir, { recursive: true });
    this._cleanupTimer = setInterval(() => this.pruneExpired(), Math.min(this.ttlMs, 60000));
    if (this._cleanupTimer.unref) this._cleanupTimer.unref();
  }

  saveFromBase64(base64Data, metadata = {}) {
    const cleanB64 = String(base64Data || '').replace(/^data:image\/png;base64,/, '');
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.length === 0) {
      throw new Error('Captured frame buffer is empty.');
    }
    const frameId = 'frm_' + crypto.randomBytes(12).toString('hex');
    const filePath = path.join(this.tempDir, `${frameId}.png`);
    fs.writeFileSync(filePath, buffer, { mode: 0o600 });

    const record = {
      frameId,
      filePath,
      mimeType: 'image/png',
      sizeBytes: buffer.length,
      width: metadata.width || null,
      height: metadata.height || null,
      compName: metadata.compName || null,
      time: metadata.time !== undefined ? metadata.time : null,
      createdAt: Date.now(),
      delivered: false
    };
    this.frames.set(frameId, record);
    return record;
  }

  getFrame(frameId) {
    const rec = this.frames.get(frameId);
    if (!rec) return null;
    if (!fs.existsSync(rec.filePath)) {
      this.frames.delete(frameId);
      return null;
    }
    const buffer = fs.readFileSync(rec.filePath);
    return { record: rec, buffer };
  }

  markDelivered(frameId) {
    const rec = this.frames.get(frameId);
    if (!rec) return;
    rec.delivered = true;
    if (this.cleanupAfterDelivery) {
      this.deleteFrame(frameId);
    }
  }

  deleteFrame(frameId) {
    const rec = this.frames.get(frameId);
    if (rec) {
      try {
        if (fs.existsSync(rec.filePath)) {
          fs.unlinkSync(rec.filePath);
        }
      } catch (_err) {}
      this.frames.delete(frameId);
    }
  }

  pruneExpired() {
    const now = Date.now();
    for (const [id, rec] of this.frames.entries()) {
      if (now - rec.createdAt > this.ttlMs) {
        this.deleteFrame(id);
      }
    }
  }

  close() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
    for (const id of Array.from(this.frames.keys())) {
      this.deleteFrame(id);
    }
  }
}

module.exports = { FrameStore };
