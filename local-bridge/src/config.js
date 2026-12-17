'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { generateSecureToken } = require('./security');
const { normalizeAccessMode } = require('../../shared/scopes');

const SAFE_TEMP_ROOT = path.join(os.tmpdir(), 'musemotion-safe');

const DEFAULT_CONFIG = {
  host: '127.0.0.1',
  port: 47890,
  accessLevel: 'api_edit', // 'observe_only' | 'api_edit' | 'guided_computer_use' | 'full_access' (legacy aliases accepted)
  deviceId: 'default',
  commandTimeoutMs: 30000,
  renderTimeoutMs: 600000,
  commandTtlMs: 60000,
  approvalTtlMs: 180000,
  fullAccessMaxDurationMs: 30 * 60 * 1000,
  fullAccessInactivityMs: 5 * 60 * 1000,
  heartbeatIntervalMs: 10000,
  heartbeatTimeoutMs: 30000,
  maxRetries: 1,
  maxQueueSize: 100,
  frameCleanupAfterDelivery: true,
  frameTtlMs: 300000,
  allowedOrigins: [],
  allowedApps: ['After Effects', 'Adobe After Effects'],
  tls: {
    enabled: false,
    certPath: '',
    keyPath: ''
  },
  allowInsecureRemote: false,
  allowedPaths: [
    path.join(os.homedir(), 'Documents'),
    path.join(os.homedir(), 'Desktop'),
    SAFE_TEMP_ROOT
  ],
  logDir: path.resolve(__dirname, '../logs'),
  frameTempDir: path.resolve(__dirname, '../tmp/frames'),
  privateConfigPath: path.join(os.homedir(), '.musemotion', 'config.json')
};

function readJsonSafe(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (_err) {
    // Ignore malformed optional config; caller handles validation
  }
  return null;
}

function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function loadConfig(overrides = {}) {
  const localRepoConfigPath = path.resolve(__dirname, '../config.local.json');
  const envConfigPath = process.env.MUSEMOTION_CONFIG ? path.resolve(process.env.MUSEMOTION_CONFIG) : null;
  const userHomeConfigPath = overrides.privateConfigPath || DEFAULT_CONFIG.privateConfigPath;

  const userHomeCfg = readJsonSafe(userHomeConfigPath) || {};
  const localCfg = readJsonSafe(localRepoConfigPath) || {};
  const envFileCfg = readJsonSafe(envConfigPath) || {};

  const merged = {
    ...DEFAULT_CONFIG,
    ...userHomeCfg,
    ...localCfg,
    ...envFileCfg,
    ...overrides,
    tls: {
      ...DEFAULT_CONFIG.tls,
      ...(userHomeCfg.tls || {}),
      ...(localCfg.tls || {}),
      ...(envFileCfg.tls || {}),
      ...(overrides.tls || {})
    }
  };

  if (process.env.MUSEMOTION_HOST && !overrides.host) merged.host = process.env.MUSEMOTION_HOST;
  if (process.env.MUSEMOTION_PORT && overrides.port === undefined) merged.port = Number(process.env.MUSEMOTION_PORT);
  if (process.env.MUSEMOTION_TOKEN && !overrides.token) merged.token = process.env.MUSEMOTION_TOKEN;
  if (process.env.MUSEMOTION_RELAY_URL && !overrides.relayUrl) merged.relayUrl = process.env.MUSEMOTION_RELAY_URL;
  if (process.env.MUSEMOTION_DEVICE_ID && !overrides.deviceId) merged.deviceId = process.env.MUSEMOTION_DEVICE_ID;
  if (process.env.MUSEMOTION_ACCESS_LEVEL && !overrides.accessLevel) merged.accessLevel = process.env.MUSEMOTION_ACCESS_LEVEL;
  if (process.env.MUSEMOTION_TLS_CERT && !(overrides.tls && overrides.tls.certPath)) {
    merged.tls.enabled = true;
    merged.tls.certPath = process.env.MUSEMOTION_TLS_CERT;
  }
  if (process.env.MUSEMOTION_TLS_KEY && !(overrides.tls && overrides.tls.keyPath)) {
    merged.tls.enabled = true;
    merged.tls.keyPath = process.env.MUSEMOTION_TLS_KEY;
  }

  if (!isLoopbackHost(merged.host) && !merged.tls.enabled && !merged.allowInsecureRemote) {
    throw new Error(
      `Security block: Refusing to bind unencrypted HTTP to non-loopback host "${merged.host}". ` +
      'Bind to 127.0.0.1 and use a TLS reverse proxy / secure tunnel, or configure tls.enabled=true.'
    );
  }

  const normalizedMode = normalizeAccessMode(merged.accessLevel);
  if (!normalizedMode) {
    throw new Error(
      `Invalid accessLevel "${merged.accessLevel}". Must be one of: observe_only, api_edit, guided_computer_use, full_access (or legacy read_only, safe_edit, full_control).`
    );
  }
  merged.accessLevel = normalizedMode;
  merged.accessMode = normalizedMode;

  return merged;
}

module.exports = {
  DEFAULT_CONFIG,
  SAFE_TEMP_ROOT,
  loadConfig,
  generateSecureToken,
  isLoopbackHost
};
