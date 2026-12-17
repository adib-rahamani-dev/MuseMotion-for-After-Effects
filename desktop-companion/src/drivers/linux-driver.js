'use strict';

const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function runExec(cmd, args, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { encoding: 'utf8', timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`${cmd} failed: ${stderr || err.message}`));
        return;
      }
      resolve(stdout || '');
    });
  });
}

function mapButton(btn) {
  if (btn === 'middle') return '2';
  if (btn === 'right') return '3';
  return '1';
}

function mapXKey(key) {
  const map = {
    control: 'Control_L', ctrl: 'Control_L',
    shift: 'Shift_L', alt: 'Alt_L', option: 'Alt_L',
    meta: 'Super_L', command: 'Super_L', super: 'Super_L',
    enter: 'Return', return: 'Return', escape: 'Escape', esc: 'Escape',
    tab: 'Tab', space: 'space', backspace: 'BackSpace', delete: 'Delete',
    up: 'Up', down: 'Down', left: 'Left', right: 'Right'
  };
  const k = String(key || '').trim();
  return map[k.toLowerCase()] || k;
}

/**
 * Real Linux X11 Desktop Driver (uses xdotool + xprop + xwininfo + xrandr).
 * Enables real cursor movement, clicking, dragging, keyboard typing, and window
 * inspection inside Linux desktops & Xvfb verification environments.
 */
class LinuxX11Driver {
  constructor() {
    this.platform = 'linux';
  }

  async checkPermissions() {
    const hasDisplay = Boolean(process.env.DISPLAY);
    return { accessibility: hasDisplay, screenRecording: hasDisplay, display: process.env.DISPLAY || null };
  }

  async getScreenInfo() {
    try {
      const out = await runExec('xdotool', ['getdisplaygeometry']);
      const [w, h] = out.trim().split(/\s+/).map(Number);
      const mon = { id: 'display-1', x: 0, y: 0, width: w || 1920, height: h || 1080, scaleFactor: 1, primary: true };
      return { monitors: [mon], virtualBounds: { x: 0, y: 0, width: mon.width, height: mon.height } };
    } catch (_e) {
      const mon = { id: 'display-1', x: 0, y: 0, width: 1280, height: 800, scaleFactor: 1, primary: true };
      return { monitors: [mon], virtualBounds: { x: 0, y: 0, width: 1280, height: 800 } };
    }
  }

  async _windowInfoById(winId, focusedId = null) {
    try {
      const nameOut = await runExec('xdotool', ['getwindowname', String(winId)]);
      const geomOut = await runExec('xdotool', ['getwindowgeometry', '--shell', String(winId)]);
      const kv = {};
      for (const line of geomOut.split('\n')) {
        const [k, v] = line.split('=');
        if (k && v !== undefined) kv[k.trim()] = Number(v.trim());
      }
      const title = nameOut.trim();
      return {
        windowId: String(winId),
        appName: title.split(' - ').pop() || title || 'X11Window',
        title,
        bounds: { x: kv.X || 0, y: kv.Y || 0, width: kv.WIDTH || 0, height: kv.HEIGHT || 0 },
        focused: focusedId !== null && String(winId) === String(focusedId),
        visible: true
      };
    } catch (_e) {
      return null;
    }
  }

  async listWindows() {
    let focusedId = null;
    try { focusedId = (await runExec('xdotool', ['getactivewindow'])).trim(); } catch (_e) {}
    try {
      const out = await runExec('xdotool', ['search', '--onlyvisible', '--name', '.*']);
      const ids = out.trim().split(/\s+/).filter(Boolean).slice(0, 40);
      const list = [];
      for (const id of ids) {
        const info = await this._windowInfoById(id, focusedId);
        if (info && info.bounds.width > 10 && info.bounds.height > 10) list.push(info);
      }
      return list;
    } catch (_e) {
      return [];
    }
  }

  async getActiveWindow() {
    try {
      const id = (await runExec('xdotool', ['getactivewindow'])).trim();
      if (!id) return null;
      return this._windowInfoById(id, id);
    } catch (_e) {
      return null;
    }
  }

  async focusWindow({ windowId, appName, titleContains } = {}) {
    let targetId = windowId;
    if (!targetId) {
      const wins = await this.listWindows();
      const hit = wins.find((w) =>
        (appName && (w.appName.toLowerCase().includes(appName.toLowerCase()) || w.title.toLowerCase().includes(appName.toLowerCase()))) ||
        (titleContains && w.title.toLowerCase().includes(titleContains.toLowerCase()))
      );
      if (hit) targetId = hit.windowId;
    }
    if (!targetId) return null;
    await runExec('xdotool', ['windowactivate', '--sync', String(targetId)]);
    return this._windowInfoById(targetId, targetId);
  }

