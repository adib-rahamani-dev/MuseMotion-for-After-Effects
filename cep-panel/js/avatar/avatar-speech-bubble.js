(function (global) {
  'use strict';

  var STATE_LABELS_FA = {
    idle: 'حاضر و آماده',
    greeting: 'خوش‌آمدگویی',
    listening: 'گوش‌به‌زنگ',
    looking: 'در حال بررسی صفحه',
    thinking: 'در حال تحلیل',
    talking: 'توضیح نتیجه',
    working: 'در حال اجرا',
    loading: 'در حال اتصال',
    moving_cursor: 'حرکت نشانگر',
    clicking: 'کلیک روی هدف',
    dragging: 'کشیدن لایه',
    typing: 'در حال تایپ',
    approval: 'نیازمند تأیید',
    waiting_approval: 'نیازمند تأیید',
    happy: 'خوشحال',
    excited: 'هیجان‌زده',
    surprised: 'متعجب',
    confused: 'هشدار',
    sleepy: 'استراحت',
    offline: 'آفلاین',
    paused: 'مکث موقت',
    emergency_stopped: 'توقف اضطراری',
    love: 'تشکر',
    grumpy: 'متوقف',
    sad: 'خطا',
    error: 'خطا',
    success: 'انجام شد'
  };

  var DEFAULT_MESSAGES = {
    idle: {
      personality: 'کنار پروژه‌ات هستم',
      technical: 'وضعیت: آماده به کار'
    },
    greeting: {
      personality: 'سلام! کنار پروژه‌ات هستم.',
      technical: 'پنل Muse آماده است.'
    },
    listening: {
      personality: 'کنار پروژه‌ات هستم',
      technical: 'متصل و آماده دریافت دستور'
    },
    looking: {
      personality: 'دارم پروژه و صفحه را با دقت می‌بینم…',
      technical: 'در حال مشاهده وضعیت فعلی…'
    },
    thinking: {
      personality: 'دارم لایه‌ها و جزئیات را بررسی می‌کنم…',
      technical: 'در حال تحلیل و آماده‌سازی پیش‌نمایش…'
    },
    talking: {
      personality: 'پیش‌نمایش آماده است؛ هنوز چیزی تغییر نکرده.',
      technical: 'پیش‌نمایش آماده بررسی است.'
    },
    working: {
      personality: 'دارم با دقت روی پروژه کار می‌کنم…',
      technical: 'در حال اجرای دستور در After Effects…'
    },
    moving_cursor: {
      personality: 'دارم نشانگر را به سمت هدف می‌برم…',
      technical: 'در حال حرکت نشانگر ماوس…'
    },
    clicking: {
      personality: 'دارم هدف را انتخاب می‌کنم…',
      technical: 'در حال کلیک روی هدف…'
    },
    dragging: {
      personality: 'دارم لایه را جابه‌جا می‌کنم…',
      technical: 'در حال کشیدن (Drag)…'
    },
    typing: {
      personality: 'دارم متن را تایپ می‌کنم…',
      technical: 'در حال ارسال ورودی کیبورد…'
    },
    loading: {
      personality: 'در حال برقراری اتصال امن…',
      technical: 'در حال اتصال…'
    },
    approval: {
      personality: 'برای این تغییر تأییدت را لازم دارم.',
      technical: 'تغییر حساس در انتظار تأیید کاربر است.'
    },
    waiting_approval: {
      personality: 'برای این تغییر تأییدت را لازم دارم.',
      technical: 'تغییر حساس در انتظار تأیید کاربر است.'
    },
    happy: {
      personality: 'عالی پیش رفت!',
      technical: 'واکنش مثبت ثبت شد.'
    },
    excited: {
      personality: 'فوق‌العاده شد! همه‌چیز انجام شد.',
      technical: 'عملیات کامل شد.'
    },
    surprised: {
      personality: 'عجب تغییری! بیا نتیجه‌اش را ببین.',
      technical: 'تغییر گسترده انجام شد.'
    },
    confused: {
      personality: 'بعضی لایه‌ها قفل بودند و رد شدند؛ بقیه انجام شد.',
      technical: 'عملیات با هشدار غیرکشنده تمام شد.'
    },
    sleepy: {
      personality: 'فعلاً آرام کنار پروژه‌ات استراحت می‌کنم.',
      technical: 'حالت استراحت'
    },
    offline: {
      personality: 'اتصال برقرار نیست؛ هر وقت وصل شدی ادامه می‌دهیم.',
      technical: 'آفلاین'
    },
    paused: {
      personality: 'مکث کردم؛ کنترل کاملاً دست شماست.',
      technical: 'اجرا متوقف موقت (Paused)'
    },
    emergency_stopped: {
      personality: 'توقف اضطراری فعال شد؛ همه کنترل‌ها آزاد شدند.',
      technical: 'Emergency Stop فعال است.'
    },
    love: {
      personality: 'خوشحالم که کمک کرد!',
      technical: 'بازخورد مثبت ثبت شد.'
    },
    grumpy: {
      personality: 'متوقف شد.',
      technical: 'اجرا متوقف یا لغو شد.'
    },
    sad: {
      personality: 'خطایی پیش آمد؛ پروژه دست‌نخورده یا قابل بازگشت است.',
      technical: 'اجرای دستور با خطا متوقف شد.'
    },
    error: {
      personality: 'خطایی پیش آمد؛ جزئیات را پایین ببین.',
      technical: 'خطای اجرا'
    },
    success: {
      personality: 'انجام شد!',
      technical: 'دستور با موفقیت اجرا شد.'
    }
  };

  function createAvatarSpeechBubble(options) {
    options = options || {};
    var containerEl = options.element || null;
    var textEl = options.textElement || null;
    var stateLabelEl = options.stateLabelElement || null;
    var audioHook = options.audioHook || null;

    function resolveMessage(stateObj, settings) {
      var st = (stateObj && stateObj.state) || 'idle';
      var usePersonality = !settings || settings.personalityMessages !== false;
      var msg = usePersonality
        ? (stateObj.message || (DEFAULT_MESSAGES[st] && DEFAULT_MESSAGES[st].personality) || '')
        : (stateObj.technicalMessage || stateObj.message || (DEFAULT_MESSAGES[st] && DEFAULT_MESSAGES[st].technical) || '');

      if (typeof stateObj.progress === 'number' && isFinite(stateObj.progress)) {
        msg = msg + ' (' + Math.round(stateObj.progress) + '٪)';
      }
      return msg;
    }

    function render(stateObj, settings) {
      var st = (stateObj && stateObj.state) || 'idle';
      var msg = resolveMessage(stateObj, settings);
      var visible = !settings || (settings.enabled !== false && settings.showSpeechBubble !== false);

      if (containerEl) {
        containerEl.classList.toggle('hidden', !visible || !msg);
      }
      if (textEl) {
        textEl.textContent = msg;
      }
      if (stateLabelEl) {
        stateLabelEl.textContent = STATE_LABELS_FA[st] || st;
      }

      if (audioHook && settings && settings.soundEnabled === true && st === 'talking') {
        try { audioHook({ text: msg, volume: settings.volume }); } catch (_e) {}
      }

      return { visible: visible, message: msg, stateLabel: STATE_LABELS_FA[st] || st };
    }

    return {
      STATE_LABELS_FA: STATE_LABELS_FA,
      DEFAULT_MESSAGES: DEFAULT_MESSAGES,
      resolveMessage: resolveMessage,
      render: render
    };
  }

  var exported = {
    create: createAvatarSpeechBubble,
    createAvatarSpeechBubble: createAvatarSpeechBubble,
    STATE_LABELS_FA: STATE_LABELS_FA,
    DEFAULT_MESSAGES: DEFAULT_MESSAGES
  };
  global.MuseMotionAvatarSpeechBubble = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
