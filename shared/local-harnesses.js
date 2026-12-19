'use strict';

const path = require('node:path');

/**
 * Single source of truth for secret-free local MCP connection configs
 * and ready-to-paste Persian prompts for Antigravity, Claude Code, and Codex.
 */

function toForwardSlash(p) {
  return String(p || '').replace(/\\/g, '/');
}

function buildLocalHarnessSpecs(repoRoot) {
  const cliPath = path.join(repoRoot, 'mcp-server', 'src', 'cli.js');
  const cliSlash = toForwardSlash(cliPath);
  const rootSlash = toForwardSlash(repoRoot);

  const antigravityJson = JSON.stringify({
    mcpServers: {
      musemotion: {
        command: 'node',
        args: [cliSlash]
      }
    }
  }, null, 2);

  const claudeCmd = `claude mcp add musemotion -- node "${cliSlash}"`;
  const codexCmd = `codex mcp add musemotion -- node "${cliSlash}"`;
  const codexToml = [
    '[mcp_servers.musemotion]',
    'command = "node"',
    `args = ["${cliSlash}"]`
  ].join('\n');

  const commonVerifyRules = [
    'قوانین امنیتی و راستی‌آزمایی:',
    '- هیچ توکن یا محتوایی از فایل ~/.musemotion/config.json را نخوان، چاپ نکن و در چت یا لاگ ننویس (سرور MCP خودش به‌صورت لوکال توکن least-privilege را می‌خواند).',
    '- پس از افزودن سرور MCP، اگر ابزارهای musemotion هنوز بارگذاری نشده‌اند از من بخواه سشن/اپ را یک بار ریلود کنم، یا با تست مستقیم stdio بررسی کن.',
    '- برای تست اتصال فقط دستورهای خواندنی `get_bridge_status`، منبع `musemotion://status` و `get_project_info({})` را اجرا کن و هیچ تغییری در پروژهٔ افترافکت نده.',
    '- اگر Bridge محلی (127.0.0.1:47890) در دسترس نبود، فقط بگو فایل MuseMotion-Windows.bat (ویندوز) یا MuseMotion-macOS.command (مک) را اجرا کنم و پنل را در After Effects باز کنم.',
    '- نتیجه را به فارسی گزارش بده: وضعیت اتصال، تعداد ابزارهای MCP در دسترس، نسخهٔ After Effects و نام پروژهٔ باز.'
  ].join('\n');

  return {
    cliPath: cliSlash,
    harnesses: {
      antigravity: {
        id: 'antigravity',
        label: 'Google Antigravity',
        configPath: '~/.gemini/antigravity/mcp_config.json',
        snippet: antigravityJson,
        promptFa: [
          'سرور لوکال MCP پروژهٔ MuseMotion for After Effects را به تنظیمات Antigravity من اضافه کن و اتصالش را تست کن.',
          '',
          `مسیر پروژه: ${rootSlash}`,
          `مسیر سرور MCP (stdio): ${cliSlash}`,
          'نام سرور: musemotion',
          '',
          'در فایل تنظیمات `~/.gemini/antigravity/mcp_config.json` (بدون پاک کردن سرورهای قبلی)، این ورودی را زیر `mcpServers` اضافه کن:',
          '```json',
          antigravityJson,
          '```',
          '',
          'اگر می‌خواهی به‌صورت HTTP لوکال بررسی کنی، آدرس `http://127.0.0.1:47890/mcp` هم فعال است، ولی حالت پیشنهادی همان `stdio` بدون نیاز به کپی کردن توکن است.',
          '',
          commonVerifyRules
        ].join('\n')
      },
      claude_code: {
        id: 'claude_code',
        label: 'Claude Code',
        configPath: '~/.claude.json (یا دستور claude mcp add)',
        snippet: claudeCmd,
        promptFa: [
          'سرور لوکال MCP پروژهٔ MuseMotion for After Effects را به Claude Code من اضافه کن و اتصالش را تست کن.',
          '',
          `مسیر پروژه: ${rootSlash}`,
          `مسیر سرور MCP (stdio): ${cliSlash}`,
          '',
          'این دستور را اجرا کن تا سرور لوکال `musemotion` بدون نیاز به وارد کردن هیچ توکنی ثبت شود:',
          '```bash',
          claudeCmd,
          '```',
          'سپس با `claude mcp list` ثبت شدن آن را بررسی کن.',
          '',
          commonVerifyRules
        ].join('\n')
      },
      codex: {
        id: 'codex',
        label: 'OpenAI Codex',
        configPath: '~/.codex/config.toml (یا دستور codex mcp add)',
        snippet: codexToml,
        promptFa: [
          'سرور لوکال MCP پروژهٔ MuseMotion for After Effects را به OpenAI Codex من اضافه کن و اتصالش را تست کن.',
          '',
          `مسیر پروژه: ${rootSlash}`,
          `مسیر سرور MCP (stdio): ${cliSlash}`,
          '',
          'این دستور را اجرا کن:',
          '```bash',
          codexCmd,
          '```',
          'یا در فایل `~/.codex/config.toml` (بدون پاک کردن تنظیمات قبلی) این بخش را اضافه کن:',
          '```toml',
          codexToml,
          '```',
          '',
          commonVerifyRules
        ].join('\n')
      }
    }
  };
}

module.exports = {
  buildLocalHarnessSpecs,
  toForwardSlash
};
