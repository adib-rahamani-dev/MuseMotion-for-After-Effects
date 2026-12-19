#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DesktopCompanionServer } = require('./companion-server');
const { CompanionBridgeClient } = require('./bridge-ws-client');

function loadLocalConfig() {
  try {
    const cfgPath = process.env.MUSEMOTION_CONFIG || path.join(os.homedir(), '.musemotion', 'config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch (_e) {}
  return {};
}

function loadLocalToken(cfg) {
  if (process.env.MUSEMOTION_COMPANION_TOKEN) return process.env.MUSEMOTION_COMPANION_TOKEN;
  if (process.env.MUSEMOTION_TOKEN) return process.env.MUSEMOTION_TOKEN;
  return (cfg.tokens && (cfg.tokens.desktop_companion || cfg.tokens.companion)) || cfg.companionToken || cfg.token || '';
}

async function main() {
  const cfg = loadLocalConfig();
  const token = loadLocalToken(cfg);
  const server = new DesktopCompanionServer({
    host: '127.0.0.1',
    port: Number(process.env.MUSEMOTION_COMPANION_PORT || 47891),
    token
  });
  const info = await server.start();
  console.log(`[MuseMotion Desktop Companion] Listening on http://${info.host}:${info.port} (platform=${server.driver.platform})`);

  const bridgeHost = cfg.host || '127.0.0.1';
  const bridgePort = cfg.port || 47890;
  const bridgeProto = (cfg.tls && cfg.tls.enabled) ? 'wss' : 'ws';
  const bridgeUrl = process.env.MUSEMOTION_BRIDGE_WS_URL || `${bridgeProto}://${bridgeHost}:${bridgePort}/ws/companion`;
  const bridgeClient = new CompanionBridgeClient({
    bridgeUrl,
    token,
    companionServer: server
  });
  bridgeClient.start();

  const shutdown = async () => {
    bridgeClient.stop();
    await server.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[MuseMotion Desktop Companion] Startup error:', err.message);
  process.exit(1);
});
