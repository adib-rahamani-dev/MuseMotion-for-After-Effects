'use strict';

/**
 * Multi-monitor, Windows DPI scaling, macOS Retina coordinate conversion,
 * and stale-screenshot freshness verification.
 */

const DEFAULT_SCREENSHOT_MAX_AGE_MS = 5000;

function findMonitorForPoint(monitors, x, y) {
  if (!Array.isArray(monitors) || monitors.length === 0) {
    return { id: 'primary', x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1, primary: true };
  }
  for (const m of monitors) {
    if (x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height) {
      return m;
    }
  }
  return monitors.find((m) => m.primary) || monitors[0];
}

/**
 * Convert coordinates captured from a high-DPI/Retina screenshot back to OS logical input space.
 */
function screenshotToInputCoords(x, y, screenshotMeta) {
  if (!screenshotMeta) return { x: Math.round(x), y: Math.round(y) };
  const scale = Number(screenshotMeta.scaleFactor || 1);
  const originX = Number(screenshotMeta.originX || 0);
  const originY = Number(screenshotMeta.originY || 0);
  return {
    x: Math.round(originX + (x / (scale > 0 ? scale : 1))),
    y: Math.round(originY + (y / (scale > 0 ? scale : 1)))
  };
}

/**
 * Convert OS logical coordinates to physical screenshot pixels.
 */
function inputToScreenshotCoords(x, y, screenshotMeta) {
  if (!screenshotMeta) return { x: Math.round(x), y: Math.round(y) };
  const scale = Number(screenshotMeta.scaleFactor || 1);
  const originX = Number(screenshotMeta.originX || 0);
  const originY = Number(screenshotMeta.originY || 0);
  return {
    x: Math.round((x - originX) * scale),
    y: Math.round((y - originY) * scale)
  };
}

function isPointInsideBounds(x, y, bounds) {
  if (!bounds) return false;
  return (
    x >= bounds.x &&
    x <= bounds.x + bounds.width &&
    y >= bounds.y &&
    y <= bounds.y + bounds.height
  );
}

class ScreenshotRegistry {
  constructor(maxAgeMs = DEFAULT_SCREENSHOT_MAX_AGE_MS) {
    this.maxAgeMs = maxAgeMs;
    this.entries = new Map();
  }

  record(meta) {
    const id = meta.screenshotId;
    this.entries.set(id, { ...meta, capturedAtMs: meta.capturedAtMs || Date.now() });
    if (this.entries.size > 40) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
    return this.entries.get(id);
  }

  verifyFresh(screenshotId, currentActiveWindow = null, nowMs = Date.now()) {
    if (!screenshotId) return { ok: true, meta: null };
    const meta = this.entries.get(screenshotId);
    if (!meta) {
      return { ok: false, code: 'STALE_SCREENSHOT', message: 'Screenshot reference not found or expired; re-observe before clicking.' };
    }
    if ((nowMs - meta.capturedAtMs) > this.maxAgeMs) {
      return { ok: false, code: 'STALE_SCREENSHOT', message: 'Screenshot is stale (> ' + this.maxAgeMs + 'ms old); capture fresh screen before acting.' };
    }
    if (meta.windowId && currentActiveWindow && currentActiveWindow.windowId && meta.windowId !== currentActiveWindow.windowId) {
      return { ok: false, code: 'FOCUS_CHANGED', message: 'Active window changed since screenshot was taken; re-observe before clicking.' };
    }
    if (meta.windowBounds && currentActiveWindow && currentActiveWindow.bounds) {
      const a = meta.windowBounds;
      const b = currentActiveWindow.bounds;
      if (Math.abs(a.x - b.x) > 4 || Math.abs(a.y - b.y) > 4 || Math.abs(a.width - b.width) > 4 || Math.abs(a.height - b.height) > 4) {
        return { ok: false, code: 'WINDOW_MOVED', message: 'Window geometry changed since screenshot; re-observe before clicking.' };
      }
    }
    return { ok: true, meta };
  }
}

module.exports = {
  DEFAULT_SCREENSHOT_MAX_AGE_MS,
  findMonitorForPoint,
  screenshotToInputCoords,
  inputToScreenshotCoords,
  isPointInsideBounds,
  ScreenshotRegistry
};
