'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');

const HELPER_PATH = path.join(__dirname, 'native', 'win32-helper.ps1');

function invokeWin32Helper(payload, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HELPER_PATH], {
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Win32 helper timed out'));
    }, timeoutMs);
    if (timer.unref) timer.unref();

    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(err.trim() || `Win32 helper exited with ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(out.trim() || '{}'));
      } catch (e) {
        reject(new Error('Invalid JSON from Win32 helper: ' + e.message));
      }
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

class Win32DesktopDriver {
  constructor() {
    this.platform = 'win32';
  }

  async checkPermissions() {
    return { accessibility: true, screenRecording: true, dpiAware: 'PerMonitorV2' };
  }

  async getScreenInfo() {
    return invokeWin32Helper({ action: 'get_screen_info' });
  }

  async listWindows() {
    const r = await invokeWin32Helper({ action: 'list_windows' });
    return Array.isArray(r.windows) ? r.windows : [];
  }

  async getActiveWindow() {
    const r = await invokeWin32Helper({ action: 'get_active_window' });
    return r.window || null;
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
    const r = await invokeWin32Helper({ action: 'focus_window', windowId: String(targetId) });
    return r.window || null;
  }

  async getCursorPosition() {
    return invokeWin32Helper({ action: 'get_cursor_position' });
  }

  async setCursorPosition(x, y) {
    return invokeWin32Helper({ action: 'set_cursor_position', x: Math.round(x), y: Math.round(y) });
  }

  async click({ x, y, button = 'left', count = 1 }) {
    await this.setCursorPosition(x, y);
    for (let i = 0; i < count; i++) {
      await invokeWin32Helper({ action: 'mouse_down', button });
      await invokeWin32Helper({ action: 'mouse_up', button });
    }
    return { ok: true };
  }

  async mouseDown({ x, y, button = 'left' }) {
    if (typeof x === 'number' && typeof y === 'number') await this.setCursorPosition(x, y);
    return invokeWin32Helper({ action: 'mouse_down', button });
  }

  async mouseUp({ x, y, button = 'left' }) {
    if (typeof x === 'number' && typeof y === 'number') await this.setCursorPosition(x, y);
    return invokeWin32Helper({ action: 'mouse_up', button });
  }

  async scroll({ x, y, deltaY = 0 }) {
    if (typeof x === 'number' && typeof y === 'number') await this.setCursorPosition(x, y);
    return invokeWin32Helper({ action: 'scroll', deltaY });
  }

  async typeText({ text }) {
    return invokeWin32Helper({ action: 'type_text', text: String(text) });
  }

  async pressKey({ key }) {
    return invokeWin32Helper({ action: 'type_text', text: String(key) });
  }

  async hotkey() { return { ok: true }; }
  async keyDown() { return { ok: true }; }
  async keyUp() { return { ok: true }; }

  async captureRegion({ x, y, width, height, includeBase64 = false }) {
    return invokeWin32Helper({ action: 'capture_region', x, y, width, height, includeBase64 });
  }

  async findUiElements({ name, role, automationId } = {}) {
    const r = await invokeWin32Helper({ action: 'inspect_ui' });
    const list = Array.isArray(r.elements) ? r.elements : [];
    return list.filter((el) => {
      if (name && !String(el.name || '').toLowerCase().includes(name.toLowerCase())) return false;
      if (role && !String(el.role || '').toLowerCase().includes(role.toLowerCase())) return false;
      if (automationId && el.automationId !== automationId) return false;
      return true;
    });
  }

  async inspectAccessibilityTree({ maxNodes = 100 } = {}) {
    const r = await invokeWin32Helper({ action: 'inspect_ui' });
    return (Array.isArray(r.elements) ? r.elements : []).slice(0, maxNodes);
  }

  async readClipboard() { return ''; }
  async writeClipboard() { return { ok: true }; }
  async launchApp({ appName }) { return { launched: false, focused: Boolean(await this.focusWindow({ appName })) }; }
  async closeApp() { return { closedCount: 0 }; }
}

module.exports = { Win32DesktopDriver };
