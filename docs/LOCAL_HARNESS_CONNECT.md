# راهنمای اتصال لوکال `MuseMotion` به `Antigravity`، `Claude Code` و `Codex`

سرور `stdio MCP` پروژهٔ `MuseMotion` به‌صورت خودکار توکن کمترین‌دسترسی (`remote_agent`) را از فایل محلی `~/.musemotion/config.json` می‌خواند؛ بنابراین **نیازی نیست هیچ توکنی را در چت، فایل کانفیگ یا پرامپت کپی کنید**.

## پیش‌نیاز
1. فایل `MuseMotion-Windows.bat` (در ویندوز) یا `MuseMotion-macOS.command` (در مک) را اجرا کرده باشید تا `local-bridge` روی `127.0.0.1:47890` فعال باشد.
2. `Adobe After Effects` و پنل `Window > Extensions > MuseMotion AI Bridge` باز باشد.
3. از داخل پنل `MuseMotion` (بخش **تنظیمات ← اتصال لوکال**) می‌توانید پرامپت آماده را با یک کلیک کپی کنید، یا از پرامپت‌های زیر استفاده کنید.

*(مسیر پیش‌فرض در سیستم توسعه: `C:/laragon/www/MuseMotion/mcp-server/src/cli.js` — اگر پروژه را در مسیر دیگری نصب کرده‌اید، از دکمهٔ کپی داخل پنل یا فایل‌های `~/.musemotion/local-connect-prompt-*.txt` استفاده کنید).*

---

## ۱. اتصال لوکال به `Google Antigravity`

**فایل تنظیمات:** `~/.gemini/antigravity/mcp_config.json`

```json
{
  "mcpServers": {
    "musemotion": {
      "command": "node",
      "args": ["<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"]
    }
  }
}
```

**پرامپت آماده برای دادن به `Antigravity`:**
```text
سرور لوکال MCP پروژهٔ MuseMotion for After Effects را به تنظیمات Antigravity من در `~/.gemini/antigravity/mcp_config.json` اضافه کن (بدون پاک کردن سرورهای قبلی):
- نام سرور: musemotion
- نوع: stdio
- command: "node"
- args: ["<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"]
هیچ توکنی را از `~/.musemotion/config.json` نخوان و چاپ نکن؛ سرور MCP خودش به‌صورت لوکال احراز هویت می‌کند.
بعد از افزودن، فقط ابزارهای خواندنی `get_bridge_status`، منبع `musemotion://status` و `get_project_info({})` را تست کن و نتیجه را به فارسی گزارش بده.
```

---

## ۲. اتصال لوکال به `Claude Code`

**دستور مستقیم:**
```bash
claude mcp add musemotion -- node "<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"
```

**پرامپت آماده برای دادن به `Claude Code`:**
```text
سرور لوکال MCP پروژهٔ MuseMotion for After Effects را با دستور زیر به Claude Code اضافه کن:
claude mcp add musemotion -- node "<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"
هیچ توکنی را از `~/.musemotion/config.json` نخوان و چاپ نکن؛ سرور MCP خودش به‌صورت لوکال متصل می‌شود.
سپس با `claude mcp list` ثبت شدن آن را بررسی کن و با دستورهای خواندنی `get_bridge_status` و `get_project_info({})` اتصال را تست کرده و نتیجه را به فارسی گزارش بده.
```

---

## ۳. اتصال لوکال به `OpenAI Codex`

**دستور مستقیم:**
```bash
codex mcp add musemotion -- node "<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"
```

**یا در `~/.codex/config.toml`:**
```toml
[mcp_servers.musemotion]
command = "node"
args = ["<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"]
```

**پرامپت آماده برای دادن به `Codex`:**
```text
سرور لوکال MCP پروژهٔ MuseMotion for After Effects را به OpenAI Codex من اضافه کن:
codex mcp add musemotion -- node "<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"
(یا در `~/.codex/config.toml` بدون پاک کردن تنظیمات قبلی بخش `[mcp_servers.musemotion]` را اضافه کن).
هیچ توکنی را از `~/.musemotion/config.json` نخوان و چاپ نکن.
بعد از ثبت، فقط دستورهای خواندنی `get_bridge_status` و `get_project_info({})` را تست کن و نتیجه را به فارسی گزارش بده.
```
