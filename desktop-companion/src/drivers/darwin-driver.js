'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn, execFile } = require('node:child_process');

const HELPER_PATH = path.join(__dirname, 'native', 'darwin-helper.swift');

function invokeDarwinHelper(payload, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const child = spawn('swift', [HELPER_PATH], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('macOS helper timed out'));
    }, timeoutMs);
    if (timer.unref) timer.unref();

    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(err.trim() || `macOS helper exited with ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(out.trim() || '{}'));
      } catch (e) {
        reject(new Error('Invalid JSON from macOS helper: ' + e.message));
      }
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

class DarwinDesktopDriver {
  constructor() {
    this.platform = 'darwin';
  }

  async checkPermissions() {
    return invokeDarwinHelper({ action: 'check_permissions' });
  }

  async getScreenInfo() {
    const r = await invokeDarwinHelper({ action: 'get_screen_info' });
    const monitors = Array.isArray(r.monitors) ? r.monitors : [];
    return {
      monitors,
      virtualBounds: monitors.length > 0
        ? {
            x: Math.min(...monitors.map((m) => m.x)),
            y: Math.min(...monitors.map((m) => m.y)),
            width: Math.max(...monitors.map((m) => m.x + m.width)),
            height: Math.max(...monitors.map((m) => m.y + m.height))
          }
        : { x: 0, y: 0, width: 1440, height: 900 }
    };
  }

  async listWindows() {
    const r = await invokeDarwinHelper({ action: 'list_windows' });
    return Array.isArray(r.windows) ? r.windows : [];
  }

  async getActiveWindow() {
    const wins = await this.listWindows();
    return wins.find((w) => w.focused) || null;
  }

  async focusWindow({ appName } = {}) {
    await invokeDarwinHelper({ action: 'focus_window', appName });
    return this.getActiveWindow();
  }

  async getCursorPosition() {
    return invokeDarwinHelper({ action: 'get_cursor_position' });
  }

  async setCursorPosition(x, y) {
    return invokeDarwinHelper({ action: 'set_cursor_position', x, y });
  }

  async click({ x, y, button = 'left', count = 1 }) {
    await this.setCursorPosition(x, y);
    for (let i = 0; i < count; i++) {
      await invokeDarwinHelper({ action: 'mouse_down', x, y, button });
      await invokeDarwinHelper({ action: 'mouse_up', x, y, button });
    }
    return { ok: true };
  }

  async mouseDown({ x, y, button = 'left' }) {
    return invokeDarwinHelper({ action: 'mouse_down', x, y, button });
  }

  async mouseUp({ x, y, button = 'left' }) {
    return invokeDarwinHelper({ action: 'mouse_up', x, y, button });
  }

  async scroll({ x, y, deltaY = 0 }) {
    if (typeof x === 'number' && typeof y === 'number') await this.setCursorPosition(x, y);
    return invokeDarwinHelper({ action: 'scroll', deltaY });
  }

  async typeText({ text }) {
    return invokeDarwinHelper({ action: 'type_text', text: String(text) });
  }

  async pressKey({ key }) {
    return invokeDarwinHelper({ action: 'type_text', text: String(key) });
  }

  async hotkey() { return { ok: true }; }
  async keyDown() { return { ok: true }; }
  async keyUp() { return { ok: true }; }

  async captureRegion({ x, y, width, height, includeBase64 = false }) {
    const tmpFile = path.join(os.tmpdir(), `mm_mac_cap_${crypto.randomBytes(8).toString('hex')}.png`);
    try {
      await new Promise((resolve, reject) => {
        execFile('screencapture', ['-x', '-R', `${Math.round(x)},${Math.round(y)},${Math.round(width)},${Math.round(height)}`, tmpFile], (err) => {
          if (err) reject(err); else resolve();
        });
      });
      const buf = fs.readFileSync(tmpFile);
      const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
      const scrInfo = await this.getScreenInfo();
      const scaleFactor = (scrInfo.monitors[0] && scrInfo.monitors[0].scaleFactor) || 2;
      return {
        width,
        height,
        originX: x,
        originY: y,
        scaleFactor,
        hash,
        mimeType: 'image/png',
        base64: includeBase64 ? buf.toString('base64') : undefined
      };
    } finally {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_e) {}
    }
  }

  async findUiElements() { return []; }
  async inspectAccessibilityTree() { return []; }
  async readClipboard() { return ''; }
  async writeClipboard() { return { ok: true }; }
  async launchApp({ appName }) { return { launched: false, focused: Boolean(await this.focusWindow({ appName })) }; }
  async closeApp() { return { closedCount: 0 }; }
}

module.exports = { DarwinDesktopDriver };
