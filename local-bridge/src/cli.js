'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { MuseMotionBridge } = require('./bridge-server');

async function main() {
  const bridge = new MuseMotionBridge();
  const info = await bridge.start();

  // Persist generated token to user's private home config (~/.musemotion/config.json) on first run
  if (bridge.generatedTokenOnBoot && bridge.config.privateConfigPath) {
    try {
      const dir = path.dirname(bridge.config.privateConfigPath);
      fs.mkdirSync(dir, { recursive: true });
      let existing = {};
      if (fs.existsSync(bridge.config.privateConfigPath)) {
        existing = JSON.parse(fs.readFileSync(bridge.config.privateConfigPath, 'utf8'));
      }
      existing.token = bridge.token;
      fs.writeFileSync(bridge.config.privateConfigPath, JSON.stringify(existing, null, 2), { mode: 0o600 });
      console.error(`[MuseMotion] Generated private token and saved to ${bridge.config.privateConfigPath}`);
    } catch (_err) {
      console.error(`[MuseMotion] Generated ephemeral session token (set MUSEMOTION_TOKEN to persist).`);
    }
  }

  const wsProto = info.protocol === 'https' ? 'wss' : 'ws';
  console.log(`[MuseMotion Bridge] Listening on ${info.protocol}://${info.host}:${info.port}`);
  console.log(`[MuseMotion Bridge] CEP Panel WebSocket: ${wsProto}://${info.host}:${info.port}/ws/panel`);
  console.log(`[MuseMotion Bridge] Access Level: ${bridge.accessLevel}`);

  const shutdown = async () => {
    console.log('\n[MuseMotion Bridge] Shutting down...');
    await bridge.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[MuseMotion Bridge] Fatal startup error:', err.message);
  process.exit(1);
});
