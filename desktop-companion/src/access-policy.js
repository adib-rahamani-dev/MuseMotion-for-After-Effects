'use strict';

const { normalizeAccessMode, isAccessAllowed } = require('../../shared/scopes');
const { validateSafePath } = require('../../shared/security');

/**
 * Sensitive UI/window patterns that Muse MUST NEVER interact with, type into,
 * read passwords from, or bypass — EVEN when Full Access mode is enabled.
 */
const BLOCKED_SENSITIVE_WINDOW_PATTERNS = [
  /password/i,
  /passphrase/i,
  /keychain/i,
  /1password|bitwarden|keepass|lastpass|dashlane/i,
  /sign\s*in|log\s*in|two-factor|2fa|authenticator|otp|verification code/i,
  /captcha|verify you are human|cloudflare|turnstile|recaptcha|hcaptcha/i,
  /checkout|payment|billing|credit\s*card|bank|wallet|paypal|stripe/i,
  /user account control|uac|administrator permission|sudo|polkit|gatekeeper|system settings.*privacy|security & privacy/i,
  /credential/i
];

const BLOCKED_SENSITIVE_ROLES = new Set([
  'password',
  'securetext',
  'axsecuretextfield',
  'passwordbox',
  'secure_input'
]);

// Hotkeys that can disable OS protections, force-quit system apps, or access OS security dialogs
const BLOCKED_DANGEROUS_HOTKEYS = [
  'control+alt+delete',
  'command+option+escape',
  'alt+f4',
  'super+l',
  'command+control+q'
];

class DesktopAccessPolicy {
  constructor(options = {}) {
    this.accessMode = normalizeAccessMode(options.accessMode || 'observe_only') || 'observe_only';
    this.allowedApps = Array.isArray(options.allowedApps) && options.allowedApps.length > 0
      ? options.allowedApps.map((a) => String(a).trim()).filter(Boolean)
      : ['Adobe After Effects', 'After Effects'];
    this.allowedPaths = Array.isArray(options.allowedPaths) ? [...options.allowedPaths] : [];
    this.fullAccessExpiresAt = options.fullAccessExpiresAt || null;
    this.fullAccessInactivityMs = Number(options.fullAccessInactivityMs || 5 * 60 * 1000);
    this.lastActivityAt = Date.now();
  }

  checkAndEnforceExpiry(nowMs = Date.now()) {
    if (this.accessMode !== 'full_access') return false;
    const sessionExpired = this.fullAccessExpiresAt && Date.parse(this.fullAccessExpiresAt) <= nowMs;
    const idleExpired = this.fullAccessInactivityMs > 0 && (nowMs - this.lastActivityAt) >= this.fullAccessInactivityMs;
    if (sessionExpired || idleExpired) {
      this.accessMode = 'api_edit';
      this.fullAccessExpiresAt = null;
      return true;
    }
    return false;
  }

  touchActivity() {
    this.lastActivityAt = Date.now();
  }

  setAccessMode(mode, { confirmFullAccess = false, sessionDurationMs = 30 * 60 * 1000 } = {}) {
    const norm = normalizeAccessMode(mode);
    if (!norm) return { ok: false, code: 'INVALID_ACCESS_MODE', message: 'Invalid access mode.' };
    if (norm === 'full_access') {
      if (!confirmFullAccess) {
        return { ok: false, code: 'DELIBERATE_CONFIRMATION_REQUIRED', message: 'Full Access requires explicit confirmation.' };
      }
      const bounded = Math.max(60000, Math.min(Number(sessionDurationMs) || 30 * 60 * 1000, 60 * 60 * 1000));
      this.fullAccessExpiresAt = new Date(Date.now() + bounded).toISOString();
      this.lastActivityAt = Date.now();
    } else {
      this.fullAccessExpiresAt = null;
    }
    this.accessMode = norm;
    return { ok: true, accessMode: this.accessMode, fullAccessExpiresAt: this.fullAccessExpiresAt };
  }

  setAllowedApps(apps) {
    if (!Array.isArray(apps)) return;
    this.allowedApps = apps.map((a) => String(a).trim()).filter(Boolean).slice(0, 20);
  }

