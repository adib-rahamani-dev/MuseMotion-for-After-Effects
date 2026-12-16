'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { runBuild } = require('./build');

function getCepExtensionTargetDir(platform = process.platform, env = process.env, homeDir = os.homedir()) {
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    return path.join(appData, 'Adobe', 'CEP', 'extensions', 'MuseMotion');
  }
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'Adobe', 'CEP', 'extensions', 'MuseMotion');
  }
  throw new Error(`Unsupported OS platform for Adobe After Effects CEP: ${platform}`);
}

function enablePlayerDebugMode({ dryRun = false, platform = process.platform } = {}) {
  const csxsVersions = ['9', '10', '11', '12'];
  if (dryRun) {
    console.log(`[install-cep] [dry-run] Would enable PlayerDebugMode for CSXS ${csxsVersions.join(', ')} on ${platform}`);
    return;
  }

  if (platform === 'win32') {
    const psLines = csxsVersions.map((v) =>
      `$p='HKCU:\\Software\\Adobe\\CSXS.${v}'; if(!(Test-Path $p)){New-Item -Path $p -Force|Out-Null}; New-ItemProperty -Path $p -Name 'PlayerDebugMode' -Value '1' -PropertyType String -Force|Out-Null`
    ).join('; ');
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psLines], { stdio: 'inherit' });
    console.log('[install-cep] Enabled PlayerDebugMode in Windows Registry (CSXS 9-12).');
  } else if (platform === 'darwin') {
    for (const v of csxsVersions) {
      execFileSync('defaults', ['write', `com.adobe.CSXS.${v}`, 'PlayerDebugMode', '1'], { stdio: 'inherit' });
    }
    console.log('[install-cep] Enabled PlayerDebugMode via macOS defaults (CSXS 9-12).');
  }
}

function installCepExtension({ dryRun = false, targetDirOverride = null } = {}) {
  const { distDir } = runBuild();
  const targetDir = targetDirOverride || getCepExtensionTargetDir();

  if (dryRun) {
    console.log(`[install-cep] [dry-run] Would copy "${distDir}" -> "${targetDir}"`);
    enablePlayerDebugMode({ dryRun: true });
    return { distDir, targetDir, dryRun: true };
  }

  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.cpSync(distDir, targetDir, { recursive: true });
  console.log(`[install-cep] Installed CEP panel to: ${targetDir}`);

  enablePlayerDebugMode({ dryRun: false });
  return { distDir, targetDir, dryRun: false };
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  installCepExtension({ dryRun });
}

module.exports = {
  getCepExtensionTargetDir,
  enablePlayerDebugMode,
  installCepExtension
};
