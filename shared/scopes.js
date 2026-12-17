'use strict';

/**
 * MuseMotion Least-Privilege Scopes, Identities, and Access Modes
 * Shared single source of truth across Relay, Local Bridge, Desktop Companion, MCP, and Panel.
 */

const ALL_SCOPES = Object.freeze([
  'project:read',
  'composition:read',
  'layer:read',
  'text:edit',
  'layer:edit',
  'effect:edit',
  'audio:edit',
  'project:save',
  'render:start',
  'computer:observe',
  'computer:control',
  'destructive:approve',
  'avatar:control',
  'admin:manage'
]);

const SCOPE_SET = new Set(ALL_SCOPES);

const IDENTITY_ROLES = Object.freeze({
  owner: {
    role: 'owner',
    canApprove: true,
    canControlSession: true,
    canExecuteWorker: false,
    defaultScopes: [
      'project:read', 'composition:read', 'layer:read',
      'text:edit', 'layer:edit', 'effect:edit', 'audio:edit',
      'project:save', 'render:start',
      'computer:observe', 'computer:control',
      'destructive:approve', 'avatar:control'
    ]
  },
  remote_agent: {
    role: 'remote_agent',
    canApprove: false,
    canControlSession: false,
    canExecuteWorker: false,
    defaultScopes: [
      'project:read', 'composition:read', 'layer:read',
      'text:edit', 'layer:edit', 'effect:edit', 'audio:edit',
      'computer:observe', 'computer:control', 'avatar:control'
    ]
  },
  remote_agent_readonly: {
    role: 'remote_agent_readonly',
    canApprove: false,
    canControlSession: false,
    canExecuteWorker: false,
    defaultScopes: [
      'project:read', 'composition:read', 'layer:read',
      'computer:observe', 'avatar:control'
    ]
  },
  panel: {
    role: 'panel',
    canApprove: true,
    canControlSession: true,
    canExecuteWorker: true,
    defaultScopes: [
      'project:read', 'composition:read', 'layer:read',
      'text:edit', 'layer:edit', 'effect:edit', 'audio:edit',
      'project:save', 'render:start',
      'destructive:approve', 'avatar:control'
    ]
  },
  ae_bridge: {
    role: 'ae_bridge',
    canApprove: false,
    canControlSession: false,
    canExecuteWorker: true,
    defaultScopes: [
      'project:read', 'composition:read', 'layer:read',
      'text:edit', 'layer:edit', 'effect:edit', 'audio:edit',
      'project:save', 'render:start', 'avatar:control'
    ]
  },
  desktop_companion: {
    role: 'desktop_companion',
    canApprove: false,
    canControlSession: false,
    canExecuteWorker: true,
    defaultScopes: [
      'computer:observe', 'computer:control', 'avatar:control'
    ]
  },
  admin: {
    role: 'admin',
    canApprove: true,
    canControlSession: true,
    canExecuteWorker: false,
    defaultScopes: [...ALL_SCOPES]
  }
});

/**
 * 4 canonical Access Modes with legacy v0.1 aliases preserved for config compatibility.
 * - observe_only        (alias: read_only)
 * - api_edit            (alias: safe_edit)
 * - guided_computer_use
 * - full_access         (alias: full_control)
 */
const ACCESS_MODES = Object.freeze({
  observe_only: {
    id: 'observe_only',
    rank: 1,
    legacyAlias: 'read_only',
    labelFa: 'فقط مشاهده',
    allowsApiRead: true,
    allowsApiEdit: false,
    allowsApiElevated: false,
    allowsComputerObserve: true,
    allowsComputerControl: false,
    autoApproveGuidedComputer: false
  },
  api_edit: {
    id: 'api_edit',
    rank: 2,
    legacyAlias: 'safe_edit',
    labelFa: 'ویرایش API',
    allowsApiRead: true,
    allowsApiEdit: true,
    allowsApiElevated: false,
    allowsComputerObserve: true,
    allowsComputerControl: false,
    autoApproveGuidedComputer: false
  },
  guided_computer_use: {
    id: 'guided_computer_use',
    rank: 3,
    legacyAlias: null,
    labelFa: 'کنترل هدایت‌شده',
    allowsApiRead: true,
    allowsApiEdit: true,
    allowsApiElevated: true,
    allowsComputerObserve: true,
    allowsComputerControl: true,
    autoApproveGuidedComputer: false
  },
  full_access: {
    id: 'full_access',
    rank: 4,
    legacyAlias: 'full_control',
    labelFa: 'دسترسی کامل',
    allowsApiRead: true,
    allowsApiEdit: true,
    allowsApiElevated: true,
    allowsComputerObserve: true,
    allowsComputerControl: true,
    autoApproveGuidedComputer: true
  }
});

const ACCESS_MODE_ALIASES = Object.freeze({
  observe_only: 'observe_only',
  read_only: 'observe_only',
  api_edit: 'api_edit',
  safe_edit: 'api_edit',
  guided_computer_use: 'guided_computer_use',
  full_access: 'full_access',
  full_control: 'full_access'
});

const ACCESS_RANK = Object.freeze({
  observe_only: 1,
  read_only: 1,
  api_edit: 2,
  safe_edit: 2,
  guided_computer_use: 3,
  full_access: 4,
  full_control: 4
});

function normalizeAccessMode(mode) {
  if (typeof mode !== 'string') return null;
  const key = mode.trim().toLowerCase();
  return ACCESS_MODE_ALIASES[key] || null;
}

function isAccessAllowed(currentMode, requiredMode) {
  const curNorm = normalizeAccessMode(currentMode);
  const reqNorm = normalizeAccessMode(requiredMode);
  if (!curNorm || !reqNorm) return false;
  return (ACCESS_RANK[curNorm] || 0) >= (ACCESS_RANK[reqNorm] || 99);
}

function hasRequiredScopes(identityScopes, requiredScopes = []) {
  if (!Array.isArray(requiredScopes) || requiredScopes.length === 0) return true;
  if (!Array.isArray(identityScopes) && !(identityScopes instanceof Set)) return false;
  const set = identityScopes instanceof Set ? identityScopes : new Set(identityScopes);
  if (set.has('admin:manage')) return true;
  return requiredScopes.every((scope) => set.has(scope));
}

function filterValidScopes(scopes) {
  if (!Array.isArray(scopes)) return [];
  return Array.from(new Set(scopes.filter((s) => typeof s === 'string' && SCOPE_SET.has(s))));
}

module.exports = {
  ALL_SCOPES,
  SCOPE_SET,
  IDENTITY_ROLES,
  ACCESS_MODES,
  ACCESS_MODE_ALIASES,
  ACCESS_RANK,
  normalizeAccessMode,
  isAccessAllowed,
  hasRequiredScopes,
  filterValidScopes
};
