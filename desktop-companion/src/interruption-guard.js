'use strict';

const EventEmitter = require('node:events');

/**
 * InterruptionGuard & Emergency Stop coordinator for Desktop Companion.
 *
 * Guarantees:
 * - Tracks every currently held mouse button and keyboard key.
 * - During smooth cursor motion or multi-step input, continuously checks whether the
 *   user physically moved the mouse (> deviationPx) or pressed a key/button.
 * - On physical user input OR Emergency Stop, IMMEDIATELY aborts the active action,
 *   releases every held mouse button and keyboard key, and pauses so Muse NEVER fights the user.
 */
class InterruptionGuard extends EventEmitter {
  constructor(driver, options = {}) {
    super();
    this.driver = driver;
    this.deviationThresholdPx = Number(options.deviationThresholdPx || 16);
    this.heldMouseButtons = new Set();
    this.heldKeys = new Set();
    this.emergencyStopped = false;
    this.paused = false;
    this.userInterrupted = false;
    this.activeAbortController = null;
    this.lastCommandedCursor = null;
  }

  isBlocked() {
    return this.emergencyStopped || this.paused || this.userInterrupted;
  }

  getBlockError() {
    if (this.emergencyStopped) {
      return { code: 'EMERGENCY_STOP_ACTIVE', message: 'توقف اضطراری فعال است؛ کنترل ماوس و کیبورد آزاد شده است.' };
    }
    if (this.userInterrupted) {
      return { code: 'USER_INTERRUPTED', message: 'شما کنترل ماوس یا کیبورد را به دست گرفتید؛ Muse مکث کرد تا با شما نجنگد.' };
    }
    if (this.paused) {
      return { code: 'PAUSED', message: 'کنترل دسکتاپ در حالت مکث است.' };
    }
    return null;
  }

  beginAction() {
    const err = this.getBlockError();
    if (err) {
      throw Object.assign(new Error(err.message), { code: err.code });
    }
    this.activeAbortController = new AbortController();
    return this.activeAbortController.signal;
  }

  endAction() {
    this.activeAbortController = null;
  }

  trackMouseDown(button = 'left') {
    this.heldMouseButtons.add(button);
  }

  trackMouseUp(button = 'left') {
    this.heldMouseButtons.delete(button);
  }

  trackKeyDown(key) {
    this.heldKeys.add(String(key));
  }

  trackKeyUp(key) {
    this.heldKeys.delete(String(key));
  }

  async releaseAllHeldInputs() {
    const buttons = Array.from(this.heldMouseButtons);
    const keys = Array.from(this.heldKeys);
    this.heldMouseButtons.clear();
    this.heldKeys.clear();

    for (const btn of buttons) {
      try { await this.driver.mouseUp({ button: btn }); } catch (_e) {}
    }
    for (const k of keys) {
      try { await this.driver.keyUp({ key: k }); } catch (_e) {}
    }
  }

  /**
   * Check whether the human physically moved the mouse or pressed a key since Muse's last synthetic step.
   */
  async checkForPhysicalUserInterruption() {
    if (this.emergencyStopped) {
      throw Object.assign(new Error('Emergency Stop triggered during action.'), { code: 'EMERGENCY_STOP_ACTIVE' });
    }
    if (this.paused || this.userInterrupted) {
      throw Object.assign(new Error('Action paused by user interruption.'), { code: 'USER_INTERRUPTED' });
    }

    // 1. Check driver-reported physical keyboard/mouse interrupt event
    if (typeof this.driver.pollPhysicalUserInterrupt === 'function') {
      const interrupted = await this.driver.pollPhysicalUserInterrupt();
      if (interrupted && interrupted.interrupted) {
        await this.triggerUserInterruption(interrupted.reason || 'physical_key_or_mouse');
        throw Object.assign(new Error('User physically intervened; Muse paused immediately.'), { code: 'USER_INTERRUPTED' });
      }
    }

    // 2. Compare real OS cursor position against Muse's last commanded coordinate
    if (this.lastCommandedCursor) {
      const realPos = await this.driver.getCursorPosition();
      if (realPos && typeof realPos.x === 'number' && typeof realPos.y === 'number') {
        const dx = realPos.x - this.lastCommandedCursor.x;
        const dy = realPos.y - this.lastCommandedCursor.y;
        const dist = Math.hypot(dx, dy);
        if (dist > this.deviationThresholdPx) {
          await this.triggerUserInterruption(`physical_mouse_moved_${Math.round(dist)}px`);
          throw Object.assign(new Error('User physically moved the mouse; Muse paused immediately.'), { code: 'USER_INTERRUPTED' });
        }
      }
    }
  }

  async moveSmoothly(toX, toY, { durationMs = 260, onStep = null, signal = null } = {}) {
    const start = await this.driver.getCursorPosition();
    const fromX = start ? start.x : toX;
    const fromY = start ? start.y : toY;
    const steps = Math.max(4, Math.min(36, Math.round(durationMs / 16)));
    const stepDelay = Math.max(4, Math.round(durationMs / steps));

    // Quadratic ease-in-out curve with subtle natural arc
    const midX = (fromX + toX) / 2;
    const midY = (fromY + toY) / 2 - Math.min(18, Math.hypot(toX - fromX, toY - fromY) * 0.04);

    this.lastCommandedCursor = { x: fromX, y: fromY };

    for (let i = 1; i <= steps; i++) {
      if (signal && signal.aborted) {
        throw Object.assign(new Error('Motion aborted.'), { code: 'EMERGENCY_STOP_ACTIVE' });
      }
      await this.checkForPhysicalUserInterruption();

      const t = i / steps;
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const omt = 1 - ease;
      const cx = Math.round(omt * omt * fromX + 2 * omt * ease * midX + ease * ease * toX);
      const cy = Math.round(omt * omt * fromY + 2 * omt * ease * midY + ease * ease * toY);

      await this.driver.setCursorPosition(cx, cy);
      this.lastCommandedCursor = { x: cx, y: cy };
      if (onStep) onStep(cx, cy, i / steps);

      if (i < steps) {
        await new Promise((r) => setTimeout(r, stepDelay));
      }
    }
    this.lastCommandedCursor = null;
    return { x: Math.round(toX), y: Math.round(toY) };
  }

  async triggerUserInterruption(reason = 'physical_input') {
    this.userInterrupted = true;
    this.paused = true;
    this.lastCommandedCursor = null;
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    await this.releaseAllHeldInputs();
    this.emit('user_interrupted', { reason, ts: new Date().toISOString() });
  }

  async triggerEmergencyStop(reason = 'Emergency Stop triggered.') {
    this.emergencyStopped = true;
    this.paused = true;
    this.lastCommandedCursor = null;
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    await this.releaseAllHeldInputs();
    this.emit('emergency_stop', { reason, ts: new Date().toISOString() });
  }

  clearEmergencyStop() {
    this.emergencyStopped = false;
    this.paused = false;
    this.userInterrupted = false;
    this.emit('resumed', { ts: new Date().toISOString() });
  }

  pause(reason = 'Paused by user.') {
    this.paused = true;
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    this.releaseAllHeldInputs();
    this.emit('paused', { reason, ts: new Date().toISOString() });
  }

  resume() {
    if (this.emergencyStopped) return false;
    this.paused = false;
    this.userInterrupted = false;
    this.emit('resumed', { ts: new Date().toISOString() });
    return true;
  }
}

module.exports = { InterruptionGuard };
