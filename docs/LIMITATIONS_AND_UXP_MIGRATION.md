# محدودیت‌های صادقانه `After Effects API` و نقشه مهاجرت به `UXP`

در طراحی `MuseMotion` هیچ قابلیت ساختگی یا ادعای غیرواقعی وجود ندارد. موارد زیر محدودیت‌های واقعی موتور `ExtendScript` در `Adobe After Effects` هستند که باید هنگام کار در نظر گرفته شوند:

---

## ۱. محدودیت‌های واقعی `After Effects ExtendScript API`

1. **مسدودکننده بودن `start_render` (`renderQueue.render()`)**:
   - متد `app.project.renderQueue.render()` در `ExtendScript` به‌صورت همگام (`synchronous/blocking`) اجرا می‌شود.
   - تا زمانی که رندر تمام نشود، پنل `CEP` و صف `ExtendScript` قفل می‌مانند و `Emergency Stop` نمی‌تواند رندر در حال انجام را از طریق `ExtendScript` متوقف کند؛ کاربر باید دکمه `Stop` را مستقیماً در پنجره `Render Queue` افترافکت بزند.
   - *راه‌حل جایگزین پیشنهادی برای نسخه‌های بعدی*: استفاده از `aerender` به‌عنوان پردازش مستقل در پس‌زمینه.

2. **نام `PostScript` فونت‌ها (`textDocument.font`)**:
   - `After Effects` برای تغییر فونت، نام `PostScript` دقیق فونت را می‌پذیرد (مثلاً `Vazirmatn-Bold` نه لزوماً `Vazirmatn Bold`). اگر فونت روی سیستم نصب نباشد، `After Effects` خطا می‌دهد یا فونت پیش‌فرض را جایگزین می‌کند.

3. **استایل‌های ترکیبی کاراکتری (`Per-Character Styling`) در `replace_text`**:
   - در `ExtendScript` قدیمی، مقداردهی `textDocument.text = "..."` کل متن لایه را با استایل کاراکتر اول یکدست می‌کند و رنگ/فونت متفاوت بخش‌های میانی یک لایه واحد را از بین می‌برد (مگر در نسخه‌های جدیدتر با `characterRange` که روی همه لایه‌ها یکسان نیست). در صورت حساسیت، از `dryRun: true` قبل از جایگزینی متن استفاده کنید.

4. **ضبط فریم (`capture_current_frame`)**:
   - از متد `comp.saveFrameToPng(time, file)` استفاده می‌کند. اگر دیالوگ مودال در `After Effects` باز باشد، کامپ فعال وجود نداشته باشد، یا ابعاد کامپ صفر باشد، خطای دقیق `FRAME_CAPTURE_FAILED` برگردانده می‌شود.

5. **تغییر مقدار ویژگی‌های دارای کی‌فریم**:
   - متد `prop.setValue(...)` روی ویژگی‌هایی که کی‌فریم دارند در `AE` خطا می‌دهد. بنابراین در `MuseMotion` اگر ویژگی کی‌فریم داشته باشد و `atTime` ارسال نشود، لایه با هشدار مشخص رد (`skipped`) می‌شود تا انیمیشن خراب نشود.

6. **مدیریت هم‌زمانی درون `After Effects`**:
   - اگر پنجره مودال (مثل `Project Settings` یا `File Open`) باز باشد، `evalScript` معطل می‌ماند تا دیالوگ بسته شود؛ در این صورت تایم‌اوت پل (`COMMAND_TIMEOUT`) فعال می‌شود.

---

## ۲. معماری آماده مهاجرت به `UXP` (`Unified Extensibility Platform`)

چرا پنل نسخه اول با `CEP` ساخته شده و چطور به `UXP` مهاجرت می‌کند؟

- در حال حاضر پشتیبانی کامل رندر کیو، `TextDocument`، و تمام نسخه‌های فعال `After Effects` در صنعت روی `CEP` پایدارترین پوشش را دارد.
- برای تسهیل مهاجرت به `UXP` در آینده:
  1. منطق ارتباطی `WebSocket`، وضعیت صف، تأیید دستی و رابط کاربری (`cep-panel/js/panel.js`) هیچ وابستگی مستقیمی به `__adobe_cep__` ندارد.
  2. تمام فراخوانی‌های میزبان داخل لایه انتزاعی `cep-panel/js/host-adapter.js` (`MuseMotionHostAdapter`) متمرکز شده‌اند (`executeCommand`, `getProjectSummary`, `readBinaryFileAsBase64`, `deleteTempFile`, `getHostMeta`).
  3. با جایگزینی `host-adapter.js` با یک `UxpHostAdapter` که مستقیم از `require('aftereffects')` و `app.executeAction` / `uxp.storage` استفاده کند، کل `Local Bridge` و `MCP Server` و رابط کاربری پنل بدون تغییر کار خواهند کرد.
