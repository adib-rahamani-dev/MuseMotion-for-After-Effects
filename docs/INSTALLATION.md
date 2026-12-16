# راهنمای نصب و راه‌اندازی `MuseMotion for After Effects` (`Windows` و `macOS`)

این راهنما مراحل کامل ساخت، نصب پنل `CEP` داخل `Adobe After Effects`، راه‌اندازی `Local Bridge` و اتصال دستیار هوش مصنوعی از طریق `MCP` را توضیح می‌دهد.

---

## نصب سریع تمام‌خودکار (توصیه‌شده)

اگر می‌خواهید همه مراحل به‌صورت خودکار انجام شود، تنها دستور زیر را اجرا کنید:

```bash
npm run setup:start
```

این دستور به‌صورت خودکار:
۱. باندل `ExtendScript` و پوشه `dist/cep-panel` را می‌سازد.
۲. پنل را در مسیر `CEP` سیستم (`Windows` یا `macOS`) نصب می‌کند و `PlayerDebugMode` را برای `CSXS 9-12` فعال می‌کند.
۳. در صورت نبود توکن، یک توکن امن در `~/.musemotion/config.json` می‌سازد و فایل آماده کلاینت `MCP` را در `~/.musemotion/mcp-client-config.json` تولید می‌کند.
۴. سرویس `Local Bridge` را اجرا می‌کند؛ کافی است پنل `MuseMotion AI Bridge` را در `After Effects` باز کنید تا به‌طور خودکار متصل شود.

---

## پیش‌نیازها

- نسخه `Node.js 18` یا جدیدتر (پروژه بدون وابستگی `npm` خارجی اجرا می‌شود).
- `Adobe After Effects` نسخه `CC 2018` تا نسخه‌های فعلی (`2024` / `2025` / `2026+`) روی `Windows` یا `macOS`.

---

## مرحله ۱: ساخت باندل پنل و تولید توکن امن

در ریشه پروژه دستورات زیر را اجرا کنید:

```bash
npm run build
npm run generate:token
```

- دستور `npm run build` فایل‌های ماژولار `extendscript/` را در `cep-panel/jsx/musemotion.bundle.jsx` باندل می‌کند و خروجی آماده نصب را در `dist/cep-panel/` می‌سازد.
- دستور `npm run generate:token` یک توکن تصادفی امن (`mm_tok_...`) تولید کرده و در مسیر خصوصی سیستم شما (`~/.musemotion/config.json`) ذخیره می‌کند (هرگز داخل مخزن گیت ذخیره نمی‌شود).

---

## مرحله ۲: نصب پنل `CEP` در `After Effects`

### روی `Windows`

۱. پوشه `dist/cep-panel` را به نام `MuseMotion` در یکی از مسیرهای زیر کپی (یا Symlink) کنید:

- نصب برای کاربر فعلی:
  `%APPDATA%\Adobe\CEP\extensions\MuseMotion`
- یا نصب سیستمی:
  `C:\Program Files (x86)\Common Files\Adobe\CEP\extensions\MuseMotion`

۲. در حالت توسعه (بدون امضای دیجیتال `ZXP`)، حالت `PlayerDebugMode` را برای نسخه‌های `CSXS` در `Registry` فعال کنید (در `PowerShell`):

```powershell
foreach ($v in @("9","10","11","12")) {
  $path = "HKCU:\Software\Adobe\CSXS.$v"
  if (!(Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
  New-ItemProperty -Path $path -Name "PlayerDebugMode" -Value "1" -PropertyType String -Force | Out-Null
}
```

### روی `macOS`

۱. پوشه `dist/cep-panel` را در یکی از مسیرهای زیر کپی (یا Symlink) کنید:

- نصب برای کاربر فعلی:
  `~/Library/Application Support/Adobe/CEP/extensions/MuseMotion`
- یا نصب سیستمی:
  `/Library/Application Support/Adobe/CEP/extensions/MuseMotion`

۲. در `Terminal` حالت `PlayerDebugMode` را فعال کنید:

```bash
for v in 9 10 11 12; do
  defaults write com.adobe.CSXS.$v PlayerDebugMode 1
done
```

۳. در صورت نیاز روی `macOS` یک‌بار سرویس `cfprefsd` را ریستارت کنید (`killall cfprefsd`) و `After Effects` را ببندید و دوباره باز کنید.

---

## مرحله ۳: ساخت بسته `ZIP` یا `ZXP`

برای ساخت آرشیو توزیع از دستور زیر استفاده کنید:

```bash
npm run package
```

- فایل `dist/MuseMotion-CEP-v0.1.0.zip` همیشه ساخته می‌شود.
- اگر ابزار رسمی `ZXPSignCmd` ادوبی و گواهی `.p12` روی سیستم موجود باشند و متغیرهای `MUSEMOTION_ZXP_CERT` و `MUSEMOTION_ZXP_PASSWORD` تنظیم شده باشند، فایل امضاشده `.zxp` هم به‌صورت خودکار ساخته می‌شود.

---

## مرحله ۴: اجرای `Local Bridge` و اتصال پنل

۱. در ترمینال `Local Bridge` را اجرا کنید:

```bash
npm run start:bridge
```

۲. در `Adobe After Effects` به منوی زیر بروید:
`Window > Extensions > MuseMotion AI Bridge`

۳. داخل پنل `MuseMotion`:
- آدرس پل را روی `ws://127.0.0.1:47890/ws/panel` قرار دهید.
- توکن تولیدشده در مرحله ۱ را در فیلد توکن وارد کنید.
- روی دکمه **اتصال (`Connect`)** کلیک کنید.

---

## مرحله ۵: اتصال دستیار هوش مصنوعی از طریق `MCP`

فایل `examples/mcp-client-config.example.json` را در تنظیمات کلاینت `MCP` خود (`Claude Desktop`، `Cursor`، `Antigravity` و غیره) وارد کنید و مسیر `mcp-server/src/cli.js` و توکن را قرار دهید.
