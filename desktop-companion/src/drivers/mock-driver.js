'use strict';

const crypto = require('node:crypto');

const SAMPLE_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

class MockDesktopDriver {
  constructor(options = {}) {
    this.platform = options.platform || 'mock';
    this.monitors = options.monitors || [
      { id: 'display-1', x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1.5, primary: true },
      { id: 'display-2', x: 1920, y: 0, width: 2560, height: 1440, scaleFactor: 2.0, primary: false }
    ];
    this.windows = options.windows || [
      {
        windowId: 'win-ae-1',
        appName: 'Adobe After Effects',
        title: 'Adobe After Effects 2025 - 3_yalda_rough_cut_hq.aep',
        bounds: { x: 40, y: 40, width: 1760, height: 980 },
        focused: true,
        visible: true
      },
      {
        windowId: 'win-browser-1',
        appName: 'Google Chrome',
        title: 'Gmail - Private Inbox',
        bounds: { x: 1960, y: 60, width: 1200, height: 800 },
        focused: false,
        visible: true
      }
    ];
    this.uiElements = options.uiElements || [
      {
        id: 'el-timeline-text-1',
        windowId: 'win-ae-1',
        appName: 'Adobe After Effects',
        name: 'Title Layer',
        role: 'ListItem',
        automationId: 'ae.timeline.layer.1',
        enabled: true,
        visible: true,
        bounds: { x: 240, y: 620, width: 260, height: 28 }
      },
      {
        id: 'el-comp-viewport',
        windowId: 'win-ae-1',
        appName: 'Adobe After Effects',
        name: 'Composition 3_yalda_rough_cut_hq',
        role: 'Pane',
        automationId: 'ae.comp.viewer',
        enabled: true,
        visible: true,
        bounds: { x: 520, y: 120, width: 640, height: 480 }
      }
    ];
    this.cursor = { x: 500, y: 500 };
    this.clipboard = '';
    this.screenVersion = 1;
    this.eventsLog = [];
    this.pendingPhysicalInterrupt = null;
    this.permissions = { accessibility: true, screenRecording: true };
  }

  injectPhysicalMouseMove(x, y) {
    this.cursor = { x, y };
  }

  injectPhysicalInterrupt(reason = 'physical_keyboard_input') {
    this.pendingPhysicalInterrupt = { interrupted: true, reason };
  }

  async checkPermissions() {
    return { ...this.permissions };
  }

  async getScreenInfo() {
    return {
      monitors: this.monitors.map((m) => ({ ...m })),
      virtualBounds: {
        x: Math.min(...this.monitors.map((m) => m.x)),
        y: Math.min(...this.monitors.map((m) => m.y)),
        width: Math.max(...this.monitors.map((m) => m.x + m.width)),
        height: Math.max(...this.monitors.map((m) => m.y + m.height))
      }
    };
  }

  async listWindows() {
    return this.windows.map((w) => ({ ...w, bounds: { ...w.bounds } }));
  }

  async getActiveWindow() {
    const f = this.windows.find((w) => w.focused) || this.windows[0] || null;
    return f ? { ...f, bounds: { ...f.bounds } } : null;
  }

  async focusWindow({ windowId, appName, titleContains } = {}) {
    const target = this.windows.find((w) =>
      (windowId && w.windowId === windowId) ||
      (appName && w.appName.toLowerCase().includes(appName.toLowerCase())) ||
      (titleContains && w.title.toLowerCase().includes(titleContains.toLowerCase()))
    );
    if (!target) return null;
    for (const w of this.windows) w.focused = (w === target);
    this.screenVersion++;
    this.eventsLog.push({ type: 'focus_window', windowId: target.windowId });
    return { ...target, bounds: { ...target.bounds } };
  }

  async getCursorPosition() {
    return { ...this.cursor };
  }

  async setCursorPosition(x, y) {
    this.cursor = { x: Math.round(x), y: Math.round(y) };
    this.eventsLog.push({ type: 'move', x: this.cursor.x, y: this.cursor.y });
    return { ...this.cursor };
  }

  async pollPhysicalUserInterrupt() {
    if (this.pendingPhysicalInterrupt) {
      const val = this.pendingPhysicalInterrupt;
      this.pendingPhysicalInterrupt = null;
      return val;
    }
    return { interrupted: false };
  }

