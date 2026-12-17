'use strict';

const crypto = require('node:crypto');
const EventEmitter = require('node:events');
const { TOOL_CATALOG, validateCommandRequest } = require('../../shared/tool-catalog');
const { DesktopAccessPolicy } = require('./access-policy');
const { InterruptionGuard } = require('./interruption-guard');
const {
  ScreenshotRegistry,
  screenshotToInputCoords,
  isPointInsideBounds
} = require('./screen-math');

class DesktopCompanionEngine extends EventEmitter {
  constructor({ driver, policyOptions = {}, guardOptions = {}, screenshotMaxAgeMs = 5000 } = {}) {
    super();
    this.driver = driver;
    this.policy = new DesktopAccessPolicy(policyOptions);
    this.guard = new InterruptionGuard(driver, guardOptions);
    this.screenshots = new ScreenshotRegistry(screenshotMaxAgeMs);

    this.overlayState = {
      state: 'listening',
      x: 0,
      y: 0,
      targetHighlight: null,
      dragPath: null,
      narrationFa: 'کنار پروژه‌ات هستم',
      accessMode: this.policy.accessMode,
      fullAccessExpiresAt: this.policy.fullAccessExpiresAt,
      emergencyStopped: false,
      paused: false
    };

    this.guard.on('user_interrupted', (info) => {
      this._emitOverlay({
        state: 'paused',
        targetHighlight: null,
        dragPath: null,
        paused: true,
        narrationFa: 'شما کنترل را به دست گرفتید؛ Muse بلافاصله مکث کرد.'
      });
      this.emit('user_interrupted', info);
    });

    this.guard.on('emergency_stop', (info) => {
      this.policy.setAccessMode('observe_only');
      this._emitOverlay({
        state: 'emergency_stopped',
        targetHighlight: null,
        dragPath: null,
        paused: true,
        emergencyStopped: true,
        accessMode: 'observe_only',
        fullAccessExpiresAt: null,
        narrationFa: 'توقف اضطراری فعال شد؛ کنترل کاملاً آزاد شد.'
      });
      this.emit('emergency_stop', info);
    });

    this.guard.on('paused', () => {
      this._emitOverlay({
        state: 'paused',
        targetHighlight: null,
        dragPath: null,
        paused: true,
        narrationFa: 'کنترل دسکتاپ متوقف موقت شد.'
      });
    });

    this.guard.on('resumed', () => {
      this._emitOverlay({
        state: 'listening',
        paused: false,
        emergencyStopped: false,
        narrationFa: 'آماده ادامه کار هستم.'
      });
    });
  }

  _emitOverlay(patch) {
    this.overlayState = {
      ...this.overlayState,
      ...patch,
      accessMode: this.policy.accessMode,
      fullAccessExpiresAt: this.policy.fullAccessExpiresAt,
      emergencyStopped: this.guard.emergencyStopped,
      paused: this.guard.paused,
      updatedAt: Date.now()
    };
    this.emit('overlay', { ...this.overlayState });
  }

  _resolvePoint(x, y, args, activeWindow) {
    let targetX = Number(x);
    let targetY = Number(y);
    if (args.screenshotId) {
      const fresh = this.screenshots.verifyFresh(args.screenshotId, activeWindow);
      if (!fresh.ok) {
        throw Object.assign(new Error(fresh.message), { code: fresh.code });
      }
      if (args.coordinateSpace === 'screenshot' && fresh.meta) {
        const mapped = screenshotToInputCoords(targetX, targetY, fresh.meta);
        targetX = mapped.x;
        targetY = mapped.y;
      }
    }
    if (activeWindow && activeWindow.bounds && !isPointInsideBounds(targetX, targetY, activeWindow.bounds)) {
      throw Object.assign(
        new Error(`Target point (${targetX}, ${targetY}) is outside approved active window "${activeWindow.appName}" bounds.`),
        { code: 'OUTSIDE_APPROVED_WINDOW' }
      );
    }
    return { x: Math.round(targetX), y: Math.round(targetY) };
  }

