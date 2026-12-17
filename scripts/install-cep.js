'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { runBuild } = require('./build');

function getCepExtensionsRoots(platform = process.platform, env = process.env, homeDir = os.homedir()) {
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    const progFiles86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    return [
      path.join(appData, 'Adobe', 'CEP', 'extensions'),
      path.join(progFiles86, 'Common Files', 'Adobe', 'CEP', 'extensions')
    ];
  }
  if (platform === 'darwin') {
    return [
      path.join(homeDir, 'Library', 'Application Support', 'Adobe', 'CEP', 'extensions'),
      '/Library/Application Support/Adobe/CEP/extensions'
    ];
  }
  throw new Error(`Unsupported OS platform for Adobe After Effects CEP: ${platform}`);
}

function getCepExtensionTargetDir(platform = process.platform, env = process.env, homeDir = os.homedir()) {
  return path.join(getCepExtensionsRoots(platform, env, homeDir)[0], 'MuseMotion');
}

function cleanupPreviousVersions({ dryRun = false, platform = process.platform, env = process.env, homeDir = os.homedir() } = {}) {
  const roots = getCepExtensionsRoots(platform, env, homeDir);
  const removed = [];
  const legacyNames = ['musemotion', 'musemotion-for-after-effects', 'dev.musemotion.aftereffects'];

  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(root);
    } catch (_err) {
      continue;
    }
    for (const entry of entries) {
      const lower = entry.toLowerCase();
      if (legacyNames.some((prefix) => lower === prefix || lower.startsWith(prefix))) {
        const fullPath = path.join(root, entry);
        if (dryRun) {
          console.log(`[install-cep] [dry-run] Would remove previous version: ${fullPath}`);
          removed.push(fullPath);
        } else {
          try {
            fs.rmSync(fullPath, { recursive: true, force: true });
            console.log(`[install-cep] Removed previous version: ${fullPath}`);
            removed.push(fullPath);
          } catch (err) {
            console.warn(`[install-cep] Could not remove ${fullPath} (${err.message}); continuing.`);
          }
        }
      }
    }
  }
  return removed;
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

function installCepExtension({ dryRun = false, targetDirOverride = null, allowUnsignedDev = false } = {}) {
  const { distDir } = runBuild();
  const targetDir = targetDirOverride || getCepExtensionTargetDir();

  if (!targetDirOverride) {
    cleanupPreviousVersions({ dryRun });
  }

  if (dryRun) {
    console.log(`[install-cep] [dry-run] Would copy "${distDir}" -> "${targetDir}"`);
    if (allowUnsignedDev) {
      enablePlayerDebugMode({ dryRun: true });
    } else {
      console.log('[install-cep] [dry-run] Production safety: PlayerDebugMode is NOT modified (use signed .zxp or pass --dev-unsigned for local dev).');
    }
    return { distDir, targetDir, dryRun: true };
  }

  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.cpSync(distDir, targetDir, { recursive: true });
  console.log(`[install-cep] Installed protected CEP panel to: ${targetDir}`);

  if (allowUnsignedDev) {
    enablePlayerDebugMode({ dryRun: false });
  } else {
    console.log('[install-cep] Production mode: PlayerDebugMode was NOT enabled globally. Install the signed .zxp or re-run with --dev-unsigned for local development.');
  }
  return { distDir, targetDir, dryRun: false };
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  const allowUnsignedDev = process.argv.includes('--dev-unsigned');
  installCepExtension({ dryRun, allowUnsignedDev });
}

module.exports = {
  getCepExtensionsRoots,
  getCepExtensionTargetDir,
  cleanupPreviousVersions,
  enablePlayerDebugMode,
  installCepExtension
};
