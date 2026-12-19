'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { buildLocalHarnessSpecs } = require('../shared/local-harnesses');

const ROOT = path.resolve(__dirname, '..');

function writeLocalHarnessArtifacts({ repoRoot = ROOT, homeDir = os.homedir(), dryRun = false } = {}) {
  const museDir = path.join(homeDir, '.musemotion');
  const specs = buildLocalHarnessSpecs(repoRoot);
  const files = {
    'local-connect-prompt-antigravity.txt': specs.harnesses.antigravity.promptFa,
    'local-connect-prompt-claude-code.txt': specs.harnesses.claude_code.promptFa,
    'local-connect-prompt-codex.txt': specs.harnesses.codex.promptFa,
    'local-connect-prompts.json': JSON.stringify(specs, null, 2)
  };

  if (!dryRun) {
    fs.mkdirSync(museDir, { recursive: true, mode: 0o700 });
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(museDir, name), content + '\n', { encoding: 'utf8', mode: 0o600 });
    }
  }

  return { museDir, specs, writtenFiles: Object.keys(files).map((f) => path.join(museDir, f)) };
}

if (require.main === module) {
  const res = writeLocalHarnessArtifacts();
  console.log('[harness] Generated secret-free local MCP prompts for Antigravity, Claude Code, and Codex:');
  for (const f of res.writtenFiles) {
    console.log('  -', f);
  }
}

module.exports = { writeLocalHarnessArtifacts };
