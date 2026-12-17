'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execSync, spawn } = require('node:child_process');
const { runAutoSetup } = require('./setup');

const ROOT = path.resolve(__dirname, '..');
const HOME = os.homedir();
const MUSE_DIR = path.join(HOME, '.musemotion');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function installWindowsBackground() {
  ensureDir(MUSE_DIR);
  const nodeExe = process.execPath;
  const bridgeCli = path.join(ROOT, 'local-bridge', 'src', 'cli.js');
  const companionCli = path.join(ROOT, 'desktop-companion', 'src', 'cli.js');
  const vbsPath = path.join(MUSE_DIR, 'MuseMotion-Background.vbs');
  const startupDir = path.join(
    process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    'Startup'
  );
  const startupVbs = path.join(startupDir, 'MuseMotion-Background.vbs');

  // Kill any prior background MuseMotion bridge/companion node process
  try {
    execSync(
      'powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name = \'node.exe\'\\" | Where-Object { $_.CommandLine -like \'*MuseMotion*local-bridge*\' -or $_.CommandLine -like \'*MuseMotion*desktop-companion*\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"',
      { stdio: 'ignore' }
    );
  } catch (_err) {}

  const lines = [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.CurrentDirectory = "${ROOT.replace(/"/g, '""')}"`,
    `WshShell.Run """${nodeExe.replace(/"/g, '""')}"" ""${bridgeCli.replace(/"/g, '""')}""", 0, False`
  ];
  if (fs.existsSync(companionCli)) {
    lines.push(
      `WshShell.Run """${nodeExe.replace(/"/g, '""')}"" ""${companionCli.replace(/"/g, '""')}""", 0, False`
    );
  }

  const vbsContent = lines.join('\r\n') + '\r\n';
  fs.writeFileSync(vbsPath, vbsContent, 'utf8');

  ensureDir(startupDir);
  fs.writeFileSync(startupVbs, vbsContent, 'utf8');

  // Write a clean stop helper
  const stopBat = path.join(MUSE_DIR, 'Stop-MuseMotion.bat');
  fs.writeFileSync(
    stopBat,
    [
      '@echo off',
      'powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name = \'node.exe\'\\" | Where-Object { $_.CommandLine -like \'*MuseMotion*local-bridge*\' -or $_.CommandLine -like \'*MuseMotion*desktop-companion*\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"',
      'echo MuseMotion background service stopped.'
    ].join('\r\n'),
    'utf8'
  );

  // Launch silently right now with zero console window
  const child = spawn('wscript.exe', ['//B', '//NoLogo', vbsPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();

  return { vbsPath, startupVbs, stopBat };
}

function installMacBackground() {
  ensureDir(MUSE_DIR);
  const nodeExe = process.execPath;
  const bridgeCli = path.join(ROOT, 'local-bridge', 'src', 'cli.js');
  const launchAgentsDir = path.join(HOME, 'Library', 'LaunchAgents');
  ensureDir(launchAgentsDir);
  const plistPath = path.join(launchAgentsDir, 'com.musemotion.bridge.plist');
  const logOut = path.join(MUSE_DIR, 'bridge-stdout.log');
  const logErr = path.join(MUSE_DIR, 'bridge-stderr.log');

  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.musemotion.bridge</string>
  <key>ProgramArguments</key>
  <array>
    <string>${nodeExe}</string>
    <string>${bridgeCli}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${ROOT}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${logOut}</string>
  <key>StandardErrorPath</key>
  <string>${logErr}</string>
</dict>
</plist>
`;
  fs.writeFileSync(plistPath, plist, 'utf8');

  try { execSync(`launchctl unload "${plistPath}"`, { stdio: 'ignore' }); } catch (_e) {}
  execSync(`launchctl load -w "${plistPath}"`, { stdio: 'ignore' });

  return { plistPath };
}

function main() {
  const devUnsigned = process.argv.includes('--dev-unsigned') || true;
  runAutoSetup({ devUnsigned, start: false });

  if (process.platform === 'win32') {
    const info = installWindowsBackground();
    console.log('[install-bg] Windows silent background service started & registered for auto-startup.');
    console.log(`[install-bg] Startup script: ${info.startupVbs}`);
    console.log('[install-bg] No console window will remain open.');
  } else if (process.platform === 'darwin') {
    const info = installMacBackground();
    console.log('[install-bg] macOS LaunchAgent loaded & registered for auto-startup.');
    console.log(`[install-bg] Plist: ${info.plistPath}`);
  } else {
    console.log('[install-bg] Background installer currently targets Windows and macOS.');
  }
}

if (require.main === module) {
  main();
}

module.exports = { installWindowsBackground, installMacBackground };
