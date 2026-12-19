'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

function stripCommentsAndMinify(code) {
  // Safely strip /* ... */ block comments and full-line // comments outside strings/templates.
  // Avoids stripping mid-line // sequences that may be regex literals (e.g. /^\//).
  let out = '';
  let i = 0;
  const len = code.length;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let lineStart = true;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        out += ch;
        lineStart = true;
      }
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
        if (ch === '\n' || ch === '\r') lineStart = true;
        i++;
      }
      continue;
    }

    if (inSingle) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += code[i + 1];
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      lineStart = (ch === '\n' || ch === '\r');
      i++;
      continue;
    }

    if (inDouble) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += code[i + 1];
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      lineStart = (ch === '\n' || ch === '\r');
      i++;
      continue;
    }

    if (inTemplate) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += code[i + 1];
        i += 2;
        continue;
      }
      if (ch === '`') inTemplate = false;
      lineStart = (ch === '\n' || ch === '\r');
      i++;
      continue;
    }

    // Only strip // when it starts the line (ignoring leading whitespace) so regexes like /^\// are never truncated
    if (lineStart && ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      lineStart = false;
      out += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      lineStart = false;
      out += ch;
      i++;
      continue;
    }
    if (ch === '`') {
      inTemplate = true;
      lineStart = false;
      out += ch;
      i++;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      lineStart = true;
    } else if (ch !== ' ' && ch !== '\t') {
      lineStart = false;
    }

    out += ch;
    i++;
  }

  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

function assertValidJsSyntax(code, filePath) {
  const toCheck = code.startsWith('#!') ? code.slice(code.indexOf('\n') + 1) : code;
  // eslint-disable-next-line no-new
  new vm.Script(toCheck, { filename: filePath });
}

function xorEncodeToHex(str, keyBuf) {
  const src = Buffer.from(str, 'utf8');
  const out = Buffer.allocUnsafe(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = src[i] ^ keyBuf[i % keyBuf.length];
  }
  return out.toString('hex');
}

function protectExtendScriptFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const minified = stripCommentsAndMinify(raw);
  // Keep ES3 fast (<5ms load in AE) by minifying & stripping all comments/whitespace
  // without slow per-byte ES3 runtime loops that can stall After Effects startup.
  fs.writeFileSync(filePath, minified, 'utf8');
}

function protectNodeJsFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const minified = stripCommentsAndMinify(raw);
  const candidate = raw.startsWith('#!') ? (raw.split(/\r?\n/)[0] + '\n' + minified) : minified;
  try {
    assertValidJsSyntax(candidate, filePath);
    fs.writeFileSync(filePath, candidate, 'utf8');
  } catch (_err) {
    // Safety fallback: never emit syntactically broken JS into dist
    fs.writeFileSync(filePath, raw, 'utf8');
  }
}

function protectBrowserJsFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const minified = stripCommentsAndMinify(raw);
  try {
    assertValidJsSyntax(minified, filePath);
    fs.writeFileSync(filePath, minified, 'utf8');
  } catch (_err) {
    // Safety fallback: never emit syntactically broken JS into dist
    fs.writeFileSync(filePath, raw, 'utf8');
  }
}

function walkProtect(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkProtect(full);
    } else if (entry.name === '.debug' || entry.name.endsWith('.map')) {
      fs.unlinkSync(full);
    } else if (entry.name === 'musemotion.bundle.jsx') {
      protectExtendScriptFile(full);
    } else if (entry.name.endsWith('.js')) {
      if (full.includes(`${path.sep}cep-panel${path.sep}`)) {
        protectBrowserJsFile(full);
      } else {
        protectNodeJsFile(full);
      }
    }
  }
}

function hardenCepHtml(distCepDir) {
  const htmlPath = path.join(distCepDir, 'index.html');
  if (!fs.existsSync(htmlPath)) return;
  const html = fs.readFileSync(htmlPath, 'utf8');
  if (!html.includes('Content-Security-Policy')) {
    throw new Error('Security build failure: cep-panel/index.html is missing a Content-Security-Policy meta tag.');
  }
}

function protectDistDirectory(targetDir) {
  walkProtect(targetDir);
  if (fs.existsSync(path.join(targetDir, 'index.html'))) {
    hardenCepHtml(targetDir);
  } else if (fs.existsSync(path.join(targetDir, 'cep-panel', 'index.html'))) {
    hardenCepHtml(path.join(targetDir, 'cep-panel'));
  }
}

module.exports = {
  protectDistDirectory,
  stripCommentsAndMinify
};
