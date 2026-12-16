'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function stripCommentsAndMinify(code) {
  // Safely strip /* ... */ and // ... comments outside string literals
  let out = '';
  let i = 0;
  const len = code.length;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        out += ch;
      }
      i++;
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
      } else {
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
      i++;
      continue;
    }

    if (ch === '/' && next === '/') {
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
      out += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '`') {
      inTemplate = true;
      out += ch;
      i++;
      continue;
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
  // Keep CLI shebangs intact if present
  if (raw.startsWith('#!')) {
    const firstLine = raw.split(/\r?\n/)[0];
    fs.writeFileSync(filePath, firstLine + '\n' + minified, 'utf8');
    return;
  }
  fs.writeFileSync(filePath, minified, 'utf8');
}

function protectBrowserJsFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const minified = stripCommentsAndMinify(raw);
  fs.writeFileSync(filePath, minified, 'utf8');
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
  let html = fs.readFileSync(htmlPath, 'utf8');
  const guardScript =
    '<script>(function(){' +
    'document.addEventListener("keydown",function(e){' +
    'if(e.key==="F12"||(e.ctrlKey&&e.shiftKey&&(e.key==="I"||e.key==="J"||e.key==="C"))){e.preventDefault();}' +
    '});' +
    'document.addEventListener("contextmenu",function(e){' +
    'if(!e.target||!e.target.closest||!e.target.closest("#avatarFrameBtn")){e.preventDefault();}' +
    '});' +
    '})();</script>';
  if (!html.includes('e.key==="F12"')) {
    html = html.replace('</body>', guardScript + '\n</body>');
    fs.writeFileSync(htmlPath, html, 'utf8');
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
