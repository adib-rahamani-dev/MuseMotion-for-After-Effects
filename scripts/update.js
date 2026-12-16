'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { installCepExtension } = require('./install-cep');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_BRANCH = 'main';

function runGit(args, { timeoutMs = 8000 } = {}) {
  return spawnSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

function hasGitRepo() {
  return fs.existsSync(path.join(ROOT, '.git'));
}

function checkAndApplyUpdate({
  branch = DEFAULT_BRANCH,
  dryRun = false,
  reinstallCep = true,
  quiet = false
} = {}) {
  const log = (...args) => {
    if (!quiet || dryRun) console.log(...args);
  };

  if (!hasGitRepo()) {
    log('[update] Standalone bundle detected (no .git directory). Skipping git auto-update.');
    log('[update] Tip: Clone the repository with git to enable 1-click GitHub auto-updates.');
    return { updated: false, reason: 'no_git_repo' };
  }

  const probe = runGit(['--version']);
  if (probe.error || probe.status !== 0) {
    log('[update] git is not installed; skipping auto-update.');
    return { updated: false, reason: 'git_unavailable' };
  }

  log(`[update] Checking GitHub (origin/${branch}) for updates...`);
  const fetchRes = runGit(['fetch', 'origin', branch], { timeoutMs: 10000 });
  if (fetchRes.status !== 0) {
    const errMsg = (fetchRes.stderr || '').trim() || 'network/auth error';
    log(`[update] Could not reach origin/${branch} (${errMsg}). Continuing with local version.`);
    return { updated: false, reason: 'fetch_failed', error: errMsg };
  }

  const localRev = runGit(['rev-parse', 'HEAD']);
  const remoteRev = runGit(['rev-parse', `origin/${branch}`]);
  if (localRev.status !== 0 || remoteRev.status !== 0) {
    return { updated: false, reason: 'rev_parse_failed' };
  }

  const localSha = localRev.stdout.trim();
  const remoteSha = remoteRev.stdout.trim();
  if (localSha === remoteSha) {
    log(`[update] Already up to date (${localSha.slice(0, 7)}).`);
    return { updated: false, reason: 'up_to_date', sha: localSha };
  }

  if (dryRun) {
    log(`[update] [dry-run] Update available: ${localSha.slice(0, 7)} -> ${remoteSha.slice(0, 7)}`);
    return { updated: false, updateAvailable: true, dryRun: true, localSha, remoteSha };
  }

  // Ensure working tree is clean before fast-forward pull
  const dirty = runGit(['status', '--porcelain']);
  if (dirty.stdout && dirty.stdout.trim().length > 0) {
    console.warn('[update] Local uncommitted changes detected; skipping auto-pull to avoid overwriting local edits.');
    return { updated: false, reason: 'dirty_working_tree', localSha, remoteSha };
  }

  console.log(`[update] Updating MuseMotion: ${localSha.slice(0, 7)} -> ${remoteSha.slice(0, 7)}...`);
  const pullRes = runGit(['pull', '--ff-only', 'origin', branch], { timeoutMs: 15000 });
  if (pullRes.status !== 0) {
    const pullErr = (pullRes.stderr || '').trim();
    console.warn(`[update] Fast-forward pull failed (${pullErr}). Continuing with local version.`);
    return { updated: false, reason: 'pull_failed', error: pullErr };
  }

  if (reinstallCep) {
    try {
      installCepExtension({ dryRun: false });
    } catch (err) {
      console.warn('[update] Updated code, but CEP reinstall failed:', err.message);
    }
  }

  console.log(`[update] Successfully updated to ${remoteSha.slice(0, 7)}.`);
  return { updated: true, previousSha: localSha, newSha: remoteSha };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  checkAndApplyUpdate({
    dryRun: args.includes('--dry-run'),
    quiet: args.includes('--quiet'),
    reinstallCep: !args.includes('--no-cep')
  });
}

module.exports = {
  checkAndApplyUpdate,
  hasGitRepo
};