  async executeCommand(cmd) {
    const cmdId = (cmd && cmd.id) ? String(cmd.id) : ('comp_' + crypto.randomBytes(6).toString('hex'));

    const validation = validateCommandRequest(cmd, {
      allowedPaths: this.policy.allowedPaths,
      currentAccessMode: this.policy.accessMode
    });
    if (!validation.ok) {
      return { id: cmdId, status: 'failed', summary: validation.message, error: { code: validation.code, message: validation.message } };
    }

    const toolDef = validation.toolDef;
    const args = validation.arguments;
    if (toolDef.executor !== 'computer') {
      return { id: cmdId, status: 'failed', summary: 'Tool is not a computer-use tool.', error: { code: 'WRONG_EXECUTOR', message: 'Expected computer executor tool.' } };
    }

    // Never run control actions while emergency stopped / paused / user interrupted
    if (toolDef.mutating && this.guard.isBlocked()) {
      const bErr = this.guard.getBlockError();
      return { id: cmdId, status: 'cancelled', summary: bErr.message, error: bErr };
    }

    const activeWin = await this.driver.getActiveWindow();
    const policyRes = this.policy.validateToolExecution(toolDef, activeWin, args);
    if (!policyRes.ok) {
      this._emitOverlay({ state: 'error', narrationFa: 'این پنجره یا عملیات در محدوده مجاز نیست.' });
      return { id: cmdId, status: 'failed', summary: policyRes.message, error: { code: policyRes.code, message: policyRes.message } };
    }

    this.policy.touchActivity();

    try {
      const data = await this._runTool(toolDef.name, args, activeWin);
      if (toolDef.mutating) {
        this._emitOverlay({
          state: 'success',
          targetHighlight: null,
          dragPath: null,
          narrationFa: args.narrationFa || 'انجام شد.'
        });
      }
      return {
        id: cmdId,
        status: 'completed',
        summary: args.narrationFa || `Executed ${toolDef.name}.`,
        changed: toolDef.mutating ? 1 : 0,
        skipped: 0,
        warnings: [],
        details: [],
        data
      };
    } catch (err) {
      const code = err.code || 'COMPUTER_ACTION_ERROR';
      const status = (code === 'EMERGENCY_STOP_ACTIVE' || code === 'USER_INTERRUPTED' || code === 'PAUSED') ? 'cancelled' : 'failed';
      if (status === 'failed') {
        this._emitOverlay({ state: 'error', targetHighlight: null, dragPath: null, narrationFa: 'خطا در کنترل دسکتاپ.' });
      }
      return {
        id: cmdId,
        status,
        summary: err.message,
        changed: 0,
        skipped: 0,
        warnings: [],
        details: [],
        error: { code, message: err.message }
      };
    }
  }

