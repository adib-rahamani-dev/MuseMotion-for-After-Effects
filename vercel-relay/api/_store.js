'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

const LOCAL_FALLBACK_PATH = '/tmp/musemotion-relay-store.json';
const BLOB_KEY = 'musemotion/relay-state.json';
const HEARTBEAT_TTL_MS = 40000;

let blobSdk = null;
try {
  blobSdk = require('@vercel/blob');
} catch (_err) {
  blobSdk = null;
}

function defaultStore() {
  return {
    commands: [],
    bridgeStatus: {
      connected: false,
      lastHeartbeatAt: null,
      accessLevel: 'safe_edit',
      aeVersion: null,
      projectSummary: null,
      source: null
    }
  };
}

function hasBlobStorage() {
  return Boolean(blobSdk && process.env.BLOB_READ_WRITE_TOKEN);
}

async function loadStore() {
  if (hasBlobStorage()) {
    try {
      const res = await blobSdk.get(BLOB_KEY, { access: 'private', useCache: false });
      if (res && res.stream) {
        const text = await new Response(res.stream).text();
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object') {
            return { ...defaultStore(), ...parsed, bridgeStatus: { ...defaultStore().bridgeStatus, ...(parsed.bridgeStatus || {}) } };
          }
        }
      }
    } catch (_err) {
      // Fall through to local fallback if blob doesn't exist yet
    }
  }

  try {
    if (fs.existsSync(LOCAL_FALLBACK_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_FALLBACK_PATH, 'utf8'));
      return { ...defaultStore(), ...parsed, bridgeStatus: { ...defaultStore().bridgeStatus, ...(parsed.bridgeStatus || {}) } };
    }
  } catch (_err) {}
  return defaultStore();
}

async function saveStore(store) {
  if (Array.isArray(store.commands) && store.commands.length > 100) {
    store.commands = store.commands.slice(-100);
  }

  if (hasBlobStorage()) {
    try {
      await blobSdk.put(BLOB_KEY, JSON.stringify(store), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json'
      });
    } catch (_err) {}
  }

  try {
    fs.writeFileSync(LOCAL_FALLBACK_PATH, JSON.stringify(store), 'utf8');
  } catch (_err) {}
}

function computeOnline(bridgeStatus) {
  if (!bridgeStatus || !bridgeStatus.connected || !bridgeStatus.lastHeartbeatAt) {
    return false;
  }
  const lastHb = Date.parse(bridgeStatus.lastHeartbeatAt);
  if (!Number.isFinite(lastHb)) return false;
  return (Date.now() - lastHb) <= HEARTBEAT_TTL_MS;
}

function verifyToken(req) {
  const expected = process.env.MUSEMOTION_TOKEN || '';
  if (!expected) return true;
  const provided =
    req.headers['x-musemotion-token'] ||
    (typeof req.headers['authorization'] === 'string'
      ? req.headers['authorization'].replace(/^Bearer\s+/i, '').trim()
      : '');
  if (!provided || provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

function parseBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  return (body && typeof body === 'object') ? body : {};
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-MuseMotion-Token, Idempotency-Key');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.end(JSON.stringify(data));
}

module.exports = {
  HEARTBEAT_TTL_MS,
  loadStore,
  saveStore,
  computeOnline,
  verifyToken,
  parseBody,
  sendJson
};
