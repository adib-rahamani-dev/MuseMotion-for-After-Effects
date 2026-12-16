'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const { generateSecureToken } = require('../local-bridge/src/config');
const { installCepExtension } = require('./install-cep');
const { checkAndApplyUpdate } = require('./update');

const ROOT = path.resolve(__dirname, '..');

function runAutoSetup({
  dryRun = false,
  skipCepInstall = false,
  skipUpdate = false,
  startBridge = false,
  homeDir = os.homedir(),
  targetCepDir = null
} = {}) {
  const museDir = path.join(homeDir, '.musemotion');
  const configPath = path.join(museDir, 'config.json');
  const mcpOutPath = path.join(museDir, 'mcp-client-config.json');
  const mcpCliPath = path.join(ROOT, 'mcp-server', 'src', 'cli.js');

  console.log('=== MuseMotion Automated Setup ===');

  if (!skipUpdate && !dryRun) {
    checkAndApplyUpdate({ quiet: false, reinstallCep: false });
  }

  const cepResult = skipCepInstall
    ? { skipped: true }
    : installCepExtension({ dryRun, targetDirOverride: targetCepDir });

  let config = {
    host: '127.0.0.1',
    port: 47890,
    accessLevel: 'safe_edit'
  };

  if (fs.existsSync(configPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      config = { ...config, ...existing };
    } catch (_err) {}
  }

  let tokenGenerated = false;
  if (!config.token) {
    config.token = generateSecureToken();
    tokenGenerated = true;
  }

  const mcpSnippet = {
    mcpServers: {
      'musemotion-after-effects': {
        command: 'node',
        args: [mcpCliPath],
        env: {
          MUSEMOTION_BRIDGE_URL: `http://${config.host}:${config.port}`,
          MUSEMOTION_TOKEN: config.token
        }
      }
    }
  };

  if (dryRun) {
    console.log(`[setup] [dry-run] Would write Bridge config to ${configPath}`);
    console.log(`[setup] [dry-run] Would write MCP client config to ${mcpOutPath}`);
  } else {
    fs.mkdirSync(museDir, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    fs.writeFileSync(mcpOutPath, JSON.stringify(mcpSnippet, null, 2), { mode: 0o600 });
    console.log(`[setup] Bridge config ready (${tokenGenerated ? 'new token generated' : 'existing token preserved'}): ${configPath}`);
    console.log(`[setup] Ready-to-use MCP client config written to: ${mcpOutPath}`);
  }

  console.log('\nNext steps:');
  console.log('1. Open Adobe After Effects -> Window > Extensions > MuseMotion AI Bridge (it auto-loads your local token & auto-connects).');
  console.log('2. Import the MCP config snippet from:', mcpOutPath);
  if (!startBridge) {
    console.log('3. Start the Bridge with: npm start');
  }

  if (startBridge && !dryRun) {
    console.log('\n[setup] Starting Local Bridge...');
    const child = spawn(process.execPath, [path.join(ROOT, 'local-bridge', 'src', 'cli.js')], {
      stdio: 'inherit'
    });
    child.on('exit', (code) => process.exit(code || 0));
  }

  return {
    configPath,
    mcpOutPath,
    tokenGenerated,
    cepResult
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  runAutoSetup({
    dryRun: args.includes('--dry-run'),
    skipCepInstall: args.includes('--skip-cep'),
    startBridge: args.includes('--start')
  });
}

module.exports = { runAutoSetup };