  async _runTool(rawName, args, activeWin) {
    const aliasMap = {
      mouse_move: 'move_mouse',
      mouse_click: 'click',
      mouse_drag: 'drag',
      press_keys: 'hotkey',
      list_open_apps: 'list_windows',
      focus_app: 'focus_window'
    };
    const name = aliasMap[rawName] || rawName;

    if (name === 'open_file_dialog_helper') {
      await this.driver.typeText(String(args.filePath || ''));
      if (args.confirm !== false) {
        await this.driver.pressKey('enter');
      }
      return { typedPath: args.filePath, confirmed: args.confirm !== false };
    }

    // === Observe Tools ===
    if (name === 'get_screen_info') {
      return this.driver.getScreenInfo();
    }
    if (name === 'get_cursor_position') {
      return this.driver.getCursorPosition();
    }
    if (name === 'list_windows') {
      const all = await this.driver.listWindows();
      return {
        windows: all.map((w) => {
          const allowed = this.policy.isAppAllowed(w.appName, w.title);
          const sensitive = this.policy.isSensitiveContext(w).blocked;
          if (!allowed || sensitive) {
            return { windowId: w.windowId, appName: args.includeUnapprovedNamesOnly ? w.appName : '[UNAPPROVED_APP]', allowed: false, sensitive };
          }
          return { ...w, allowed: true, sensitive: false };
        }).filter((w) => !args.appName || String(w.appName).toLowerCase().includes(args.appName.toLowerCase()))
      };
    }
    if (name === 'get_active_window') {
      if (!activeWin) return { activeWindow: null };
      const allowed = this.policy.isAppAllowed(activeWin.appName, activeWin.title);
      const sensitive = this.policy.isSensitiveContext(activeWin);
      return {
        activeWindow: allowed && !sensitive.blocked
          ? { ...activeWin, allowed: true, sensitive: false }
          : { windowId: activeWin.windowId, appName: '[REDACTED_UNAPPROVED_OR_SENSITIVE]', allowed, sensitive: sensitive.blocked }
      };
    }
    if (name === 'get_window_bounds') {
      const wins = await this.driver.listWindows();
      const target = wins.find((w) =>
        this.policy.isAppAllowed(w.appName, w.title) &&
        (!args.windowId || w.windowId === args.windowId) &&
        (!args.appName || w.appName.toLowerCase().includes(args.appName.toLowerCase())) &&
        (!args.titleContains || w.title.toLowerCase().includes(args.titleContains.toLowerCase()))
      );
      if (!target) throw Object.assign(new Error('Approved window not found.'), { code: 'WINDOW_NOT_FOUND' });
      return { windowId: target.windowId, appName: target.appName, title: target.title, bounds: target.bounds };
    }
    if (name === 'capture_screen' || name === 'capture_window' || name === 'capture_region') {
      this._emitOverlay({ state: 'looking', narrationFa: 'دارم صفحه را با دقت می‌بینم…' });
      let rect;
      let winRef = activeWin;
      if (name === 'capture_region') {
        if (!activeWin || !this.policy.isAppAllowed(activeWin.appName, activeWin.title)) {
          throw Object.assign(new Error('Refusing screen capture: active window is not allowlisted.'), { code: 'APP_NOT_ALLOWLISTED' });
        }
        rect = { x: args.x, y: args.y, width: args.width, height: args.height };
      } else if (name === 'capture_window') {
        const wins = await this.driver.listWindows();
        winRef = wins.find((w) =>
          this.policy.isAppAllowed(w.appName, w.title) &&
          (!args.windowId || w.windowId === args.windowId) &&
          (!args.appName || w.appName.toLowerCase().includes(args.appName.toLowerCase()))
        );
        if (!winRef) throw Object.assign(new Error('Approved window not found for capture.'), { code: 'WINDOW_NOT_FOUND' });
        if (this.policy.isSensitiveContext(winRef).blocked) {
          throw Object.assign(new Error('Refusing screenshot of sensitive password/security window.'), { code: 'SENSITIVE_CONTEXT_BLOCKED' });
        }
        rect = winRef.bounds;
      } else {
        // capture_screen: restrict to approved active window bounds to avoid leaking unrelated private apps!
        if (!activeWin || !this.policy.isAppAllowed(activeWin.appName, activeWin.title) || this.policy.isSensitiveContext(activeWin).blocked) {
          throw Object.assign(new Error('Refusing full screen capture while unapproved or sensitive window is in foreground.'), { code: 'PRIVACY_REDACTION_BLOCK' });
        }
        rect = activeWin.bounds;
      }

      const cap = await this.driver.captureRegion({ ...rect, includeBase64: args.includeBase64 !== false });
      const screenshotId = 'scr_' + crypto.randomBytes(8).toString('hex');
      const rec = this.screenshots.record({
        screenshotId,
        windowId: winRef ? winRef.windowId : null,
        windowBounds: winRef ? { ...winRef.bounds } : null,
        originX: cap.originX,
        originY: cap.originY,
        width: cap.width,
        height: cap.height,
        scaleFactor: cap.scaleFactor || 1,
        hash: cap.hash
      });
      return { ...cap, screenshotId: rec.screenshotId, capturedAt: new Date(rec.capturedAtMs).toISOString() };
    }
    if (name === 'find_ui_element') {
      this._emitOverlay({ state: 'looking', narrationFa: 'در حال پیدا کردن المان رابط کاربری…' });
      const els = await this.driver.findUiElements(args);
      const safeEls = els.filter((el) =>
        this.policy.isAppAllowed(el.appName || (activeWin && activeWin.appName), activeWin && activeWin.title) &&
        !this.policy.isSensitiveContext({ appName: el.appName, elementRole: el.role, elementName: el.name }).blocked
      );
      return { elements: safeEls };
    }
    if (name === 'inspect_accessibility_tree') {
      if (!activeWin || !this.policy.isAppAllowed(activeWin.appName, activeWin.title)) {
        throw Object.assign(new Error('Active window is not allowlisted for accessibility inspection.'), { code: 'APP_NOT_ALLOWLISTED' });
      }
      const tree = await this.driver.inspectAccessibilityTree({
        windowId: args.windowId || activeWin.windowId,
        appName: args.appName || activeWin.appName,
        maxNodes: args.maxNodes || 100
      });
      return {
        windowId: activeWin.windowId,
        nodes: tree.filter((n) => !this.policy.isSensitiveContext({ elementRole: n.role, elementName: n.name }).blocked)
      };
    }
    if (name === 'wait_for_window') {
      const deadline = Date.now() + (args.timeoutMs || 5000);
      while (Date.now() < deadline) {
        const wins = await this.driver.listWindows();
        const hit = wins.find((w) =>
          this.policy.isAppAllowed(w.appName, w.title) &&
          (!args.appName || w.appName.toLowerCase().includes(args.appName.toLowerCase())) &&
          (!args.titleContains || w.title.toLowerCase().includes(args.titleContains.toLowerCase()))
        );
        if (hit) return { found: true, window: hit };
        await new Promise((r) => setTimeout(r, 150));
      }
      return { found: false };
    }
    if (name === 'wait_for_ui_element') {
      const deadline = Date.now() + (args.timeoutMs || 5000);
      while (Date.now() < deadline) {
        const els = await this.driver.findUiElements(args);
        if (els.length > 0) return { found: true, element: els[0] };
        await new Promise((r) => setTimeout(r, 150));
      }
      return { found: false };
    }
    if (name === 'wait_for_screen_change') {
      const rect = {
        x: args.x !== undefined ? args.x : (activeWin ? activeWin.bounds.x : 0),
        y: args.y !== undefined ? args.y : (activeWin ? activeWin.bounds.y : 0),
        width: args.width || (activeWin ? activeWin.bounds.width : 200),
        height: args.height || (activeWin ? activeWin.bounds.height : 200)
      };
      const initial = await this.driver.captureRegion(rect);
      const deadline = Date.now() + (args.timeoutMs || 5000);
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 150));
        const next = await this.driver.captureRegion(rect);
        if (next.hash !== initial.hash) return { changed: true, beforeHash: initial.hash, afterHash: next.hash };
      }
      return { changed: false, beforeHash: initial.hash };
    }

    // === Control Tools (Protected by InterruptionGuard + Overlay Presence) ===
    const signal = this.guard.beginAction();
    try {
      if (name === 'focus_window') {
        this._emitOverlay({ state: 'looking', narrationFa: args.narrationFa || 'دارم پنجره After Effects را فعال می‌کنم…' });
        const win = await this.driver.focusWindow(args);
        if (!win) throw Object.assign(new Error('Target approved window not found.'), { code: 'WINDOW_NOT_FOUND' });
        if (!this.policy.isAppAllowed(win.appName, win.title)) {
          throw Object.assign(new Error('Refused focusing unapproved application.'), { code: 'APP_NOT_ALLOWLISTED' });
        }
        return { focused: true, window: win };
      }

      if (name === 'move_mouse' || name === 'hover') {
        const pt = this._resolvePoint(args.x, args.y, args, activeWin);
        this._emitOverlay({
          state: 'moving',
          targetHighlight: name === 'hover' ? { x: pt.x, y: pt.y, radius: 22 } : null,
          narrationFa: args.narrationFa || 'دارم نشانگر را حرکت می‌دهم…'
        });
        const finalPos = await this.guard.moveSmoothly(pt.x, pt.y, {
          durationMs: args.durationMs || 240,
          signal,
          onStep: (cx, cy) => this._emitOverlay({ state: 'moving', x: cx, y: cy })
        });
        return { x: finalPos.x, y: finalPos.y };
      }

      if (name === 'click' || name === 'double_click' || name === 'right_click') {
        const pt = this._resolvePoint(args.x, args.y, args, activeWin);
        const btn = name === 'right_click' ? 'right' : (args.button || 'left');
        const count = name === 'double_click' ? 2 : 1;

        const beforeCap = args.verifyChange
          ? await this.driver.captureRegion({ x: Math.max(0, pt.x - 40), y: Math.max(0, pt.y - 40), width: 80, height: 80 })
          : null;

        this._emitOverlay({
          state: 'moving',
          targetHighlight: { x: pt.x, y: pt.y, radius: 24 },
          narrationFa: args.narrationFa || 'دارم روی هدف کلیک می‌کنم…'
        });

        await this.guard.moveSmoothly(pt.x, pt.y, {
          durationMs: 220,
          signal,
          onStep: (cx, cy) => this._emitOverlay({ state: 'moving', x: cx, y: cy, targetHighlight: { x: pt.x, y: pt.y, radius: 24 } })
        });
        await this.guard.checkForPhysicalUserInterruption();

        this._emitOverlay({ state: 'clicking', x: pt.x, y: pt.y, targetHighlight: { x: pt.x, y: pt.y, radius: 18, pulse: true } });
        await this.driver.click({ x: pt.x, y: pt.y, button: btn, count });

        let verifiedChange = null;
        if (beforeCap) {
          const afterCap = await this.driver.captureRegion({ x: Math.max(0, pt.x - 40), y: Math.max(0, pt.y - 40), width: 80, height: 80 });
          verifiedChange = afterCap.hash !== beforeCap.hash;
        }
        return { x: pt.x, y: pt.y, button: btn, count, verifiedChange };
      }

      if (name === 'mouse_down') {
        const pt = (args.x !== undefined && args.y !== undefined)
          ? this._resolvePoint(args.x, args.y, args, activeWin)
          : await this.driver.getCursorPosition();
        const btn = args.button || 'left';
        this.guard.trackMouseDown(btn);
        await this.driver.mouseDown({ x: pt.x, y: pt.y, button: btn });
        return { x: pt.x, y: pt.y, button: btn, held: true };
      }

      if (name === 'mouse_up') {
        const btn = args.button || 'left';
        await this.driver.mouseUp({ x: args.x, y: args.y, button: btn });
        this.guard.trackMouseUp(btn);
        return { button: btn, held: false };
      }

      if (name === 'drag') {
        const fromPt = this._resolvePoint(args.fromX, args.fromY, args, activeWin);
        const toPt = this._resolvePoint(args.toX, args.toY, args, activeWin);
        const btn = args.button || 'left';

        this._emitOverlay({
          state: 'moving',
          targetHighlight: { x: fromPt.x, y: fromPt.y, radius: 22 },
          dragPath: { fromX: fromPt.x, fromY: fromPt.y, toX: toPt.x, toY: toPt.y },
          narrationFa: args.narrationFa || 'دارم لایه را به موقعیت جدید می‌کشم…'
        });

        await this.guard.moveSmoothly(fromPt.x, fromPt.y, {
          durationMs: 180,
          signal,
          onStep: (cx, cy) => this._emitOverlay({ state: 'moving', x: cx, y: cy })
        });
        await this.guard.checkForPhysicalUserInterruption();

        this.guard.trackMouseDown(btn);
        await this.driver.mouseDown({ x: fromPt.x, y: fromPt.y, button: btn });
        try {
          await this.guard.moveSmoothly(toPt.x, toPt.y, {
            durationMs: args.durationMs || 320,
            signal,
            onStep: (cx, cy) => this._emitOverlay({
              state: 'dragging',
              x: cx,
              y: cy,
              dragPath: { fromX: fromPt.x, fromY: fromPt.y, toX: cx, toY: cy }
            })
          });
        } finally {
          await this.driver.mouseUp({ x: toPt.x, y: toPt.y, button: btn });
          this.guard.trackMouseUp(btn);
        }
        return { from: fromPt, to: toPt, button: btn };
      }

      if (name === 'scroll') {
        const pt = (args.x !== undefined && args.y !== undefined)
          ? this._resolvePoint(args.x, args.y, args, activeWin)
          : await this.driver.getCursorPosition();
        this._emitOverlay({ state: 'moving', x: pt.x, y: pt.y, narrationFa: args.narrationFa || 'دارم اسکرول می‌کنم…' });
        await this.driver.scroll({ x: pt.x, y: pt.y, deltaX: args.deltaX || 0, deltaY: args.deltaY });
        return { x: pt.x, y: pt.y, deltaX: args.deltaX || 0, deltaY: args.deltaY };
      }

      if (name === 'type_text') {
        this._emitOverlay({ state: 'typing', narrationFa: args.narrationFa || 'دارم متن را تایپ می‌کنم…' });
        await this.guard.checkForPhysicalUserInterruption();
        await this.driver.typeText({ text: args.text, delayMs: args.delayMs || 18 });
        return { typedLength: args.text.length };
      }

      if (name === 'press_key') {
        this._emitOverlay({ state: 'typing', narrationFa: args.narrationFa || ('فشردن کلید ' + args.key) });
        await this.guard.checkForPhysicalUserInterruption();
        await this.driver.pressKey({ key: args.key });
        return { key: args.key };
      }

      if (name === 'hotkey') {
        this._emitOverlay({ state: 'typing', narrationFa: args.narrationFa || ('اجرای میانبر ' + args.keys.join('+')) });
        await this.guard.checkForPhysicalUserInterruption();
        await this.driver.hotkey({ keys: args.keys });
        return { keys: args.keys };
      }

      if (name === 'key_down') {
        this.guard.trackKeyDown(args.key);
        await this.driver.keyDown({ key: args.key });
        return { key: args.key, held: true };
      }

      if (name === 'key_up') {
        await this.driver.keyUp({ key: args.key });
        this.guard.trackKeyUp(args.key);
        return { key: args.key, held: false };
      }

      if (name === 'read_clipboard') {
        const txt = await this.driver.readClipboard();
        return { textLength: String(txt || '').length, text: txt };
      }

      if (name === 'write_clipboard') {
        await this.driver.writeClipboard(args.text);
        return { writtenLength: args.text.length };
      }

      if (name === 'launch_app') {
        this._emitOverlay({ state: 'working', narrationFa: args.narrationFa || ('باز کردن ' + args.appName) });
        return this.driver.launchApp({ appName: args.appName });
      }

      if (name === 'close_app') {
        return this.driver.closeApp({ appName: args.appName, windowId: args.windowId });
      }

      throw Object.assign(new Error(`Unsupported computer tool: ${name}`), { code: 'UNSUPPORTED_TOOL' });
    } finally {
      this.guard.endAction();
    }
  }
}

module.exports = { DesktopCompanionEngine };
