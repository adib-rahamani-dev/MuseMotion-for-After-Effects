'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { runBuild } = require('./build');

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

function main() {
  const { distDir } = runBuild();
  const zipPath = path.join(DIST_DIR, `MuseMotion-CEP-v${pkg.version}.zip`);
  createZipArchive(distDir, zipPath);
  console.log('[package] Created unsigned CEP archive:', path.relative(ROOT, zipPath));

  const zxpSignCmd = process.env.ZXPSIGNCMD_PATH || 'ZXPSignCmd';
  const certPath = process.env.MUSEMOTION_ZXP_CERT || '';
  const certPass = process.env.MUSEMOTION_ZXP_PASSWORD || '';
  const zxpOut = path.join(DIST_DIR, `MuseMotion-for-After-Effects-v${pkg.version}.zxp`);

  const probe = spawnSync(zxpSignCmd, ['-help'], { stdio: 'ignore' });
  if (probe.error) {
    console.log('[package] ZXPSignCmd not found on PATH; skipping .zxp signing.');
    console.log('[package] To install without signing, copy dist/cep-panel into your Adobe CEP extensions directory and enable PlayerDebugMode.');
    console.log('[package] To sign a .zxp later, install Adobe ZXPSignCmd and set MUSEMOTION_ZXP_CERT + MUSEMOTION_ZXP_PASSWORD.');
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