  isAppAllowed(appName, windowTitle = '') {
    const a = String(appName || '').toLowerCase();
    const t = String(windowTitle || '').toLowerCase();
    if (!a && !t) return false;
    return this.allowedApps.some((allowed) => {
      const needle = allowed.toLowerCase();
      return a.includes(needle) || t.includes(needle);
    });
  }

  isSensitiveContext({ appName = '', title = '', elementRole = '', elementName = '' } = {}) {
    const roleLower = String(elementRole || '').toLowerCase().replace(/[\s_-]/g, '');
    if (BLOCKED_SENSITIVE_ROLES.has(roleLower)) {
      return { blocked: true, reason: `Sensitive password/secure input field (${elementRole}) is strictly off-limits.` };
    }
    const combined = `${appName} ${title} ${elementName}`;
    for (const re of BLOCKED_SENSITIVE_WINDOW_PATTERNS) {
      if (re.test(combined)) {
        return {
          blocked: true,
          reason: 'Sensitive security, login, password, CAPTCHA, payment, or OS protection prompt detected. Muse refuses to interact automatically.'
        };
      }
    }
    return { blocked: false };
  }

  isHotkeyAllowed(keys = []) {
    if (!Array.isArray(keys) || keys.length === 0) return { ok: false, reason: 'Empty hotkey.' };
    const sig = keys.map((k) => String(k).trim().toLowerCase()).sort().join('+');
    for (const blocked of BLOCKED_DANGEROUS_HOTKEYS) {
      const bSig = blocked.split('+').sort().join('+');
      if (sig === bSig) {
        return { ok: false, reason: `OS security/destructive hotkey "${keys.join('+')}" is blocked.` };
      }
    }
    return { ok: true };
  }

  validateToolExecution(toolDef, activeWindow, args = {}) {
    this.checkAndEnforceExpiry();

    if (!isAccessAllowed(this.accessMode, toolDef.accessLevel)) {
      return {
        ok: false,
        code: 'ACCESS_MODE_DENIED',
        message: `Tool "${toolDef.name}" requires "${toolDef.accessLevel}", current mode is "${this.accessMode}".`
      };
    }

    // For active desktop control actions, enforce allowlisted app + sensitive context guard
    if (toolDef.mutating && toolDef.name !== 'launch_app' && toolDef.name !== 'focus_window' && toolDef.name !== 'mouse_up' && toolDef.name !== 'key_up') {
      if (!activeWindow) {
        return { ok: false, code: 'NO_ACTIVE_WINDOW', message: 'Cannot verify foreground window; refusing blind input.' };
      }
      const sensitive = this.isSensitiveContext(activeWindow);
      if (sensitive.blocked) {
        return { ok: false, code: 'SENSITIVE_CONTEXT_BLOCKED', message: sensitive.reason };
      }
      if (!this.isAppAllowed(activeWindow.appName, activeWindow.title)) {
        return {
          ok: false,
          code: 'APP_NOT_ALLOWLISTED',
          message: `Foreground application "${activeWindow.appName || activeWindow.title}" is outside approved applications (${this.allowedApps.join(', ')}).`
        };
      }
    }

    if (toolDef.name === 'launch_app' || toolDef.name === 'focus_window' || toolDef.name === 'close_app') {
      const targetApp = args.appName || args.titleContains || '';
      if (targetApp && !this.isAppAllowed(targetApp, targetApp)) {
        return {
          ok: false,
          code: 'APP_NOT_ALLOWLISTED',
          message: `Application "${targetApp}" is not in the approved allowlist (${this.allowedApps.join(', ')}).`
        };
      }
    }

    if (toolDef.name === 'hotkey') {
      const hk = this.isHotkeyAllowed(args.keys);
      if (!hk.ok) return { ok: false, code: 'HOTKEY_BLOCKED', message: hk.reason };
    }

    if (args.path) {
      const pCheck = validateSafePath(args.path, this.allowedPaths, { rejectSymlink: true, requireAllowedRoots: true });
      if (!pCheck.ok) return { ok: false, code: 'PATH_NOT_ALLOWED', message: pCheck.reason };
    }

    return { ok: true };
  }
}

module.exports = {
  DesktopAccessPolicy,
  BLOCKED_SENSITIVE_WINDOW_PATTERNS,
  BLOCKED_SENSITIVE_ROLES
};
