(function (global) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

  var CHAT_MODES = {
    chat: {
      id: 'chat',
      label: 'چت آزاد',
      placeholder: 'از Muse هر کاری در After Effects یا چت آزاد بخواه… (یا / بزن)',
      avatarHint: 'کنار پروژه‌ات هستم',
      suggestions: [
        { label: 'سلام خوبی؟', prompt: 'سلام خوبی؟' },
        { label: 'وضعیت پروژه', prompt: 'اطلاعات پروژه و کامپ فعال را بگو' },
        { label: 'فریم فعلی', prompt: 'تصویر فریم فعلی' },
        { label: 'فونت‌های پروژه', prompt: 'فونت‌های پروژه' }
      ]
    },
    plugins: {
      id: 'plugins',
      label: 'پلاگین و افکت',
      placeholder: 'نام پلاگین، Glow، Sapphire، Trapcode یا تنظیم افکت را بنویس…',
      avatarHint: 'آماده مدیریت پلاگین‌ها',
      suggestions: [
        { label: 'پلاگین‌های نصب‌شده', prompt: 'لیست پلاگین‌ها و افکت‌های نصب‌شده' },
        { label: 'افکت‌های لایه انتخاب‌شده', prompt: 'افکت‌های لایه انتخاب‌شده' },
        { label: 'کنترل‌های MOGRT', prompt: 'کنترل‌های Essential Graphics' },
        { label: 'افکت‌ها و ماسک‌ها', prompt: 'برای این لایه چه زنجیره افکتی پیشنهاد می‌دهی؟' }
      ]
    },
    motion: {
      id: 'motion',
      label: 'موشن و انیمیشن',
      placeholder: 'چه انیمیشن، Easy Ease، پریست یا Shape Layer می‌خواهی؟',
      avatarHint: 'آماده خلق موشن نرم',
      suggestions: [
        { label: 'لایه‌های انتخاب‌شده', prompt: 'لایه‌های انتخاب‌شده' },
        { label: 'لیست لایه‌ها', prompt: 'لیست لایه‌های کامپ فعال' },
        { label: 'لیست کامپ‌ها', prompt: 'لیست کامپوزیشن‌ها' },
        { label: 'پیشنهاد انیمیشن ورود', prompt: 'برای لایه انتخاب‌شده یک انیمیشن ورود مدرن با Easy Ease پیشنهاد بده و بزن' }
      ]
    },
    type: {
      id: 'type',
      label: 'تایپوگرافی',
      placeholder: 'فونت، اندازه، رنگ، انیمیت متن یا جایگزینی سراسری…',
      avatarHint: 'آماده مرتب‌سازی تایپوگرافی',
      suggestions: [
        { label: 'فونت‌های پروژه', prompt: 'فونت‌های پروژه' },
        { label: 'لایه‌های متنی', prompt: 'لیست لایه‌های متنی' },
        { label: 'بررسی متن‌ها', prompt: 'تیترهای کامپ فعال را بررسی کن' },
        { label: 'تغییر فونت Vazirmatn', prompt: 'تغییر فونت به Vazirmatn-Bold در همه کامپ‌ها' }
      ]
    },
    audio: {
      id: 'audio',
      label: 'صدا و بیت',
      placeholder: 'فایل صوتی، تشخیص بیت، مارکرگذاری یا SFX…',
      avatarHint: 'گوشم به ریتم پروژه‌ات است',
      suggestions: [
        { label: 'فایل‌های صوتی', prompt: 'فایل‌های صوتی پروژه' },
        { label: 'مارکرهای تایم‌لاین', prompt: 'لیست مارکرها' },
        { label: 'تشخیص بیت', prompt: 'روی موسیقی پروژه بیت‌ها را پیدا کن و مارکر بگذار' },
        { label: 'طراحی صدای اینترو', prompt: 'برای کات‌های کامپ فعال یک صداگذاری حرفه‌ای پیشنهاد بده' }
      ]
    },
    render: {
      id: 'render',
      label: 'رندر و سلامت',
      placeholder: 'گزارش سلامت، اسنپ‌شات، صف رندر یا گرفتن فریم…',
      avatarHint: 'آماده بررسی و خروجی',
      suggestions: [
        { label: 'سلامت پروژه', prompt: 'گزارش سلامت پروژه' },
        { label: 'اسنپ‌شات کامل', prompt: 'اسنپ‌شات کامل پروژه' },
        { label: 'صف رندر', prompt: 'وضعیت صف رندر' },
        { label: 'تصویر فریم فعلی', prompt: 'تصویر فریم فعلی' }
      ]
    },
    desktop: {
      id: 'desktop',
      label: 'کنترل دسکتاپ',
      placeholder: 'عملیات هدایت‌شده داخل پنجره After Effects…',
      avatarHint: 'حالت کنترل هوشمند صفحه',
      suggestions: [
        { label: 'اطلاعات پروژه', prompt: 'اطلاعات پروژه' },
        { label: 'پنجره After Effects', prompt: 'وضعیت پنجره‌ها و صفحه را بررسی کن' },
        { label: 'تصویر صفحه', prompt: 'از پنجره فعلی اسکرین‌شات بگیر' },
        { label: 'لیست کامپ‌ها', prompt: 'لیست کامپوزیشن‌ها' }
      ]
    }
  };

  var SLASH_COMMANDS = [
    { cmd: '/plugins', desc: 'فهرست پلاگین‌ها و افکت‌های نصب‌شده', prompt: 'لیست پلاگین‌ها و افکت‌های نصب‌شده' },
    { cmd: '/effects', desc: 'نمایش افکت‌های روی لایه انتخاب‌شده', prompt: 'افکت‌های لایه انتخاب‌شده' },
    { cmd: '/comp', desc: 'فهرست کامپوزیشن‌های پروژه', prompt: 'لیست کامپوزیشن‌ها' },
    { cmd: '/layers', desc: 'لایه‌های کامپ فعال', prompt: 'لیست لایه‌های کامپ فعال' },
    { cmd: '/selected', desc: 'لایه‌های انتخاب‌شده', prompt: 'لایه‌های انتخاب‌شده' },
    { cmd: '/fonts', desc: 'فونت‌های استفاده‌شده در کل پروژه', prompt: 'فونت‌های پروژه' },
    { cmd: '/audio', desc: 'فایل‌های صوتی پروژه', prompt: 'فایل‌های صوتی پروژه' },
    { cmd: '/markers', desc: 'لیست مارکرهای تایم‌لاین', prompt: 'لیست مارکرها' },
    { cmd: '/frame', desc: 'گرفتن تصویر فریم فعلی', prompt: 'تصویر فریم فعلی' },
    { cmd: '/egp', desc: 'کنترل‌های Essential Graphics / MOGRT', prompt: 'کنترل‌های Essential Graphics' },
    { cmd: '/health', desc: 'گزارش سلامت پروژه (فایل‌های گمشده، فونت‌ها و…)', prompt: 'گزارش سلامت پروژه' },
    { cmd: '/snapshot', desc: 'دریافت اسنپ‌شات کامل ساختار پروژه', prompt: 'اسنپ‌شات کامل پروژه' },
    { cmd: '/render', desc: 'بررسی وضعیت صف رندر', prompt: 'وضعیت صف رندر' },
    { cmd: '/clear', desc: 'پاک کردن تاریخچه و شروع مکالمه جدید', localAction: 'clear' },
    { cmd: '/voice', desc: 'روشن/خاموش کردن گفتگوی صوتی زنده', localAction: 'voice' }
  ];

  function buildSendIcon() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', '12'); line.setAttribute('y1', '19');
    line.setAttribute('x2', '12'); line.setAttribute('y2', '5');
    var poly = document.createElementNS(SVG_NS, 'polyline');
    poly.setAttribute('points', '5 12 12 5 19 12');
    svg.appendChild(line);
    svg.appendChild(poly);
    return svg;
  }

  function buildStopIcon() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    var rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '6'); rect.setAttribute('y', '6');
    rect.setAttribute('width', '12'); rect.setAttribute('height', '12');
    rect.setAttribute('rx', '2.5');
    svg.appendChild(rect);
    return svg;
  }

  function parseNaturalCommand(text, defaultDryRun) {
    var trimmed = String(text || '').trim();
    if (!trimmed) return null;

    var lower = trimmed.toLowerCase();

    if (lower.indexOf('سلامت پروژه') !== -1 || lower.indexOf('project health') !== -1) {
      return { tool: 'project_health_report', arguments: {} };
    }
    if (lower.indexOf('اسنپ‌شات') !== -1 || lower.indexOf('اسنپ شات') !== -1 || lower.indexOf('snapshot') !== -1) {
      return { tool: 'get_project_snapshot', arguments: {} };
    }
    if (lower.indexOf('essential graphics') !== -1 || lower.indexOf('mogrt') !== -1) {
      return { tool: 'get_essential_graphics_properties', arguments: {} };
    }
    if (lower.indexOf('افکت‌های لایه') !== -1 || lower.indexOf('افکت های لایه') !== -1 || lower.indexOf('layer effects') !== -1) {
      return { tool: 'list_layer_effects', arguments: {} };
    }
    if (lower.indexOf('صف رندر') !== -1 || lower.indexOf('render queue') !== -1) {
      return { tool: 'list_render_queue', arguments: {} };
    }
    if (lower.indexOf('صدا') !== -1 || lower.indexOf('صوتی') !== -1 || lower.indexOf('آهنگ') !== -1 || lower.indexOf('audio') !== -1) {
      if (lower.indexOf('بیت') === -1 && lower.indexOf('طراحی') === -1 && lower.indexOf('پیشنهاد') === -1) {
        return { tool: 'list_project_assets', arguments: { type: 'audio' } };
      }
    }
    if (lower.indexOf('فونت') !== -1 && (lower.indexOf('ببین') !== -1 || lower.indexOf('لیست') !== -1 || lower.indexOf('فهرست') !== -1 || lower.indexOf('استفاده') !== -1 || lower === 'فونت‌های پروژه')) {
      return { tool: 'list_fonts_used', arguments: { scope: 'all_compositions' } };
    }

    var fontMatch = /([A-Za-z0-9_-]{3,}(?:-[A-Za-z0-9_]+)?)/.exec(trimmed);
    if ((lower.indexOf('فونت') !== -1 || lower.indexOf('font') !== -1) && fontMatch && lower.indexOf('پیشنهاد') === -1) {
      var scope = (lower.indexOf('همه') !== -1 || lower.indexOf('کل') !== -1 || lower.indexOf('پروژه') !== -1)
        ? 'all_compositions'
        : 'selected_layers';
      return {
        tool: 'set_font',
        arguments: { scope: scope, font: fontMatch[1], dryRun: Boolean(defaultDryRun) }
      };
    }

    if (lower.indexOf('انتخاب') !== -1 && lower.indexOf('پیشنهاد') === -1 && lower.indexOf('افکت') === -1 && lower.indexOf('انیمیشن') === -1) {
      return { tool: 'get_selected_layers', arguments: {} };
    }
    if (lower === 'selected' || lower === 'لایه‌های انتخاب‌شده') {
      return { tool: 'get_selected_layers', arguments: {} };
    }
    if ((lower.indexOf('فریم') !== -1 || lower.indexOf('frame') !== -1) && lower.indexOf('همراه') === -1 && lower.indexOf('پیشنهاد') === -1) {
      return { tool: 'capture_current_frame', arguments: {} };
    }
    if ((lower.indexOf('مارکر') !== -1 || lower.indexOf('marker') !== -1) && lower.indexOf('بیت') === -1 && lower.indexOf('بگذار') === -1) {
      return { tool: 'list_markers', arguments: {} };
    }
    if ((lower.indexOf('کامپ') !== -1 || lower.indexOf('comp') !== -1) && (lower.indexOf('لیست') !== -1 || lower.indexOf('list') !== -1)) {
      return { tool: 'list_compositions', arguments: {} };
    }
    if ((lower.indexOf('پلاگین') !== -1 || lower.indexOf('افکت') !== -1 || lower.indexOf('plugin') !== -1) && (lower.indexOf('نصب') !== -1 || lower.indexOf('لیست') !== -1)) {
      return { tool: 'list_installed_effects', arguments: { limit: 100 } };
    }
    if (lower === 'لیست لایه‌های متنی' || (lower.indexOf('تیتر') !== -1 && lower.indexOf('مرتب') !== -1)) {
      return { tool: 'list_text_layers', arguments: { scope: 'active_composition' } };
    }
    if (lower === 'لیست لایه‌های کامپ فعال' || lower === 'لیست لایه‌ها') {
      return { tool: 'list_layers', arguments: { scope: 'active_composition' } };
    }
    if (lower === 'اطلاعات پروژه' || lower === 'وضعیت پروژه') {
      return { tool: 'get_project_info', arguments: {} };
    }

    return { unknownIntent: true, rawText: trimmed };
  }

  function createComposer(opts) {
    var inputEl = opts.inputEl;
    var sendBtn = opts.sendBtn;
    var circleEl = sendBtn.querySelector('.muse-send-circle') || sendBtn;
    var suggestionsEl = opts.suggestionsEl;
    var slashMenuEl = opts.slashMenuEl || null;
    var onSubmit = opts.onSubmit;
    var onStop = opts.onStop;
    var onLocalAction = opts.onLocalAction || function () {};
    var getDefaultDryRun = opts.getDefaultDryRun || function () { return false; };

    var isBusy = false;
    var currentMode = 'chat';

    function setBusy(busy) {
      isBusy = Boolean(busy);
      sendBtn.classList.toggle('is-stop', isBusy);
      sendBtn.setAttribute('aria-label', isBusy ? 'توقف اضطراری' : 'ارسال دستور');
      sendBtn.title = isBusy ? 'توقف اضطراری' : 'ارسال';
      while (circleEl.firstChild) circleEl.removeChild(circleEl.firstChild);
      circleEl.appendChild(isBusy ? buildStopIcon() : buildSendIcon());
    }

    function autoResize() {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 108) + 'px';
    }

    function hideSlashMenu() {
      if (slashMenuEl) slashMenuEl.classList.add('hidden');
    }

    function renderSlashMenu(query) {
      if (!slashMenuEl) return;
      var q = String(query || '').toLowerCase();
      var cleanQ = q.charAt(0) === '/' ? q.slice(1) : q;
      var matches = SLASH_COMMANDS.filter(function (c) {
        return !q || c.cmd.indexOf(q) === 0 || c.desc.toLowerCase().indexOf(cleanQ) !== -1;
      });
      if (matches.length === 0) {
        hideSlashMenu();
        return;
      }
      while (slashMenuEl.firstChild) slashMenuEl.removeChild(slashMenuEl.firstChild);
      for (var i = 0; i < matches.length; i++) {
        (function (item) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'muse-slash-item';
          var cmdSpan = document.createElement('span');
          cmdSpan.className = 'muse-slash-cmd';
          cmdSpan.setAttribute('dir', 'ltr');
          cmdSpan.textContent = item.cmd;
          var descSpan = document.createElement('span');
          descSpan.className = 'muse-slash-desc';
          descSpan.textContent = item.desc;
          btn.appendChild(cmdSpan);
          btn.appendChild(descSpan);
          btn.addEventListener('click', function () {
            hideSlashMenu();
            inputEl.value = '';
            autoResize();
            if (item.localAction) {
              onLocalAction(item.localAction);
            } else {
              submitText(item.prompt);
            }
          });
          slashMenuEl.appendChild(btn);
        })(matches[i]);
      }
      slashMenuEl.classList.remove('hidden');
    }

    function renderSuggestions(list) {
      if (!suggestionsEl) return;
      while (suggestionsEl.firstChild) suggestionsEl.removeChild(suggestionsEl.firstChild);
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'muse-suggestion-chip';
        btn.setAttribute('data-prompt', s.prompt);
        btn.textContent = s.label;
        suggestionsEl.appendChild(btn);
      }
    }

    function setMode(modeId) {
      var def = CHAT_MODES[modeId] || CHAT_MODES.chat;
      currentMode = def.id;
      inputEl.placeholder = def.placeholder;
      renderSuggestions(def.suggestions);
      return def;
    }

    function submitText(textOverride, meta) {
      if (isBusy) {
        if (onStop) onStop();
        return;
      }
      hideSlashMenu();
      var text = textOverride !== undefined ? textOverride : inputEl.value;
      var trimmed = String(text || '').trim();
      if (!trimmed) return;

      // Handle exact slash command typed directly
      if (trimmed.charAt(0) === '/') {
        var tok = trimmed.split(/\s+/)[0].toLowerCase();
        for (var i = 0; i < SLASH_COMMANDS.length; i++) {
          if (SLASH_COMMANDS[i].cmd === tok) {
            if (textOverride === undefined) {
              inputEl.value = '';
              autoResize();
            }
            if (SLASH_COMMANDS[i].localAction) {
              onLocalAction(SLASH_COMMANDS[i].localAction);
              return;
            }
            trimmed = SLASH_COMMANDS[i].prompt;
            break;
          }
        }
      }

      if (textOverride === undefined) {
        inputEl.value = '';
        autoResize();
      }
      var cmd = parseNaturalCommand(trimmed, getDefaultDryRun());
      onSubmit(trimmed, cmd, Object.assign({ mode: currentMode }, meta || {}));
    }

    inputEl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') {
        hideSlashMenu();
        return;
      }
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        submitText();
      }
    });

    inputEl.addEventListener('input', function () {
      autoResize();
      var v = inputEl.value;
      if (v.charAt(0) === '/' && v.indexOf(' ') === -1) {
        renderSlashMenu(v);
      } else {
        hideSlashMenu();
      }
    });

    sendBtn.addEventListener('click', function () { submitText(); });

    if (suggestionsEl) {
      suggestionsEl.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-prompt]');
        if (!btn) return;
        submitText(btn.getAttribute('data-prompt'));
      });
    }

    document.addEventListener('click', function (ev) {
      if (slashMenuEl && !slashMenuEl.contains(ev.target) && ev.target !== inputEl) {
        if (!ev.target.closest || !ev.target.closest('#btnSlashMenu')) {
          hideSlashMenu();
        }
      }
    });

    setMode('chat');
    setBusy(false);

    return {
      setBusy: setBusy,
      setMode: setMode,
      getMode: function () { return currentMode; },
      submitText: submitText,
      setInputValue: function (val) {
        inputEl.value = String(val || '');
        autoResize();
      },
      toggleSlashMenu: function () {
        if (!slashMenuEl) return;
        if (slashMenuEl.classList.contains('hidden')) renderSlashMenu('');
        else hideSlashMenu();
      }
    };
  }

  global.MuseUIComposer = {
    create: createComposer,
    parseNaturalCommand: parseNaturalCommand,
    CHAT_MODES: CHAT_MODES,
    SLASH_COMMANDS: SLASH_COMMANDS
  };
})(window);
