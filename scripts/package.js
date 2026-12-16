'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { runBuild } = require('./build');
const { protectDistDirectory } = require('./protect');

const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function createZipArchive(sourceDir, outZip) {
  if (fs.existsSync(outZip)) fs.unlinkSync(outZip);
  if (process.platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path "${sourceDir}\\*" -DestinationPath "${outZip}" -Force`
      ],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('zip', ['-r', outZip, '.'], { cwd: sourceDir, stdio: 'inherit' });
  }
}

function copyFiltered(src, dest, excludeNames = new Set(['logs', 'tmp', 'config.local.json', 'node_modules', '.git'])) {
  const name = path.basename(src);
  if (excludeNames.has(name)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyFiltered(path.join(src, entry), path.join(dest, entry), excludeNames);
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function stageOsBundle(osName, launcherFile) {
  const stageDir = path.join(DIST_DIR, `stage-${osName}`);
  if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  for (const folder of ['cep-panel', 'extendscript', 'local-bridge', 'mcp-server', 'scripts']) {
    copyFiltered(path.join(ROOT, folder), path.join(stageDir, folder));
  }
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(stageDir, 'package.json'));
  fs.copyFileSync(path.join(ROOT, 'README.md'), path.join(stageDir, 'README.md'));
  fs.copyFileSync(path.join(ROOT, launcherFile), path.join(stageDir, launcherFile));

  protectDistDirectory(stageDir);

  const outZip = path.join(DIST_DIR, `MuseMotion-${osName}-v${pkg.version}.zip`);
  createZipArchive(stageDir, outZip);
  fs.rmSync(stageDir, { recursive: true, force: true });
  return outZip;
}

function main() {
  const { distDir } = runBuild();
  const cepZipPath = path.join(DIST_DIR, `MuseMotion-CEP-v${pkg.version}.zip`);
  createZipArchive(distDir, cepZipPath);
  console.log('[package] Created unsigned CEP archive:', path.relative(ROOT, cepZipPath));

  const winZip = stageOsBundle('Windows', 'MuseMotion-Windows.bat');
  console.log('[package] Created Windows 1-click bundle:', path.relative(ROOT, winZip));

  const macZip = stageOsBundle('macOS', 'MuseMotion-macOS.command');
  console.log('[package] Created macOS 1-click bundle:', path.relative(ROOT, macZip));

  const zxpSignCmd = process.env.ZXPSIGNCMD_PATH || 'ZXPSignCmd';
  const certPath = process.env.MUSEMOTION_ZXP_CERT || '';
  const certPass = process.env.MUSEMOTION_ZXP_PASSWORD || '';
  const zxpOut = path.join(DIST_DIR, `MuseMotion-for-After-Effects-v${pkg.version}.zxp`);

  const probe = spawnSync(zxpSignCmd, ['-help'], { stdio: 'ignore' });
  if (probe.error) {
    console.log('[package] ZXPSignCmd not found on PATH; skipping .zxp signing.');
    return;
  }

  if (!certPath || !fs.existsSync(certPath) || !certPass) {
    console.log('[package] ZXPSignCmd found, but MUSEMOTION_ZXP_CERT / MUSEMOTION_ZXP_PASSWORD not set; skipping .zxp signing.');
    return;
  }

  if (fs.existsSync(zxpOut)) fs.unlinkSync(zxpOut);
  execFileSync(
    zxpSignCmd,
    ['-sign', distDir, zxpOut, certPath, certPass, '-tsa', 'http://timestamp.digicert.com'],
    { stdio: 'inherit' }
  );
  console.log('[package] Created signed ZXP package:', path.relative(ROOT, zxpOut));
}

main();
