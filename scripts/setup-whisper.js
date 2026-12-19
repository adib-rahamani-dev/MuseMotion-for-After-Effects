#!/usr/bin/env node
'use strict';

/**
 * MuseMotion Local Whisper Setup Helper
 * Usage:
 *   node scripts/setup-whisper.js           -> Check Python / pip / Whisper status
 *   node scripts/setup-whisper.js --install -> Install openai-whisper locally (no API key needed!)
 */

const { execFileSync } = require('node:child_process');

function hasBin(bin, args = ['--version']) {
  try {
    execFileSync(bin, args, { stdio: 'ignore', timeout: 5000, windowsHide: true });
    return true;
  } catch (_e) {
    return false;
  }
}

function main() {
  const doInstall = process.argv.includes('--install');
  const pythonBin = hasBin('python') ? 'python' : (hasBin('python3') ? 'python3' : null);
  const whisperReady = hasBin('whisper', ['--help']);
  const fasterReady = hasBin('faster-whisper', ['--help']);
  const ffmpegReady = hasBin('ffmpeg', ['-version']);

  console.log('=== MuseMotion Local Whisper Status ===');
  console.log(`Python:          ${pythonBin ? `ready (${pythonBin})` : 'NOT FOUND'}`);
  console.log(`FFmpeg:          ${ffmpegReady ? 'ready' : 'NOT FOUND (recommended for WebM/MP3 decoding)'}`);
  console.log(`whisper CLI:     ${whisperReady ? 'ready' : 'not installed'}`);
  console.log(`faster-whisper:  ${fasterReady ? 'ready' : 'not installed'}`);

  if (whisperReady || fasterReady) {
    console.log('\n[OK] Local Whisper is ready! Restart MuseMotion Bridge to pick it up automatically.');
    return;
  }

  if (!doInstall) {
    console.log('\nTo install local Whisper automatically (free, offline, Persian-ready), run:');
    console.log('  node scripts/setup-whisper.js --install');
    return;
  }

  if (!pythonBin) {
    console.error('\n[ERROR] Python is required to install openai-whisper. Please install Python 3.10+ first.');
    process.exit(1);
  }

  console.log('\n[install] Installing openai-whisper via pip...');
  execFileSync(pythonBin, ['-m', 'pip', 'install', '--upgrade', 'openai-whisper'], { stdio: 'inherit' });
  console.log('\n[OK] Installed! Restart MuseMotion Bridge and voice typing will use local Whisper automatically.');
}

main();
