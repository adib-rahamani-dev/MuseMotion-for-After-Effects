'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const DEFAULT_CONFIG = {
  host: '127.0.0.1',
  port: 47890,
  accessLevel: 'safe_edit', // 'read_only' | 'safe_edit' | 'full_control'
  commandTimeoutMs: 30000,
  renderTimeoutMs: 600000,
  heartbeatIntervalMs: 10000,
  heartbeatTimeoutMs: 30000,
  maxRetries: 1,
  maxQueueSize: 100,
  frameCleanupAfterDelivery: true,
  frameTtlMs: 300000,
  tls: {
    enabled: false,
    certPath: '',
    keyPath: ''
  },
  allowInsecureRemote: false,
  allowedPaths: [
    path.join(os.homedir(), 'Documents'),
    path.join(os.homedir(), 'Desktop'),
    os.tmpdir()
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

function generateSecureToken() {
  return 'mm_tok_' + crypto.randomBytes(32).toString('hex');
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

  if (process.env.MUSEMOTION_HOST) merged.host = process.env.MUSEMOTION_HOST;
  if (process.env.MUSEMOTION_PORT) merged.port = Number(process.env.MUSEMOTION_PORT);
  if (process.env.MUSEMOTION_TOKEN) merged.token = process.env.MUSEMOTION_TOKEN;
  if (process.env.MUSEMOTION_RELAY_URL) merged.relayUrl = process.env.MUSEMOTION_RELAY_URL;
  if (process.env.MUSEMOTION_ACCESS_LEVEL) merged.accessLevel = process.env.MUSEMOTION_ACCESS_LEVEL;
  if (process.env.MUSEMOTION_TLS_CERT) {
    merged.tls.enabled = true;
    merged.tls.certPath = process.env.MUSEMOTION_TLS_CERT;
  }
  if (process.env.MUSEMOTION_TLS_KEY) {
    merged.tls.enabled = true;
    merged.tls.keyPath = process.env.MUSEMOTION_TLS_KEY;
  }

  if (!isLoopbackHost(merged.host) && !merged.tls.enabled && !merged.allowInsecureRemote) {
    throw new Error(
      `Security block: Refusing to bind unencrypted HTTP to non-loopback host "${merged.host}". ` +
      'Bind to 127.0.0.1 and use a TLS reverse proxy / secure tunnel, or configure tls.enabled=true.'
    );
  }

  const validLevels = ['read_only', 'safe_edit', 'full_control'];
  if (!validLevels.includes(merged.accessLevel)) {
    throw new Error(`Invalid accessLevel "${merged.accessLevel}". Must be one of: ${validLevels.join(', ')}`);
  }

  return merged;
}

module.exports = {
  DEFAULT_CONFIG,
  loadConfig,
  generateSecureToken,
  isLoopbackHost
};
