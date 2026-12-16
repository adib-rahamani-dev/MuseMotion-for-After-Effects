# MuseMotion for After Effects

**MuseMotion** یک پل امن، ماژولار و قابل توسعه برای اتصال **دستیارهای هوش مصنوعی خارجی** (از طریق `MCP` و `REST API`) به **Adobe After Effects** است.

دستیار هوش مصنوعی می‌تواند ساختار پروژه، کامپ‌ها، لایه‌ها، متن‌ها، فونت‌ها، افکت‌ها و فریم فعلی را بخواند و عملیات طراحی و موشن گرافیک را با **پیش‌نمایش (`Dry Run`)**، **گروه Undo یکپارچه**، **تأیید کاربر** و **توقف اضطراری (`Emergency Stop`)** اجرا کند.

---

## معماری سیستم

```text
+-----------------------+      JSON-RPC (stdio)      +------------------------+
|  External AI Client   | <------------------------> |   MuseMotion MCP       |
| (Claude / Cursor / …) |                            |   mcp-server/src/      |
+-----------------------+                            +-----------+------------+
                                                                 |
                                                       REST API (HTTPS/HTTP)
                                                       + X-MuseMotion-Token
                                                                 v
+-----------------------+      WebSocket (/ws/panel) +------------------------+
|  After Effects CEP    | <------------------------> |   Local Node Bridge    |
|  cep-panel/           |                            |   local-bridge/src/    |
|  - Dark Black/Orange  |                            |   - Allowlist & Schema |
|  - Approval Queue     |                            |   - Queue & Idempotency|
|  - Pause/Resume/Stop  |                            |   - Frame Store        |
+-----------+-----------+                            +------------------------+
            |
     CSInterface.evalScript (via host-adapter.js)
            v
+-----------------------+
| ExtendScript Executor |
| extendscript/         |
| - ES3 Modular JSX     |
| - Dry Run & UndoGroup |
| - Locked Layer Guard  |
+-----------------------+
```

---

## ساختار پوشه‌ها

- `cep-panel/` — پنل `CEP` برای `After Effects` (رابط تیره مشکی/نارنجی، پشتیبانی `RTL` فارسی، کنترل‌های اتصال/توقف/تأیید و لایه انتزاعی `host-adapter.js` آماده مهاجرت به `UXP`)
- `extendscript/` — موتور `ExtendScript` خالص `ES3` شامل ۳۹ ابزار مجاز، ۵ دامنه اجرا، `beginUndoGroup`/`endUndoGroup` و گزارش‌دهی خطا
- `local-bridge/` — سرویس سبک `Node.js` (بدون وابستگی `npm` خارجی!) شامل `REST API`، سرور `WebSocket` (`RFC 6455`)، صف دستورها، `Idempotency`، کنترل دسترسی و مدیریت فریم‌های موقت
- `mcp-server/` — سرور استاندارد `MCP` روی `stdio` برای اتصال مستقیم دستیارهای هوش مصنوعی (شامل ارسال تصویر `PNG` فریم به مدل‌های چندوجهی)
- `scripts/` — اسکریپت‌های `build`، بسته‌بندی (`zip` / `zxp`) و بررسی سازگاری `ES3` و نحو جاوااسکریپت
- `examples/` — فایل‌های نمونه تنظیمات (بدون توکن واقعی) و نمونه دستورهای `API` و `MCP`
- `docs/` — راهنمای کامل نصب، امنیت، `API/MCP`، محدودیت‌های صادقانه و مهاجرت `UXP`
- `tests/` — مجموعه تست‌های خودکار پذیرش

---

## شروع سریع (تمام‌خودکار با یک دستور)

```bash
# راه‌اندازی کامل خودکار: ساخت باندل، نصب پنل در After Effects، فعال‌سازی PlayerDebugMode،
# تولید توکن امن در ~/.musemotion/config.json، ساخت فایل آماده MCP و اجرای فوری Bridge
npm run setup:start
```

یا اگر می‌خواهید هر مرحله را جداگانه اجرا کنید:

```bash
# ۱. بررسی نحو و ساخت باندل ExtendScript + پوشه آماده CEP
npm run check
npm run build

# ۲. نصب خودکار پنل CEP و فعال‌سازی PlayerDebugMode در Windows / macOS
npm run install:cep

# ۳. تولید توکن امن و فایل آماده MCP در ~/.musemotion/
npm run setup

# ۴. اجرای Local Bridge
npm start

# ۵. اجرای تست‌های خودکار
npm test
```

پس از باز کردن پنل `MuseMotion AI Bridge` در `After Effects`، توکن و آدرس محلی به‌صورت خودکار از `~/.musemotion/config.json` خوانده شده و پنل خودکار به `Bridge` متصل می‌شود.

برای راهنمای کامل نصب در `Windows` و `macOS`:
- [راهنمای نصب (Windows و macOS)](docs/INSTALLATION.md)
- [امنیت، سطوح دسترسی و تونل امن](docs/SECURITY_AND_REMOTE_ACCESS.md)
- [مستندات API، ابزارها و MCP](docs/API_AND_MCP.md)
- [محدودیت‌های API و مهاجرت UXP](docs/LIMITATIONS_AND_UXP_MIGRATION.md)

---

## امنیت

- در نسخه اول اجرای `ExtendScript` دلخواه ممنوع است و تمام ورودی‌ها با اسکیمای سخت‌گیرانه اعتبارسنجی می‌شوند.
- توکن‌ها با `crypto.timingSafeEqual` بررسی می‌شوند، از لاگ‌ها حذف می‌گردند و هیچ توکنی در کد یا مخزن قرار نمی‌گیرد.
- عملیات حساس نیازمند تأیید دستی کاربر داخل پنل `After Effects` هستند و دکمه `Emergency Stop` بلافاصله صف را لغو و مسدود می‌کند.
