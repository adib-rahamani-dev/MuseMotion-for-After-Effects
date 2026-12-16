# مستندات `REST API`، `WebSocket` و `MCP Server`

## ۱. نقاط پایانی `REST API` روی `Local Bridge`

تمام مسیرها به‌جز `/health` نیازمند هدر `X-MuseMotion-Token: <token>` یا `Authorization: Bearer <token>` هستند.

| متد | مسیر | توضیح |
|---|---|---|
| `GET` | `/health` | بررسی زنده بودن سرویس (بدون اطلاعات حساس) |
| `GET` | `/api/status` | وضعیت اتصال پنل `AE`، سطح دسترسی، توقف/اضطراری، آمار صف |
| `GET` | `/api/tools` | فهرست ۳۹ ابزار مجاز و اسکیمای ورودی آن‌ها |
| `POST` | `/api/commands` | ثبت دستور در صف (پشتیبانی از `?wait=true` و هدر `Idempotency-Key`) |
| `GET` | `/api/commands` | مشاهده دستورهای اخیر |
| `GET` | `/api/commands/:id` | وضعیت و خروجی یک دستور خاص |
| `POST` | `/api/commands/:id/approve` | تأیید دستور منتظر تأیید |
| `POST` | `/api/commands/:id/reject` | رد کردن دستور منتظر تأیید |
| `POST` | `/api/commands/:id/cancel` | لغو دستور در وضعیت `pending` |
| `GET` | `/api/frames/:frameId` | دریافت تصویر `PNG` ضبط‌شده (`?format=json` برای `base64`) |
| `POST` | `/api/control/pause` | توقف موقت صف اجرا |
| `POST` | `/api/control/resume` | ادامه صف اجرا |
| `POST` | `/api/control/emergency-stop` | فعال‌سازی توقف اضطراری و لغو دستورهای `pending` |
| `POST` | `/api/control/clear-emergency-stop` | رفع توقف اضطراری |
| `POST` | `/api/control/access-level` | تغییر سطح دسترسی (`read_only` / `safe_edit` / `full_control`) |
| `POST` | `/api/auth/rotate` | تولید و جایگزینی توکن جدید |

---

## ۲. چرخه وضعیت دستورها

هر دستور یکی از وضعیت‌های زیر را دارد:
- `pending` (در صف یا منتظر تأیید دستی در پنل `CEP`)
- `running` (در حال اجرا در `ExtendScript`)
- `completed` (اجرای موفق؛ فیلدهای `summary`، `changed`، `skipped`، `warnings`، `details`)
- `failed` (خطای ساختاریافته شامل `code`، `message`، `technicalDetails`)
- `cancelled` (رد شده توسط کاربر، لغو شده یا متوقف‌شده با `Emergency Stop`)

---

## ۳. دامنه‌های اجرا (`Execution Scopes`)

- `selected_layers`: فقط لایه‌های انتخاب‌شده در کامپ فعال یا مشخص‌شده
- `active_composition`: تمام لایه‌های کامپ فعال
- `all_compositions`: تمام کامپ‌های پروژه
- `layers_matching_name`: لایه‌هایی که نامشان با `namePattern` منطبق است (`contains` / `exact` / `startsWith`)
- `text_layers_only`: فقط لایه‌های متنی (`TextLayer`) در دامنه انتخاب‌شده

---

## ۴. فهرست کامل ۳۹ ابزار نسخه اول

### خواندن پروژه (`read_only`)
- `get_project_info`
- `list_compositions`
- `get_composition_info`
- `list_layers`
- `get_layer_info`
- `list_text_layers`
- `list_fonts_used`
- `get_selected_layers`
- `get_current_time`
- `capture_current_frame`

### ویرایش متن و فونت (`safe_edit`)
- `set_font`
- `set_font_size`
- `set_text_color`
- `replace_text`
- `set_text_alignment`
- `set_tracking`
- `set_leading`

### ساخت و ویرایش لایه (`safe_edit`)
- `create_text_layer`
- `create_solid_layer`
- `create_shape_layer`
- `duplicate_layer`
- `rename_layer`
- `set_layer_position`
- `set_layer_scale`
- `set_layer_rotation`
- `set_layer_opacity`
- `set_layer_visibility`
- `precompose_layers`

### افکت و انیمیشن (`safe_edit`)
- `add_effect`
- `set_effect_property`
- `add_expression`
- `remove_expression`
- `add_keyframe`
- `set_keyframe_value`
- `apply_easy_ease`

### پروژه و رندر (`full_control`)
- `save_project`
- `add_to_render_queue`
- `set_render_output`
- `start_render`
