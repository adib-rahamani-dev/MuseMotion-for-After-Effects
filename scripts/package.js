'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const { runBuild } = require('./build');
const { protectDistDirectory } = require('./protect');

const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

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

  for (const folder of ['shared', 'cep-panel', 'extendscript', 'local-bridge', 'desktop-companion', 'mcp-server', 'scripts']) {
    if (fs.existsSync(path.join(ROOT, folder))) {
      copyFiltered(path.join(ROOT, folder), path.join(stageDir, folder));
    }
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

function generateSbom(outPath) {
  const relayPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel-relay', 'package.json'), 'utf8'));
  const compPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop-companion', 'package.json'), 'utf8'));
  const sbom = {
    bomFormat: 'CycloneDX',
    specVersion: '1.5',
    version: 1,
    metadata: {
      timestamp: new Date().toISOString(),
      component: { name: pkg.name, version: pkg.version, type: 'application', license: pkg.license }
    },
    components: [
      { name: 'musemotion-local-bridge', version: pkg.version, type: 'library', dependencies: [] },
      { name: 'musemotion-vercel-relay', version: relayPkg.version, type: 'application', dependencies: Object.keys(relayPkg.dependencies || {}) },
      { name: 'musemotion-desktop-companion', version: compPkg.version, type: 'application', devDependencies: compPkg.devDependencies || {} }
    ]
  };
  fs.writeFileSync(outPath, JSON.stringify(sbom, null, 2), 'utf8');
}

function main() {
  const { distDir } = runBuild();
  const artifacts = [];

  const cepZipPath = path.join(DIST_DIR, `MuseMotion-CEP-v${pkg.version}.zip`);
  createZipArchive(distDir, cepZipPath);
  artifacts.push(cepZipPath);
  console.log('[package] Created unsigned CEP archive:', path.relative(ROOT, cepZipPath));

  const winZip = stageOsBundle('Windows', 'MuseMotion-Windows.bat');
  artifacts.push(winZip);
  console.log('[package] Created Windows bundle:', path.relative(ROOT, winZip));

  const macZip = stageOsBundle('macOS', 'MuseMotion-macOS.command');
  artifacts.push(macZip);
  console.log('[package] Created macOS bundle:', path.relative(ROOT, macZip));

  const zxpSignCmd = process.env.ZXPSIGNCMD_PATH || 'ZXPSignCmd';
  const certPath = process.env.MUSEMOTION_ZXP_CERT || '';
  const certPass = process.env.MUSEMOTION_ZXP_PASSWORD || '';
  const zxpOut = path.join(DIST_DIR, `MuseMotion-for-After-Effects-v${pkg.version}.zxp`);

  const probe = spawnSync(zxpSignCmd, ['-help'], { stdio: 'ignore' });
  if (!probe.error && certPath && fs.existsSync(certPath) && certPass) {
    if (fs.existsSync(zxpOut)) fs.unlinkSync(zxpOut);
    execFileSync(
      zxpSignCmd,
      ['-sign', distDir, zxpOut, certPath, certPass, '-tsa', 'https://timestamp.digicert.com'],
      { stdio: 'inherit' }
    );
    artifacts.push(zxpOut);
    console.log('[package] Created signed ZXP package:', path.relative(ROOT, zxpOut));
  } else {
    console.log('[package] ZXPSignCmd or signing certificate not configured; skipped .zxp signing.');
  }

  const sbomPath = path.join(DIST_DIR, 'sbom.json');
  generateSbom(sbomPath);
  artifacts.push(sbomPath);

  const sumsPath = path.join(DIST_DIR, 'SHA256SUMS.txt');
  const lines = artifacts.map((f) => `${sha256File(f)}  ${path.basename(f)}`);
  fs.writeFileSync(sumsPath, lines.join('\n') + '\n', 'utf8');
  console.log('[package] Wrote SHA-256 checksums and SBOM:', path.relative(ROOT, sumsPath));
}

main();
