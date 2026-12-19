# MuseMotion MCP Tools, Resources & Prompts Reference

Generated automatically from `shared/tool-catalog.js` (183 tools, 12 resources, 2 templates, 6 prompts).

## Tools

| Tool | Category | Executor | Access | ReadOnly | Destructive | Description |
| --- | --- | --- | --- | --- | --- | --- |
| `get_project_info` | read | ae | observe_only | true | false | Read metadata about the currently open After Effects project. |
| `list_compositions` | read | ae | observe_only | true | false | List all compositions in the After Effects project. |
| `get_composition_info` | read | ae | observe_only | true | false | Get detailed properties of the active or specified composition. |
| `open_composition` | read | ae | api_edit | true | false | Open an existing composition in the After Effects timeline viewer. |
| `list_layers` | read | ae | observe_only | true | false | List layers matching a scope (default: active_composition). |
| `get_layer_info` | read | ae | observe_only | true | false | Inspect transform, effects, masks, audio, and text summary for a specific layer. |
| `list_text_layers` | read | ae | observe_only | true | false | List all text layers and their typography properties across a scope. |
| `list_fonts_used` | read | ae | observe_only | true | false | List unique PostScript font names used in text layers across a scope. |
| `get_selected_layers` | read | ae | observe_only | true | false | Return currently selected layers in the active or specified composition. |
| `get_current_time` | read | ae | observe_only | true | false | Get the current playhead time, frame number, and timecode. |
| `set_current_time` | timeline | ae | api_edit | true | false | Move the composition playhead to a specific time in seconds. |
| `set_work_area` | timeline | ae | api_edit | false | false | Set composition work area start and duration in seconds. |
| `add_marker` | timeline | ae | api_edit | false | false | Add a composition or layer marker at a given time. |
| `list_markers` | read | ae | observe_only | true | false | List markers on the active/specified composition or layer. |
| `capture_current_frame` | read | ae | observe_only | true | false | Render the active composition at current (or given) time to a temporary PNG image. |
| `list_project_assets` | audio | ae | observe_only | true | false | List project assets/footage items with optional type (audio/video/image/comp/solid) and name search filtering. |
| `add_audio_layer` | audio | ae | api_edit | false | false | Add an existing project audio asset into an existing composition with exact timing, dB levels, and optional fades (never creates a new composition). |
| `duplicate_layer_at_time` | audio | ae | api_edit | false | false | Duplicate an existing layer inside its composition and place the copy at an exact timeline start/in/out position with optional rename and audio levels. |
| `set_layer_timing` | audio | ae | api_edit | false | false | Adjust startTime, inPoint, outPoint, or shiftSeconds of a layer cleanly in one Undo Group. |
| `set_audio_levels` | audio | ae | api_edit | false | false | Set Audio Levels in dB (scalar or [L, R]) on an audio layer with optional fade-in/fade-out keyframes. |
| `get_audio_layer_info` | audio | ae | observe_only | true | false | Inspect source asset, timing (start/in/out), audioEnabled, and Audio Levels dB + keyframes for a layer. |
| `set_font` | text | ae | api_edit | false | false | Change the font (PostScript name, e.g. Vazirmatn-Bold) of target text layers. |
| `set_font_size` | text | ae | api_edit | false | false | Set font size on target text layers. |
| `set_text_color` | text | ae | api_edit | false | false | Set fill color on target text layers (#RRGGBB or [r,g,b]). |
| `replace_text` | text | ae | api_edit | false | false | Replace text content on target text layers (substring or full replacement). |
| `set_text_alignment` | text | ae | api_edit | false | false | Set paragraph alignment on target text layers. |
| `set_tracking` | text | ae | api_edit | false | false | Set character tracking on target text layers. |
| `set_leading` | text | ae | api_edit | false | false | Set line leading (numeric or autoLeading=true) on target text layers. |
| `create_text_layer` | layer | ae | api_edit | false | false | Create a new text layer in the active or specified composition. |
| `create_solid_layer` | layer | ae | api_edit | false | false | Create a new solid layer in the active or specified composition. |
| `create_shape_layer` | layer | ae | api_edit | false | false | Create a new shape layer (rectangle, ellipse, or empty). |
| `duplicate_layer` | layer | ae | api_edit | false | false | Duplicate target or selected layer(s) with optional new name, timeline position (startTime/inPoint/outPoint), and audioLevelsDb. |
| `rename_layer` | layer | ae | api_edit | false | false | Rename target or scoped layer(s). |
| `reorder_layer` | layer | ae | api_edit | false | false | Change layer stacking order (moveToBeginning, moveToEnd, moveBeforeIndex, or moveAfterIndex). |
| `set_layer_position` | layer | ae | api_edit | false | false | Set Position [x, y] or [x, y, z] on target layers. |
| `set_layer_scale` | layer | ae | api_edit | false | false | Set Scale [sx, sy] or [sx, sy, sz] percentage on target layers. |
| `set_layer_rotation` | layer | ae | api_edit | false | false | Set Z Rotation in degrees on target layers. |
| `set_layer_opacity` | layer | ae | api_edit | false | false | Set Opacity (0..100) on target layers. |
| `set_layer_visibility` | layer | ae | api_edit | false | false | Enable or disable visibility (eye switch) on target layers. |
| `set_layer_solo` | layer | ae | api_edit | false | false | Set solo switch on target layers. |
| `set_layer_shy` | layer | ae | api_edit | false | false | Set shy switch on target layers. |
| `set_layer_lock` | layer | ae | api_edit | false | false | Lock or unlock target layers (unlocking requires approval). |
| `delete_layer` | layer | ae | api_edit | false | true | Delete target layer(s) with mandatory human approval (supports Dry Run and single Undo Group). |
| `precompose_layers` | layer | ae | api_edit | false | false | Pre-compose selected or specified layer indices into a nested composition. |
| `add_effect` | effect | ae | api_edit | false | false | Add an effect by matchName or display name to target layers. |
| `set_effect_property` | effect | ae | api_edit | false | false | Set a property value inside an effect on a layer. |
| `apply_expression_template` | effect | ae | api_edit | false | false | Apply a reviewed, parameterized expression template (wiggle, loop_out, smooth_bounce, posterize_time, inertia_overshoot). |
| `add_expression` | effect | ae | api_edit | false | false | Set a custom After Effects expression on a property path (elevated safeguard: requires approval and static safety checks). |
| `remove_expression` | effect | ae | api_edit | false | true | Remove an existing expression from a property path on target layers. |
| `add_keyframe` | effect | ae | api_edit | false | false | Add a keyframe at a given time (or current comp time) on a layer property. |
| `set_keyframe_value` | effect | ae | api_edit | false | false | Update the value of an existing keyframe by index or nearest time. |
| `apply_easy_ease` | effect | ae | api_edit | false | false | Apply Bezier Easy Ease temporal easing to keyframes on a property. |
| `list_installed_effects` | read | ae | observe_only | true | false | List installed built-in and 3rd-party After Effects plugins/effects (name, matchName, category). |
| `inspect_effect_parameters` | read | ae | observe_only | true | false | Inspect all parameters of an effect on a layer or probe any installed 3rd-party plugin by matchName. |
| `apply_effect_chain` | effect | ae | api_edit | false | false | Apply multiple built-in or 3rd-party effects and their property values in a single Undo Group. |
| `save_project_copy` | render | ae | api_edit | false | false | Create a non-overwriting timestamped checkpoint/backup copy of the open After Effects project inside an approved directory. |
| `save_project` | render | ae | full_access | false | true | Save the open After Effects project (never silently overwrites a different existing file unless allowOverwrite=true + approved). |
| `list_render_queue` | read | ae | observe_only | true | false | List current items in the After Effects Render Queue. |
| `add_to_render_queue` | render | ae | full_access | false | true | Add a composition to the After Effects Render Queue. |
| `set_render_output` | render | ae | full_access | false | true | Configure output file path inside approved directories (refuses silent overwrite unless allowOverwrite=true). |
| `remove_render_queue_item` | render | ae | full_access | false | true | Remove an item from the Render Queue (requires approval). |
| `start_render` | render | ae | full_access | false | true | Start rendering queued items in Render Queue (always requires explicit approval). |
| `set_avatar_state` | avatar | avatar | observe_only | true | false | Update the CEP panel avatar visual state and status message (UI-only, never touches AE project). |
| `get_avatar_state` | avatar | avatar | observe_only | true | false | Get the current state, visible DOM state, active pack, and settings of the CEP panel avatar. |
| `set_avatar_message` | avatar | avatar | observe_only | true | false | Display a status message from the avatar (UI-only). |
| `play_avatar_reaction` | avatar | avatar | observe_only | true | false | Play a temporary emotional reaction animation on the avatar (UI-only). |
| `set_avatar_pack` | avatar | avatar | observe_only | true | false | Switch the active Avatar Pack by ID inside the CEP panel. |
| `list_windows` | computer | computer | observe_only | true | false | List visible desktop windows filtered to approved applications. |
| `get_active_window` | computer | computer | observe_only | true | false | Get the currently focused desktop window metadata and whether it is allowlisted. |
| `get_window_bounds` | computer | computer | observe_only | true | false | Get bounding rectangle and monitor/DPI info for an approved window. |
| `get_screen_info` | computer | computer | observe_only | true | false | Get connected monitors, bounds, DPI/Retina scale factors, and virtual desktop extents. |
| `get_cursor_position` | computer | computer | observe_only | true | false | Get current OS cursor coordinates and active monitor. |
| `capture_screen` | computer | computer | observe_only | true | false | Capture a redacted screenshot of a monitor (redacting unapproved/sensitive regions by default). |
| `capture_window` | computer | computer | observe_only | true | false | Capture a screenshot of a specific allowlisted application window. |
| `capture_region` | computer | computer | observe_only | true | false | Capture a cropped screen region (preferred minimum-data capture) inside an approved window. |
| `find_ui_element` | computer | computer | observe_only | true | false | Locate UI elements via native Accessibility / UI Automation inside an approved application. |
| `inspect_accessibility_tree` | computer | computer | observe_only | true | false | Inspect bounded Accessibility / UI Automation tree of an approved window. |
| `wait_for_window` | computer | computer | observe_only | true | false | Wait until an approved window matching appName/titleContains appears. |
| `wait_for_ui_element` | computer | computer | observe_only | true | false | Wait until a specific UI element becomes visible/enabled in an approved app. |
| `wait_for_screen_change` | computer | computer | observe_only | true | false | Wait until a screen region hash changes (e.g. render/dialog completion). |
| `focus_window` | computer | computer | guided_computer_use | false | false | Bring an allowlisted application window to the foreground. |
| `move_mouse` | computer | computer | guided_computer_use | false | false | Smoothly move the real system cursor + Muse companion to (x, y) inside an approved window. |
| `hover` | computer | computer | guided_computer_use | false | false | Move the real cursor over (x, y) and highlight the target with a warm Muse ring. |
| `click` | computer | computer | guided_computer_use | false | false | Visibly move, highlight target with warm-orange ring, verify approved window, and click at (x, y). |
| `double_click` | computer | computer | guided_computer_use | false | false | Visibly move, highlight target, and double-click at (x, y) inside an approved window. |
| `right_click` | computer | computer | guided_computer_use | false | false | Visibly move, highlight target, and right-click at (x, y) inside an approved window. |
| `mouse_down` | computer | computer | guided_computer_use | false | false | Press and hold a mouse button inside an approved window (auto-released on interruption or Emergency Stop). |
| `mouse_up` | computer | computer | guided_computer_use | false | false | Release a mouse button. |
| `drag` | computer | computer | guided_computer_use | false | false | Visibly drag from (fromX, fromY) to (toX, toY) with a soft drag trail inside an approved window. |
| `scroll` | computer | computer | guided_computer_use | false | false | Scroll vertically/horizontally at optional coordinates inside an approved window. |
| `type_text` | computer | computer | guided_computer_use | false | false | Type visible text inside an approved non-password field. |
| `press_key` | computer | computer | guided_computer_use | false | false | Press and release a single key inside an approved window. |
| `hotkey` | computer | computer | guided_computer_use | false | false | Execute a keyboard shortcut (e.g. ["Control", "z"]) inside an approved window. |
| `key_down` | computer | computer | guided_computer_use | false | false | Hold a key down (auto-released on interruption or Emergency Stop). |
| `key_up` | computer | computer | guided_computer_use | false | false | Release a held key. |
| `read_clipboard` | computer | computer | guided_computer_use | true | false | Read system clipboard text (strictly requires explicit user approval every time). |
| `write_clipboard` | computer | computer | guided_computer_use | false | false | Write text to system clipboard (strictly requires explicit user approval every time). |
| `launch_app` | computer | computer | guided_computer_use | false | false | Launch or focus an explicitly allowlisted application (e.g. Adobe After Effects). |
| `close_app` | computer | computer | guided_computer_use | false | false | Close an allowlisted application window (always requires explicit approval). |
| `create_composition` | layer | ae | api_edit | false | false | ایجاد کامپوزیشن جدید در پروژه افترافکت. Create a new composition with width, height, pixelAspect, duration, frameRate, and optional backgroundColor. |
| `duplicate_composition` | layer | ae | api_edit | false | false | تکثیر یک کامپوزیشن موجود همراه با لایه‌ها و کی‌فریم‌ها. Duplicate an existing composition safely. |
| `set_composition_settings` | layer | ae | api_edit | false | false | تغییر تنظیمات کامپوزیشن (ابعاد، فریم‌ریت، مدت‌زمان، رنگ پس‌زمینه). Update composition width, height, frameRate, duration, or backgroundColor. |
| `import_asset` | audio | ae | api_edit | false | false | ایمپورت فایل ویدیو، تصویر، صدا یا پروژه از مسیرهای مجاز سیستم به پروژه افترافکت. Import media file into the project (restricted to allowedPaths). |
| `relink_missing_footage` | layer | ae | api_edit | false | false | اتصال مجدد فایل‌های گمشده (Missing Footage) از یک پوشه مجاز. Relink missing footage items by scanning a directory. |
| `collect_files` | render | ae | full_access | false | true | جمع‌آوری فایل‌های پروژه و ذخیره کپی کامل در پوشه مقصد (نیازمند تأیید کاربر). Collect project and media files into an output folder. |
| `create_adjustment_layer` | layer | ae | api_edit | false | false | ایجاد Adjustment Layer در کامپوزیشن برای اعمال افکت روی لایه‌های زیرین. Create an Adjustment Layer. |
| `create_null_layer` | layer | ae | api_edit | false | false | ایجاد Null Object برای کنترل گروهی یا دوربین و زوم. Create a Null layer. |
| `create_camera_layer` | layer | ae | api_edit | false | false | ایجاد دوربین سه‌بعدی در کامپوزیشن. Create a 3D Camera layer. |
| `create_light_layer` | layer | ae | api_edit | false | false | ایجاد لایه نور سه‌بعدی (Spot/Point/Parallel/Ambient). Create a 3D Light layer. |
| `set_layer_parent` | layer | ae | api_edit | false | false | تنظیم یا حذف Parent لایه برای اتصال حرکت لایه‌ها به هم. Set or clear a layer parent. |
| `set_blend_mode` | layer | ae | api_edit | false | false | تغییر Blending Mode لایه (مثل Normal، Multiply، Screen، Overlay، Add). Set layer blending mode. |
| `set_track_matte` | layer | ae | api_edit | false | false | تنظیم Track Matte لایه (Alpha/Luma/Inverted/None). Set layer track matte mode. |
| `split_layer` | layer | ae | api_edit | false | false | برش لایه در زمان مشخص به دو بخش جداگانه. Split a layer at a given timestamp into two layers. |
| `set_layer_quality` | layer | ae | api_edit | false | false | تنظیم کیفیت رندر لایه (Best / Draft / Wireframe) و موشن‌بلور/سه‌بعدی. Set layer quality, motionBlur, or threeDLayer. |
| `set_layer_anchor` | layer | ae | api_edit | false | false | تنظیم Anchor Point لایه (یا مرکزچینی خودکار انکرپوینت). Set layer Anchor Point [x, y] or center it on content. |
| `delete_keyframe` | effect | ae | api_edit | false | true | حذف کی‌فریم مشخص از یک ویژگی لایه. Delete keyframe(s) by index or time from a property. |
| `list_keyframes` | read | ae | observe_only | true | false | فهرست همه کی‌فریم‌های یک ویژگی (زمان، مقدار، نوع درون‌یابی). List keyframes on a layer property. |
| `set_keyframe_interpolation` | effect | ae | api_edit | false | false | تنظیم نوع درون‌یابی و سرعت/تأثیر کی‌فریم (Bezier، Hold، Linear) روی هر ویژگی از جمله Position. Set keyframe interpolation (bezier/hold/linear) with influence & speed. |
| `get_expression` | read | ae | observe_only | true | false | خواندن کد Expression فعلی یک ویژگی لایه. Read expression string and enabled state of a property. |
| `apply_animation_preset` | effect | ae | api_edit | false | false | اعمال انیمیشن آماده و پارامتریک (bounce، pop، slide، fade، typewriter، wiggle، zoom_in، zoom_out) با Easy Ease خودکار. Apply parameterized motion preset to a layer. |
| `copy_animation_between_layers` | effect | ae | api_edit | false | false | کپی کی‌فریم‌ها و انیمیشن Transform/Effects از یک لایه به لایه دیگر. Copy keyframes from source layer to target layer. |
| `list_installed_fonts` | read | ae | observe_only | true | false | فهرست فونت‌های نصب‌شده در سیستم و در دسترس افترافکت (با قابلیت جستجو). List installed fonts available to After Effects. |
| `set_text_animator` | text | ae | api_edit | false | false | افزودن Text Animator با Range Selector برای انیمیشن حرف‌به‌حرف (Opacity/Position/Scale/Rotation). Add per-character Text Animator. |
| `animate_text_in` | text | ae | api_edit | false | false | انیمیشن ورود حرفه‌ای لایه متنی با سبک‌های آماده. Animate text layer entrance (fade_up, pop, typewriter, slide_in, blur_in). |
| `animate_text_out` | text | ae | api_edit | false | false | انیمیشن خروج حرفه‌ای لایه متنی. Animate text layer exit (fade_down, pop_out, slide_out, blur_out). |
| `remove_effect` | effect | ae | api_edit | false | true | حذف افکت از لایه با نام یا ایندکس. Remove an effect from a layer. |
| `add_mask` | effect | ae | api_edit | false | false | افزودن ماسک مستطیلی، بیضی یا چندضلعی به لایه. Add a mask (rectangle, ellipse, or custom vertices) to a layer. |
| `set_mask_path` | effect | ae | api_edit | false | false | تنظیم مسیر یا مستطیل ماسک موجود. Set mask shape vertices or rectangle bounds. |
| `set_mask_feather` | effect | ae | api_edit | false | false | تنظیم نرمی لبه ماسک (Mask Feather). Set mask feather [x, y] or uniform px. |
| `set_mask_expansion` | effect | ae | api_edit | false | false | تنظیم گسترش یا جمع‌شدگی ماسک (Mask Expansion). Set mask expansion in pixels. |
| `apply_color_correction` | effect | ae | api_edit | false | false | اعمال اصلاح رنگ (Levels, Curves, Hue/Saturation, Lumetri Color). Apply color correction effect with parameters. |
| `apply_blur_sharpen` | effect | ae | api_edit | false | false | اعمال بلور یا شارپ (Gaussian Blur, Fast Box Blur, Directional Blur, Sharpen). Apply blur or sharpen effect. |
| `apply_glow` | effect | ae | api_edit | false | false | اعمال افکت درخشش (Glow). Apply Adobe Glow effect with threshold, radius, and intensity. |
| `apply_drop_shadow` | effect | ae | api_edit | false | false | اعمال سایه نرم (Drop Shadow). Apply Drop Shadow with opacity, direction, distance, softness, and color. |
| `apply_grain` | effect | ae | api_edit | false | false | افزودن بافت فیلم یا نویز (Add Grain / Noise). Apply film grain or noise effect. |
| `apply_vignette` | effect | ae | api_edit | false | false | ایجاد وینیت سینمایی دور کادر (Vignette). Apply vignette using CC Vignette or Lumetri/Ramp. |
| `apply_chroma_key` | effect | ae | api_edit | false | false | حذف پرده سبز یا آبی (Keylight / Color Key). Apply chroma key effect. |
| `list_audio_layers` | read | ae | observe_only | true | false | فهرست لایه‌های صوتی کامپوزیشن همراه با زمان ورود/خروج و سطح صدا. List all audio-enabled layers in a composition. |
| `detect_audio_peaks_and_beats` | audio | ae | observe_only | true | false | تحلیل ضرب‌آهنگ و قله‌های صوتی برای همگام‌سازی زوم و افکت صوتی. Analyze audio keyframes/markers or WAV peaks and return beat timestamps. |
| `add_markers_from_beats` | timeline | ae | api_edit | false | false | ایجاد مارکر روی تایم‌لاین بر اساس زمان‌بندی ضرب‌آهنگ‌ها. Add composition markers at detected or provided beat timestamps. |
| `place_sfx_at_times` | audio | ae | api_edit | false | false | قراردادن افکت صوتی در چند زمان مشخص با تنظیم گین (dB) و Fade برای هر کلیپ. Place an audio asset at multiple timestamps with gain and fade. |
| `capture_frame` | read | ae | observe_only | true | false | گرفتن تصویر واقعی از فریم کامپوزیشن و برگرداندن آن به‌صورت تصویر قابل مشاهده برای هوش مصنوعی. Capture frame at timestamp and return image to agent. |
| `capture_frames` | read | ae | observe_only | true | false | گرفتن چند فریم هم‌زمان در زمان‌های مشخص برای دیدن جریان ویدیو توسط هوش مصنوعی. Capture multiple frames at timestamps and return images. |
| `get_waveform_or_audio_summary` | read | ae | observe_only | true | false | خلاصه انرژی صوتی و سطوح صدا در طول تایم‌لاین. Return audio amplitude summary / levels over time. |
| `analyze_scene_cuts` | read | ae | observe_only | true | false | تشخیص نقاط کات صحنه از روی مرز لایه‌ها، برش‌ها و تغییرات تایم‌لاین. Detect scene cut timestamps from layer in/out boundaries and markers. |
| `get_layer_thumbnail` | read | ae | observe_only | true | false | گرفتن تصویر بندانگشتی یک لایه خاص به‌صورت ایزوله (Solo موقت و بازگشت خودکار). Capture isolated thumbnail image of a single layer. |
| `delete_marker` | timeline | ae | api_edit | false | true | حذف مارکر از کامپوزیشن یا لایه. Delete a marker by index or time. |
| `add_guide` | timeline | ae | api_edit | false | false | افزودن خط راهنما (Guide) افقی یا عمودی به کامپوزیشن. Add a horizontal or vertical guide to a composition. |
| `label_layers` | layer | ae | api_edit | false | false | تغییر رنگ لیبل لایه‌ها در تایم‌لاین (۰ تا ۱۶). Set After Effects label color index (0-16) on matching layers. |
| `organize_project_folders` | layer | ae | api_edit | false | false | مرتب‌سازی خودکار پنل Project در پوشه‌های استاندارد (Comps, Footage, Audio, Solids, Precomps). Auto-organize project items into clean folders. |
| `get_render_status` | read | ae | observe_only | true | false | بررسی وضعیت صف رندر افترافکت و فایل‌های خروجی. Get live Render Queue status and item progress. |
| `render_frame_to_image` | read | ae | observe_only | true | false | رندر یک فریم با کیفیت کامل و بازگرداندن تصویر به هوش مصنوعی. Render a frame to PNG and return image to agent. |
| `export_comp_as_video` | render | ae | full_access | false | true | افزودن کامپوزیشن به صف رندر با پریست ویدیو و شروع رندر (نیازمند تأیید کاربر). Queue and render composition to video file. |
| `export_comp_as_gif` | render | ae | full_access | false | true | آماده‌سازی خروجی رندر برای گیف/پریست سبک (نیازمند تأیید). Queue composition export for GIF/lightweight sequence. |
| `cancel_render` | render | ae | api_edit | false | false | توقف رندر در حال اجرا در Render Queue. Stop an active render in After Effects. |
| `show_plan_in_panel` | avatar | avatar | observe_only | true | false | نمایش برنامه گام‌به‌گام هوش مصنوعی در پنل MuseMotion برای کاربر. Display step-by-step AI plan inside the panel. |
| `show_progress` | avatar | avatar | observe_only | true | false | به‌روزرسانی نوار پیشرفت و پیام وضعیت زنده در پنل. Update live progress percentage and status message in panel. |
| `request_user_approval` | avatar | avatar | observe_only | true | false | نمایش کارت تأیید شفاف در پنل با پیش‌نمایش تغییرات برای گرفتن اجازه کاربر. Show rich approval card in panel. |
| `notify_user` | avatar | avatar | observe_only | true | false | ارسال پیام یا اعلان واضح به کاربر داخل گفت‌وگوی پنل. Send a clear notification message into the panel conversation. |
| `mouse_move` | computer | companion | full_access | false | true | حرکت نرم و قابل مشاهده نشانگر Muse روی صفحه (فقط در حالت Full Access). Smoothly move cursor to (x, y). |
| `mouse_click` | computer | companion | full_access | false | true | کلیک موس در مختصات مشخص (فقط در پنجره‌های مجاز). Click mouse button at (x, y). |
| `mouse_drag` | computer | companion | full_access | false | true | کشیدن و رهاکردن موس بین دو نقطه. Drag mouse from (fromX, fromY) to (toX, toY). |
| `press_keys` | computer | companion | full_access | false | true | فشردن کلید یا میانبر کیبورد (مثلاً ["ctrl","s"]). Press a key or hotkey combination. |
| `list_open_apps` | computer | companion | observe_only | true | false | فهرست برنامه‌ها و پنجره‌های باز سیستم. List open application windows. |
| `focus_app` | computer | companion | full_access | false | true | آوردن پنجره برنامه مجاز به پیش‌زمینه. Focus an allowed application window. |
| `open_file_dialog_helper` | computer | companion | full_access | false | true | وارد کردن مسیر فایل مجاز در دیالوگ بازکردن/ذخیره فایل سیستم. Safely type an allowed path into an active OS file dialog. |
| `project_health_report` | read | ae | observe_only | true | false | گزارش سلامت پروژه (فایل‌های گمشده، آیتم‌های استفاده‌نشده، کامپوزیشن‌های خالی و خطاهای Expression). Inspect project health and missing footage/unused items. |
| `delete_composition` | layer | ae | full_access | false | true | حذف یک کامپوزیشن از پروژه (نیازمند تأیید کاربر). Delete a composition from the project (requires approval). |
| `execute_plan` | effect | ae | api_edit | false | false | اجرای زنجیره‌ای چند دستور افترافکت در یک Undo Group واحد با گزارش هر مرحله و Rollback در صورت خطا. Execute ordered multi-step AE tool plan atomically in one Undo Group. |
| `get_project_snapshot` | read | ae | observe_only | true | false | گرفتن تصویر کامل ساختاری از پروژه، کامپوزیشن فعال، لایه‌ها، متن‌ها، فونت‌ها و تایم‌لاین برای تحلیل هوشمند. Return comprehensive structured snapshot of the AE project. |
| `find_layers` | read | ae | observe_only | true | false | جستجوی پیشرفته لایه‌ها بر اساس نام، نوع (text/av/shape/null/camera/light/adjustment)، متن، فونت یا افکت. Find layers across comps by criteria. |
| `replace_font_everywhere` | text | ae | api_edit | false | true | تغییر فونت در کل پروژه (با Dry Run و تأیید کاربر). Replace font across all compositions safely. |
| `apply_style_to_layers` | text | ae | api_edit | false | false | اعمال استایل یکپارچه (فونت، اندازه، رنگ، Opacity، Blend Mode) روی چند لایه هم‌زمان. Apply unified typography & visual style to target layers. |
| `list_layer_effects` | read | ae | observe_only | true | false | فهرست کامل افکت‌ها و پلاگین‌های نصب‌شده روی یک لایه همراه با matchName، وضعیت روشن/خاموش و مقادیر پارامترها. List all effects and 3rd-party plugins on a layer with parameters. |
| `toggle_effect_enabled` | effect | ae | api_edit | false | false | روشن یا خاموش کردن یک افکت/پلاگین یا همه افکت‌های یک لایه برای مقایسه A/B. Toggle enabled state of one or all effects on a layer. |
| `batch_set_effect_properties` | effect | ae | api_edit | false | false | تغییر هم‌زمان چند پارامتر یک افکت یا پلاگین شخص ثالث (مثل Deep Glow، Sapphire، Trapcode) در یک Undo Group. Batch set multiple parameters on an effect/plugin in one undo group. |
| `copy_effects_between_layers` | effect | ae | api_edit | false | false | کپی افکت‌ها و زنجیره پلاگین‌ها (با مقادیر و کی‌فریم‌ها و اکسپرشن‌ها) از یک لایه به لایه دیگر. Copy effects/plugins between layers or compositions. |
| `apply_ffx_preset` | effect | ae | api_edit | false | false | اعمال فایل پریست انیمیشن و افکت (.ffx) از مسیرهای مجاز سیستم روی لایه. Apply an .ffx preset file (restricted to allowedPaths) to a target layer. |
| `set_layer_time_remap` | layer | ae | api_edit | false | false | فعال/غیرفعال کردن Time Remapping، تغییر سرعت یا فریز کردن فریم یک لایه. Enable/disable Time Remap, adjust speed percent, or freeze frame. |
| `set_layer_3d` | layer | ae | api_edit | false | false | تنظیم سوئیچ‌های سه‌بعدی، Motion Blur، Collapse Transformation و Adjustment روی لایه. Toggle 3D layer, motion blur, collapse transformations, and adjustment switches. |
| `get_essential_graphics_properties` | read | ae | observe_only | true | false | خواندن فهرست کنترل‌های Essential Graphics / MOGRT در کامپوزیشن فعال. Read Essential Graphics / MOGRT template controllers for a composition. |
| `add_shape_operator` | layer | ae | api_edit | false | false | افزودن اپراتورهای Shape Layer مثل Trim Paths، Repeater، Wiggle Paths، Merge Paths و Rounded Corners. Add procedural operators to a Shape Layer. |
| `undo_last_action` | layer | ae | api_edit | false | false | برگرداندن آخرین عملیات انجام‌شده در After Effects با دستور بومی Undo. Undo the last 1..10 operations in After Effects. |

## MCP Resources

- `musemotion://project` (application/json) — Live metadata and structure of the currently open After Effects project.
- `musemotion://compositions` (application/json) — All compositions in the After Effects project with dimensions, fps, and duration.
- `musemotion://assets` (application/json) — All footage, audio, image, and solid assets in the After Effects project.
- `musemotion://fonts` (application/json) — All fonts currently used by text layers across the project.
- `musemotion://effects` (application/json) — Searchable list of installed built-in and 3rd-party effects in After Effects.
- `musemotion://status` (application/json) — Live connection status, heartbeat, access mode, capabilities, and avatar state.
- `musemotion://frame/current` (image/png) — Live PNG/JPEG image of the active composition at the current playhead time.
- `musemotion://comp/active` (application/json) — Metadata and settings of the currently active composition.
- `musemotion://layers/selected` (application/json) — Currently selected layers in the active composition.
- `musemotion://avatar` (application/json) — Current living avatar state, message, and settings.
- `musemotion://audit` (application/json) — Recent command execution history with all secrets redacted.
- `musemotion://chat/inbox` (application/json) — Pending free-form user chat messages sent from the After Effects MuseMotion panel waiting for AI reply.
- `musemotion://comp/{id}` (application/json) — Detailed metadata of composition {id}.
- `musemotion://comp/{id}/layers` (application/json) — All layers inside composition {id} with timing, transforms, and text/effect summary.

## MCP Prompts

- `analyze_and_animate_video` — تحلیل بصری و صوتی ویدیو و پیشنهاد/اجرای انیمیشن هوشمند. Inspect project, capture key frames, detect cuts/beats, and animate.
- `add_logical_zooms` — افزودن زوم‌های منطقی و نرم بر اساس ریتم و کات‌های ویدیو با Easy Ease روی Scale و Position.
- `sound_design_pass` — طراحی صدای همگام با ویدیو: کشف قله‌ها/بیت‌ها، مارکرگذاری، قراردادن SFX با گین و Fade.
- `fix_typography_everywhere` — یکپارچه‌سازی تایپوگرافی و تغییر فونت در کل پروژه با Dry Run و تأیید کاربر.
- `make_intro_animation` — ساخت اینترو و انیمیشن متن حرفه‌ای با Bounce و Pop-In و سطوح نور/سایه.
- `render_and_deliver` — آماده‌سازی خروجی رندر و بررسی وضعیت تا تکمیل فایل نهایی.
