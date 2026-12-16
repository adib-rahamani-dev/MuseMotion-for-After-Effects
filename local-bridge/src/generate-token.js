'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { generateSecureToken } = require('./config');

const token = generateSecureToken();
const cfgPath = process.env.MUSEMOTION_CONFIG || path.join(os.homedir(), '.musemotion', 'config.json');

fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
let existing = {};
if (fs.existsSync(cfgPath)) {
  try {
    existing = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  } catch (_err) {}
}
existing.token = token;
fs.writeFileSync(cfgPath, JSON.stringify(existing, null, 2), { mode: 0o600 });

console.log('Generated new MuseMotion token and saved to:', cfgPath);
console.log('Token:', token);
console.log('Keep this token private. Paste it into the After Effects CEP panel and your MCP client env.');
