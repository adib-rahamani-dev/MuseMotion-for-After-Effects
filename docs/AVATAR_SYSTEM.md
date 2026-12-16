# سیستم آواتار زنده `MuseMotion` (`Chow Chow`)

این ماژول یک آواتار واکنش‌گرا با شخصیت سگ `Chow Chow` (پس‌زمینه مشکی خالص و رنگ تأکیدی `#FF8A00`) را به هدر ثابت پنل `CEP` اضافه می‌کند تا وضعیت اتصال، اجرای دستورها، هشدارها، تأیید دستی و خطاها را به‌صورت زنده نمایش دهد.

---

## ۱. ساختار ماژول‌های آواتار

- [avatar-settings.js](file:///c:/laragon/www/MuseMotion/cep-panel/js/avatar/avatar-settings.js): مدیریت و ذخیره دائمی تنظیمات کاربر در `localStorage`
- [avatar-assets.js](file:///c:/laragon/www/MuseMotion/cep-panel/js/avatar/avatar-assets.js): بارگذاری `Avatar Pack`، پشتیبانی از `MP4/WebM/WebP/GIF/PNG`، زنجیره `fallback`، `preload` و ایمپورت `Drag & Drop`
- [avatar-state-machine.js](file:///c:/laragon/www/MuseMotion/cep-panel/js/avatar/avatar-state-machine.js): ماشین حالت با ۱۷ حالت مجاز، اولویت‌بندی، بازگشت خودکار و قفل `Emergency Stop` / `Approval`
- [avatar-speech-bubble.js](file:///c:/laragon/www/MuseMotion/cep-panel/js/avatar/avatar-speech-bubble.js): حباب گفت‌وگوی فارسی `RTL` با حالت شخصیتی یا فقط فنی + قلاب رزرو `TTS`
- [avatar-event-bridge.js](file:///c:/laragon/www/MuseMotion/cep-panel/js/avatar/avatar-event-bridge.js): نگاشت رویدادهای `MuseMotion` به حالت‌های آواتار
- [avatar-view.js](file:///c:/laragon/www/MuseMotion/cep-panel/js/avatar/avatar-view.js): رندر قاب دایره‌ای مشکی، پخش بهینه تک‌ویدیو (پاک‌سازی ویدیوهای غیرفعال) و کشوی تنظیمات

---

## ۲. پک پیش‌فرض و نام‌گذاری فایل‌ها (`cep-panel/assets/avatar/default/`)

پک پیش‌فرض از فایل‌های ویدیویی واقعی `Chow Chow Avatar Loops` ساخته شده است:
- فایل‌های `MP4` و پوستر `PNG` موجود: `idle`، `thinking`، `working`، `loading`، `love`، `surprised`، `sad`، `sleepy`
- حالت‌های با `fallback` هوشمند در [manifest.json](file:///c:/laragon/www/MuseMotion/cep-panel/assets/avatar/default/manifest.json) (تا زمانی که فایل اختصاصی‌شان اضافه شود):
  - `greeting` -> `love`
  - `listening` -> `working`
  - `talking` -> `idle`
  - `approval` -> `thinking`
  - `happy` -> `love`
  - `excited` -> `surprised`
  - `confused` -> `idle`
  - `grumpy` -> `idle`
  - `success` -> `loading`

برای جایگزینی هر حالت، کافی است فایل نهایی را با نام دقیق `<state>.mp4` (یا `.webm` / `.webp` / `.gif` / `.png`) در پوشه `cep-panel/assets/avatar/default/` قرار دهید.

---

## ۳. افزودن `Avatar Pack` سفارشی

1. **از داخل پنل (`Drag & Drop` یا انتخاب فایل):**
   روی آیکون چرخ‌دنده (`⚙`) کنار آواتار کلیک کنید و فایل‌های خود (`idle.png`, `working.mp4`, ... و در صورت نیاز `manifest.json`) را داخل کادر بکشید.
2. **ساختار `manifest.json` استاندارد:**
   ```json
   {
     "id": "my-pack",
     "name": "My Custom Pack",
     "version": "1.0.0",
     "states": {
       "idle": { "file": "idle.mp4", "poster": "idle.png", "type": "video/mp4", "loop": true, "durationMs": 0, "fallback": null }
     }
   }
   ```

---

## ۴. جدول اتصال رویدادهای پلاگین به حالت‌های آواتار

| رویداد `MuseMotion` | حالت آواتار | اولویت | رفتار |
|---|---|---|---|
| شروع پنل | `greeting` | `40` | ۲.۲ ثانیه سلام، سپس `idle` |
| در حال اتصال / Reconnect | `loading` | `65` | حلقه چرخان نارنجی + «دارم وصل می‌شم…» |
| اتصال موفق | `success` -> `listening` | `66` | تایید کوتاه، سپس گوش‌به‌زنگ |
| قطع اتصال | `sleepy` | `60` | «اتصال قطع شده» |
| دریافت دستور / `Dry Run` | `thinking` | `60` | چاوچاو در حال تفکر |
| پیش‌نمایش `Dry Run` | `talking` | `55` | نمایش خلاصه تغییرات |
| نیاز به تأیید حساس | `approval` | `90` | قفل اولویت تا تأیید یا رد کاربر |
| اجرای دستور | `working` | `70` | همراه درصد پیشرفت در صورت وجود |
| هشدار / لایه قفل‌شده | `confused` | `55` | اعلام دقیق تعداد انجام‌شده و ردشده |
| پایان موفق (`>= 8` تغییر یا رندر) | `excited` / `surprised` | `50` | جشن گرفتن / تعجب کوتاه |
| خطای جدی | `sad` | `80` | اعلام علت، اثر و قدم بعدی |
| `Emergency Stop` | `grumpy` | `100` | بالاترین اولویت تا رفع دستی |
| بی‌کاری طولانی | `sleepy` | `15` | چرت خودکار در بی‌کاری |
| دکمه قلب / تشکر | `love` | `40` | واکنش مثبت |

---

## ۵. ابزارهای `API` و `MCP` آواتار

این ۵ ابزار فقط ظاهر آواتار را کنترل می‌کنند و هیچ دسترسی به پروژه `After Effects` ندارند:
- `set_avatar_state`
- `get_avatar_state`
- `set_avatar_message`
- `play_avatar_reaction`
- `set_avatar_pack`

---

## ۶. محدودیت‌های صادقانه نسخه اول

- صدا در نسخه اول کاملاً خاموش (`soundEnabled: false`) است و صرفاً ساختار تنظیمات (`Mute` / `Volume`) و قلاب `audioHook` برای افزودن `TTS` در آینده آماده شده است.
- پخش ویدیوی `MP4/WebM` داخل پنل `CEP` وابسته به موتور `Chromium/CEF` نسخه `After Effects` کاربر است؛ در صورت عدم پشتیبانی یا خطا، سیستم خودکار به پوستر `PNG` یا `SVG` مشکی برمی‌گردد.
- ۹ حالت از ۱۷ حالت در حال حاضر از `fallback` روی ۸ کلیپ واقعی `Chow Chow` استفاده می‌کنند و با افزودن فایل اختصاصی هم‌نام در پوشه پک، بلافاصله فعال می‌شوند.