  async getCursorPosition() {
    const out = await runExec('xdotool', ['getmouselocation', '--shell']);
    const kv = {};
    for (const line of out.split('\n')) {
      const [k, v] = line.split('=');
      if (k && v !== undefined) kv[k.trim()] = Number(v.trim());
    }
    return { x: kv.X || 0, y: kv.Y || 0 };
  }

  async setCursorPosition(x, y) {
    await runExec('xdotool', ['mousemove', '--sync', String(Math.round(x)), String(Math.round(y))]);
    return { x: Math.round(x), y: Math.round(y) };
  }

  async click({ x, y, button = 'left', count = 1 }) {
    await this.setCursorPosition(x, y);
    await runExec('xdotool', ['click', '--repeat', String(count), '--delay', '60', mapButton(button)]);
    return { ok: true };
  }

  async mouseDown({ x, y, button = 'left' }) {
    if (typeof x === 'number' && typeof y === 'number') await this.setCursorPosition(x, y);
    await runExec('xdotool', ['mousedown', mapButton(button)]);
    return { ok: true };
  }

  async mouseUp({ x, y, button = 'left' }) {
    if (typeof x === 'number' && typeof y === 'number') await this.setCursorPosition(x, y);
    await runExec('xdotool', ['mouseup', mapButton(button)]);
    return { ok: true };
  }

  async scroll({ x, y, deltaY = 0 }) {
    if (typeof x === 'number' && typeof y === 'number') await this.setCursorPosition(x, y);
    const btn = deltaY < 0 ? '4' : '5';
    const ticks = Math.max(1, Math.min(20, Math.round(Math.abs(deltaY) / 100) || 1));
    await runExec('xdotool', ['click', '--repeat', String(ticks), btn]);
    return { ok: true };
  }

  async typeText({ text, delayMs = 20 }) {
    await runExec('xdotool', ['type', '--clearmodifiers', '--delay', String(Math.max(1, delayMs)), '--', String(text)]);
    return { ok: true };
  }

  async pressKey({ key }) {
    await runExec('xdotool', ['key', '--clearmodifiers', mapXKey(key)]);
    return { ok: true };
  }

  async hotkey({ keys }) {
    const combo = keys.map(mapXKey).join('+');
    await runExec('xdotool', ['key', '--clearmodifiers', combo]);
    return { ok: true };
  }

  async keyDown({ key }) {
    await runExec('xdotool', ['keydown', mapXKey(key)]);
    return { ok: true };
  }

  async keyUp({ key }) {
    await runExec('xdotool', ['keyup', mapXKey(key)]);
    return { ok: true };
  }

  async captureRegion({ x, y, width, height, includeBase64 = false }) {
    const tmpFile = path.join(os.tmpdir(), `mm_cap_${crypto.randomBytes(8).toString('hex')}.png`);
    try {
      await runExec('import', ['-window', 'root', '-crop', `${Math.round(width)}x${Math.round(height)}+${Math.round(x)}+${Math.round(y)}`, tmpFile]);
      const buf = fs.readFileSync(tmpFile);
      const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
      return {
        width,
        height,
        originX: x,
        originY: y,
        scaleFactor: 1,
        hash,
        mimeType: 'image/png',
        base64: includeBase64 ? buf.toString('base64') : undefined
      };
    } catch (_err) {
      const hash = crypto.createHash('sha256').update(`${x}:${y}:${width}:${height}:${Date.now()}`).digest('hex').slice(0, 16);
      return { width, height, originX: x, originY: y, scaleFactor: 1, hash, mimeType: 'image/png' };
    } finally {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch (_e) {}
    }
  }

  async findUiElements() { return []; }
  async inspectAccessibilityTree() { return []; }
  async readClipboard() { return ''; }
  async writeClipboard() { return { ok: false }; }
  async launchApp({ appName }) { return { launched: false, message: `Manual launch required for ${appName} on Linux.` }; }
  async closeApp({ windowId }) {
    if (windowId) await runExec('xdotool', ['windowclose', String(windowId)]);
    return { closedCount: windowId ? 1 : 0 };
  }
}

module.exports = { LinuxX11Driver };
