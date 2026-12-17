#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DesktopCompanionServer } = require('./companion-server');

function loadLocalToken() {
  if (process.env.MUSEMOTION_COMPANION_TOKEN) return process.env.MUSEMOTION_COMPANION_TOKEN;
  if (process.env.MUSEMOTION_TOKEN) return process.env.MUSEMOTION_TOKEN;
  try {
    const cfgPath = process.env.MUSEMOTION_CONFIG || path.join(os.homedir(), '.musemotion', 'config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return cfg.companionToken || cfg.token || '';
    }
  } catch (_e) {}
  return '';
}

async function main() {
  const token = loadLocalToken();
  const server = new DesktopCompanionServer({
    host: '127.0.0.1',
    port: Number(process.env.MUSEMOTION_COMPANION_PORT || 47891),
    token
  });
  const info = await server.start();
  console.log(`[MuseMotion Desktop Companion] Listening on http://${info.host}:${info.port} (platform=${server.driver.platform})`);

  const shutdown = async () => {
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