  async click({ x, y, button = 'left', count = 1 }) {
    this.cursor = { x: Math.round(x), y: Math.round(y) };
    this.screenVersion++;
    this.eventsLog.push({ type: 'click', x: this.cursor.x, y: this.cursor.y, button, count });
    return { ok: true };
  }

  async mouseDown({ x, y, button = 'left' }) {
    if (typeof x === 'number' && typeof y === 'number') this.cursor = { x: Math.round(x), y: Math.round(y) };
    this.eventsLog.push({ type: 'mouse_down', x: this.cursor.x, y: this.cursor.y, button });
    return { ok: true };
  }

  async mouseUp({ x, y, button = 'left' }) {
    if (typeof x === 'number' && typeof y === 'number') this.cursor = { x: Math.round(x), y: Math.round(y) };
    this.screenVersion++;
    this.eventsLog.push({ type: 'mouse_up', x: this.cursor.x, y: this.cursor.y, button });
    return { ok: true };
  }

  async scroll({ x, y, deltaX = 0, deltaY = 0 }) {
    if (typeof x === 'number' && typeof y === 'number') this.cursor = { x: Math.round(x), y: Math.round(y) };
    this.screenVersion++;
    this.eventsLog.push({ type: 'scroll', deltaX, deltaY });
    return { ok: true };
  }

  async typeText({ text }) {
    this.screenVersion++;
    this.eventsLog.push({ type: 'type_text', length: String(text).length });
    return { ok: true };
  }

  async pressKey({ key }) {
    this.screenVersion++;
    this.eventsLog.push({ type: 'press_key', key });
    return { ok: true };
  }

  async hotkey({ keys }) {
    this.screenVersion++;
    this.eventsLog.push({ type: 'hotkey', keys: [...keys] });
    return { ok: true };
  }

  async keyDown({ key }) {
    this.eventsLog.push({ type: 'key_down', key });
    return { ok: true };
  }

  async keyUp({ key }) {
    this.eventsLog.push({ type: 'key_up', key });
    return { ok: true };
  }

  async captureRegion({ x, y, width, height, includeBase64 = false }) {
    const hash = crypto.createHash('sha256').update(`${x}:${y}:${width}:${height}:${this.screenVersion}`).digest('hex').slice(0, 16);
    return {
      width,
      height,
      originX: x,
      originY: y,
      scaleFactor: 1.5,
      hash,
      mimeType: 'image/png',
      base64: includeBase64 ? SAMPLE_PNG_B64 : undefined
    };
  }

  async findUiElements({ windowId, appName, name, role, automationId } = {}) {
    return this.uiElements.filter((el) => {
      if (windowId && el.windowId !== windowId) return false;
      if (appName && !el.appName.toLowerCase().includes(appName.toLowerCase())) return false;
      if (name && !el.name.toLowerCase().includes(name.toLowerCase())) return false;
      if (role && el.role.toLowerCase() !== role.toLowerCase()) return false;
      if (automationId && el.automationId !== automationId) return false;
      return true;
    });
  }

  async inspectAccessibilityTree({ windowId, appName, maxNodes = 100 } = {}) {
    const items = await this.findUiElements({ windowId, appName });
    return items.slice(0, maxNodes);
  }

  async readClipboard() {
    return this.clipboard;
  }

  async writeClipboard(text) {
    this.clipboard = String(text || '');
    return { ok: true };
  }

  async launchApp({ appName }) {
    const existing = await this.focusWindow({ appName });
    if (existing) return { launched: false, focused: true, window: existing };
    const win = {
      windowId: 'win-launched-' + Date.now(),
      appName,
      title: appName,
      bounds: { x: 80, y: 80, width: 1280, height: 800 },
      focused: true,
      visible: true
    };
    this.windows.forEach((w) => { w.focused = false; });
    this.windows.push(win);
    return { launched: true, focused: true, window: win };
  }

  async closeApp({ appName, windowId }) {
    const before = this.windows.length;
    this.windows = this.windows.filter((w) =>
      !((windowId && w.windowId === windowId) || (appName && w.appName.toLowerCase().includes(appName.toLowerCase())))
    );
    return { closedCount: before - this.windows.length };
  }
}

module.exports = { MockDesktopDriver };
