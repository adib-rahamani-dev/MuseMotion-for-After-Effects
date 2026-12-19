'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const CURRENT_VERSION = '0.1.0';

function runExec(cmd, args, { cwd = REPO_ROOT, timeout = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = String(stdout || '').trim();
        err.stderr = String(stderr || '').trim();
        return reject(err);
      }
      resolve({
        stdout: String(stdout || '').trim(),
        stderr: String(stderr || '').trim()
      });
    });
  });
}

class AutoUpdater {
  constructor({ repoRoot = REPO_ROOT, logger = null } = {}) {
    this.repoRoot = repoRoot;
    this.logger = logger;
    this.isGitRepo = fs.existsSync(path.join(repoRoot, '.git'));
    this.updating = false;
  }

  async check() {
    if (this.isGitRepo) {
      try {
        const cur = await runExec('git', ['rev-parse', '--short', 'HEAD'], { cwd: this.repoRoot, timeout: 5000 });
        await runExec('git', ['fetch', '--quiet', 'origin', 'main'], { cwd: this.repoRoot, timeout: 15000 });
        const rem = await runExec('git', ['rev-parse', '--short', 'origin/main'], { cwd: this.repoRoot, timeout: 5000 });
        const behind = await runExec('git', ['rev-list', '--count', 'HEAD..origin/main'], { cwd: this.repoRoot, timeout: 5000 });
        const behindCount = parseInt(behind.stdout || '0', 10) || 0;
        let latestMessage = '';
        if (behindCount > 0) {
          try {
            const logOut = await runExec('git', ['log', '-1', '--pretty=%s', 'origin/main'], { cwd: this.repoRoot, timeout: 5000 });
            latestMessage = logOut.stdout;
          } catch (_e) {}
        }
        return {
          ok: true,
          mode: 'git',
          currentVersion: CURRENT_VERSION,
          currentCommit: cur.stdout,
          latestCommit: rem.stdout,
          behindCount,
          latestMessage,
          updateAvailable: behindCount > 0,
          canAutoApply: true
        };
      } catch (_gitErr) {
        // Offline or git remote unreachable; fall through gracefully
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      if (timer.unref) timer.unref();
      try {
        const r = await fetch('https://api.github.com/repos/adib-rahamani-dev/MuseMotion-for-After-Effects/releases/latest', {
          headers: { 'User-Agent': 'MuseMotion-Bridge' },
          signal: controller.signal
        });
        if (!r.ok) {
          return {
            ok: true,
            mode: this.isGitRepo ? 'git_offline' : 'release',
            currentVersion: CURRENT_VERSION,
            latestVersion: CURRENT_VERSION,
            updateAvailable: false,
            canAutoApply: this.isGitRepo
          };
        }
        const rel = await r.json();
        const tag = String(rel.tag_name || '').replace(/^v/i, '').trim() || CURRENT_VERSION;
        return {
          ok: true,
          mode: 'release',
          currentVersion: CURRENT_VERSION,
          latestVersion: tag,
          updateAvailable: tag !== CURRENT_VERSION,
          releaseUrl: rel.html_url || null,
          canAutoApply: this.isGitRepo
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (_e) {
      return {
        ok: true,
        mode: this.isGitRepo ? 'git_offline' : 'release',
        currentVersion: CURRENT_VERSION,
        latestVersion: CURRENT_VERSION,
        updateAvailable: false,
        offline: true,
        canAutoApply: this.isGitRepo
      };
    }
  }

  async apply() {
    if (this.updating) {
      return { ok: false, code: 'UPDATE_IN_PROGRESS', message: 'به‌روزرسانی در حال انجام است.' };
    }
    if (!this.isGitRepo) {
      return {
        ok: false,
        code: 'GIT_REPO_REQUIRED',
        message: 'این نسخه خارج از مخزن Git نصب شده است؛ لطفاً آخرین بسته را از GitHub دریافت کنید.'
      };
    }

    this.updating = true;
    try {
      const beforeSha = (await runExec('git', ['rev-parse', '--short', 'HEAD'], { cwd: this.repoRoot, timeout: 5000 })).stdout;
      await runExec('git', ['fetch', '--quiet', 'origin', 'main'], { cwd: this.repoRoot, timeout: 20000 });
      const pullOut = await runExec('git', ['pull', '--ff-only', 'origin', 'main'], { cwd: this.repoRoot, timeout: 45000 });
      const afterSha = (await runExec('git', ['rev-parse', '--short', 'HEAD'], { cwd: this.repoRoot, timeout: 5000 })).stdout;

      // Rebuild & reinstall protected CEP extension cleanly (never touches ~/.musemotion/config.json)
      await runExec(process.execPath, [path.join(this.repoRoot, 'scripts', 'build.js')], { cwd: this.repoRoot, timeout: 45000 });
      await runExec(process.execPath, [path.join(this.repoRoot, 'scripts', 'install-cep.js')], { cwd: this.repoRoot, timeout: 45000 });

      if (this.logger) {
        this.logger.info('auto_update_applied', { beforeSha, afterSha });
      }
      return {
        ok: true,
        updated: beforeSha !== afterSha,
        beforeCommit: beforeSha,
        afterCommit: afterSha,
        summary: beforeSha !== afterSha
          ? `با موفقیت به نسخه ${afterSha} به‌روزرسانی و نصب شد.`
          : `نسخه فعلی (${afterSha}) به‌روز است و دوباره نصب شد.`,
        detail: pullOut.stdout.slice(0, 400)
      };
    } catch (err) {
      if (this.logger) {
        this.logger.warn('auto_update_failed', { message: err.message });
      }
      return {
        ok: false,
        code: 'UPDATE_FAILED',
        message: 'به‌روزرسانی خودکار ناموفق بود: ' + (err.stderr || err.message || 'خطای نامشخص').slice(0, 220)
      };
    } finally {
      this.updating = false;
    }
  }
}

module.exports = { AutoUpdater, CURRENT_VERSION };
