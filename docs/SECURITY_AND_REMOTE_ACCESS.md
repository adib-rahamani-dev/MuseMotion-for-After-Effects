# امنیت، سطح دسترسی و اتصال امن از راه دور

`MuseMotion` بر پایه اصل حداقل دسترسی (`Least Privilege`) و مسدودسازی اجرای کد دلخواه طراحی شده است.

---

## ۱. اصول امنیتی هسته

- **احراز هویت با توکن امن**: تمام درخواست‌های `REST API` و `WebSocket` (به جز `/health`) باید توکن معتبر را در هدر `X-MuseMotion-Token` یا `Authorization: Bearer <token>` ارسال کنند. مقایسه توکن با `crypto.timingSafeEqual` انجام می‌شود.
- **ممنوعیت اجرای `ExtendScript` دلخواه**: ارسال فیلدهای `script`، `evalScript` یا `code` با خطای `403 ARBITRARY_SCRIPT_FORBIDDEN` رد می‌شود. فقط ۳۹ ابزار مشخص `allowlist`‌شده قابل اجرا هستند.
- **چرخاندن توکن (`Token Rotation`)**: با ارسال `POST /api/auth/rotate` یا اجرای `npm run generate:token` می‌توان توکن را فوری تغییر داد.
- **حذف اسرار از لاگ‌ها**: لاگر پل به‌صورت خودکار فیلدهای `token`، `authorization`، `secret`، `password`، `frameBase64` و الگوهای `mm_tok_*` را پیش از نوشتن روی دیسک یا کنسول سانسور (`[REDACTED]`) می‌کند.

---

## ۲. سطوح دسترسی (`Access Levels`)

کاربر می‌تواند هم در تنظیمات اولیه و هم لحظه‌ای از داخل پنل `After Effects` سطح دسترسی را محدود یا تغییر دهد:

1. `read_only`: فقط ۱۰ ابزار خواندن و `capture_current_frame` مجاز هستند.
2. `safe_edit` (پیش‌فرض): ابزارهای خواندن + ویرایش متن، فونت، ساخت/تغییر لایه، افکت و کی‌فریم. ابزارهای رندر و ذخیره پروژه (`save_project`، `add_to_render_queue`، `set_render_output`، `start_render`) مسدود هستند.
3. `full_control`: تمام ۳۹ ابزار مجاز هستند (ابزارهای حساس همچنان نیاز به تأیید دستی کاربر در پنل دارند).

---

## ۳. تأیید دستی کاربر (`Approval Gate`) و `Emergency Stop`

- عملیات حساس شامل `save_project`، `set_render_output`، `start_render`، `precompose_layers`، `remove_expression` و جایگزینی گسترده متن (`replace_text` در `all_compositions` یا `set_text`) در وضعیت `pending` با `approvalState: "pending"` می‌مانند تا کاربر در پنل `CEP` دکمه **تأیید و اجرا** یا **رد دستور** را بزند.
- اجرای پیش‌نمایش (`dryRun: true`) پروژه را تغییر نمی‌دهد و نیازی به تأیید ندارد.
- دکمه **توقف اضطراری (`Emergency Stop`)** بلافاصله همه دستورهای در صف را لغو (`cancelled`) می‌کند و پذیرش هر دستور جدید را تا رفع دستی توسط کاربر متوقف می‌سازد.

---

## ۴. محدودسازی مسیر فایل‌ها (`Path Sandboxing`)

ابزارهای `save_project` و `set_render_output` مسیر خروجی را نرمال‌سازی کرده و بررسی می‌کنند:
- مسیرهای شبکه `UNC` (`\\server\share`) و بایت تهی مسدود هستند.
- دایرکتوری‌های سیستمی (`C:\Windows`، `C:\Program Files`، `/etc`، `/System`، `/usr`) همیشه مسدود هستند.
- مسیر باید حتماً زیرمجموعه‌ای از `allowedPaths` در فایل تنظیمات کاربر باشد.

---

## ۵. اتصال امن از راه دور (`HTTPS` یا تونل امن)

`Local Bridge` به‌صورت پیش‌فرض فقط روی `127.0.0.1` گوش می‌دهد و اجازه Bind شدن `HTTP` بدون رمزنگاری روی `0.0.0.0` را نمی‌دهد.

برای اتصال دستیار هوش مصنوعی ابری یا از راه دور، یکی از دو روش امن زیر را به کار ببرید:

### روش اول: تونل امن (توصیه‌شده)
- استفاده از `Cloudflare Tunnel` (`cloudflared tunnel --url http://127.0.0.1:47890`) با `Access Policy`
- یا شبکه خصوصی رمزنگاری‌شده `Tailscale` / `WireGuard`
- یا تونل `SSH` معکوس (`ssh -R ...`)

### روش دوم: `HTTPS` مستقیم روی `Bridge`
در فایل `~/.musemotion/config.json` گواهی `TLS` را فعال کنید:

```json
{
  "host": "0.0.0.0",
  "port": 47890,
  "tls": {
    "enabled": true,
    "certPath": "/path/to/fullchain.pem",
    "keyPath": "/path/to/privkey.pem"
  }
}
```

**هشدار**: هرگز پورت محلی `Bridge` را بدون `HTTPS` و توکن امن در اینترنت عمومی منتشر نکنید.
