'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const { generateSecureToken } = require('../local-bridge/src/config');
const { installCepExtension } = require('./install-cep');
const { checkAndApplyUpdate } = require('./update');
const { writeLocalHarnessArtifacts } = require('./generate-harness-configs');

const ROOT = path.resolve(__dirname, '..');

function runAutoSetup({
  dryRun = false,
  skipCepInstall = false,
  skipUpdate = true,
  allowUnsignedDev = false,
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

  const cepSupportedOs = process.platform === 'win32' || process.platform === 'darwin' || Boolean(targetCepDir);
  if (!skipCepInstall && !cepSupportedOs) {
    console.log(`[setup] Skipping Adobe CEP extension install on unsupported OS (${process.platform}); bridge & MCP config will still be prepared.`);
  }
  const cepResult = (skipCepInstall || !cepSupportedOs)
    ? { skipped: true }
    : installCepExtension({ dryRun, targetDirOverride: targetCepDir, allowUnsignedDev });

  let config = {
    host: '127.0.0.1',
    port: 47890,
    accessLevel: 'api_edit',
    deviceId: 'studio-primary'
  };

  if (fs.existsSync(configPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      config = { ...config, ...existing };
    } catch (_err) {}
  }

  let tokenGenerated = false;
  if (!config.token) {
    config.token = generateSecureToken('mm_own_');
    tokenGenerated = true;
  }
  if (!config.tokens) {
    config.tokens = {
      owner: config.token,
      remote_agent: generateSecureToken('mm_agt_'),
      remote_agent_readonly: generateSecureToken('mm_ro_'),
      panel: generateSecureToken('mm_pnl_'),
      ae_bridge: generateSecureToken('mm_brd_'),
      desktop_companion: generateSecureToken('mm_cmp_')
    };
  }

  const mcpSnippet = {
    mcpServers: {
      'musemotion-after-effects': {
        command: 'node',
        args: [mcpCliPath],
        env: {
          MUSEMOTION_BRIDGE_URL: `http://${config.host}:${config.port}`,
          MUSEMOTION_TOKEN: config.tokens.remote_agent || config.token,
          MUSEMOTION_DEVICE_ID: config.deviceId
        }
      }
    }
  };

  if (dryRun) {
    console.log(`[setup] [dry-run] Would write Bridge config to ${configPath}`);
    console.log(`[setup] [dry-run] Would write MCP client config to ${mcpOutPath}`);
  } else {
    fs.mkdirSync(museDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    fs.writeFileSync(mcpOutPath, JSON.stringify(mcpSnippet, null, 2), { mode: 0o600 });
    writeLocalHarnessArtifacts({ repoRoot: ROOT, homeDir, dryRun: false });
    console.log(`[setup] Bridge config ready (${tokenGenerated ? 'new scoped tokens generated' : 'existing tokens preserved'}): ${configPath}`);
    console.log(`[setup] Ready-to-use MCP client config (least-privilege agent token) written to: ${mcpOutPath}`);
    console.log(`[setup] Local AI harness prompts (Antigravity / Claude Code / Codex) written to: ${museDir}`);
  }

  console.log('\nNext steps:');
  console.log('1. Open Adobe After Effects -> Window > Extensions > MuseMotion AI Bridge.');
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
    skipUpdate: !args.includes('--auto-update'),
    allowUnsignedDev: args.includes('--dev-unsigned'),
    startBridge: args.includes('--start')
  });
}

module.exports = { runAutoSetup };
