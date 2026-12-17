'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function checkNodeSyntax() {
  const jsFiles = [
    ...walk(path.join(ROOT, 'shared'), ['.js']),
    ...walk(path.join(ROOT, 'local-bridge'), ['.js']),
    ...walk(path.join(ROOT, 'mcp-server'), ['.js']),
    ...walk(path.join(ROOT, 'cep-panel'), ['.js']),
    ...walk(path.join(ROOT, 'vercel-relay'), ['.js']),
    ...walk(path.join(ROOT, 'desktop-companion'), ['.js']),
    ...walk(path.join(ROOT, 'scripts'), ['.js']),
    ...walk(path.join(ROOT, 'tests'), ['.js'])
  ];

  for (const file of jsFiles) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  }
  console.log(`[check] Verified JS syntax for ${jsFiles.length} file(s).`);
}

function checkExtendScriptEs3() {
  const jsxFiles = walk(path.join(ROOT, 'extendscript'), ['.jsx']);
  const forbidden = [
    { name: 'const keyword', re: /(^|[^.\w$])const\s+/m },
    { name: 'let keyword', re: /(^|[^.\w$])let\s+/m },
    { name: 'arrow function', re: /=>/ },
    { name: 'template literal', re: /`/ }
  ];

  for (const file of jsxFiles) {
    const content = fs.readFileSync(file, 'utf8');
    // Strip block comments and line comments before checking
    const stripped = content
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    for (const rule of forbidden) {
      if (rule.re.test(stripped)) {
        throw new Error(`ES3 violation (${rule.name}) in ${path.relative(ROOT, file)}`);
      }
    }
  }
  console.log(`[check] Verified ES3 compatibility for ${jsxFiles.length} ExtendScript file(s).`);
}

checkNodeSyntax();
checkExtendScriptEs3();
