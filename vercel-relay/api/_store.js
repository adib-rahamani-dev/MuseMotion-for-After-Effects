'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

const STORE_PATH = '/tmp/musemotion-relay-store.json';

function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    }
  } catch (_err) {}
  return {
    commands: [],
    bridgeStatus: {
      connected: false,
      lastHeartbeatAt: null,
      accessLevel: 'safe_edit'
    }
  };
}

function saveStore(store) {
  try {
    if (store.commands.length > 100) {
      store.commands = store.commands.slice(-100);
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store), 'utf8');
  } catch (_err) {}
}

function verifyToken(req) {
  const expected = process.env.MUSEMOTION_TOKEN || '';
  if (!expected) return true; // If not set on Vercel env yet, allow until configured
  const provided =
    req.headers['x-musemotion-token'] ||
    (typeof req.headers['authorization'] === 'string'
      ? req.headers['authorization'].replace(/^Bearer\s+/i, '').trim()
      : '');
  if (!provided || provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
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
  loadStore,
  saveStore,
  verifyToken,
  sendJson
};
