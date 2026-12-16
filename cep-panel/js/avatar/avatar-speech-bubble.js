(function (global) {
  'use strict';

  var STATE_LABELS_FA = {
    idle: 'آماده',
    greeting: 'خوش‌آمدگویی',
    listening: 'گوش‌به‌زنگ',
    thinking: 'در حال تحلیل',
    talking: 'توضیح نتیجه',
    working: 'در حال اجرا',
    loading: 'در حال اتصال',
    approval: 'نیازمند تأیید',
    happy: 'خوشحال',
    excited: 'هیجان‌زده',
    surprised: 'متعجب',
    confused: 'هشدار / ابهام',
    sleepy: 'خواب‌آلود / آفلاین',
    love: 'تشکر',
    grumpy: 'متوقف / غرغرو',
    sad: 'خطای جدی',
    success: 'موفقیت'
  };

  var DEFAULT_MESSAGES = {
    idle: {
      personality: 'کنار پروژه‌ت هستم؛ هر وقت آماده بودی بگو.',
      technical: 'وضعیت: آماده به کار'
    },
    greeting: {
      personality: 'سلام! من Muse هستم، کنار پروژه‌ت نشستم.',
      technical: 'پنل MuseMotion آماده است.'
    },
    listening: {
      personality: 'کنار پروژه‌ت هستم و گوش می‌دم.',
      technical: 'متصل و آماده دریافت دستور'
    },
    thinking: {
      personality: 'دارم لایه‌ها و ساختار پروژه رو بررسی می‌کنم…',
      technical: 'در حال تحلیل پروژه و آماده‌سازی پیش‌نمایش…'
    },
    talking: {
      personality: 'فونت‌ها و تغییرهای پیشنهادی رو ببین؛ هنوز چیزی تغییر نکرده.',
      technical: 'پیش‌نمایش آماده بررسی است.'
    },
    working: {
      personality: 'دارم تغییرات رو با دقت اعمال می‌کنم…',
      technical: 'در حال اجرای دستور در After Effects…'
    },
    loading: {
      personality: 'دارم به پل ابری و افترافکت وصل می‌شم…',
      technical: 'در حال برقراری اتصال و ارسال Heartbeat…'
    },
    approval: {
      personality: 'تغییر آماده است؛ اگر تأیید کنی همین الان اعمالش می‌کنم.',
      technical: 'تغییر حساس در انتظار تأیید کاربر است.'
    },
    happy: {
      personality: 'عالی پیش رفت!',
      technical: 'واکنش مثبت ثبت شد.'
    },
    excited: {
      personality: 'فوق‌العاده شد! همه‌چیز با موفقیت انجام شد.',
      technical: 'عملیات بزرگ با موفقیت کامل انجام شد.'
    },
    surprised: {
      personality: 'عجب تغییری! بیا نتیجه‌اش رو ببین.',
      technical: 'تغییر گسترده شناسایی شد.'
    },
    confused: {
      personality: 'یه جای کار گیر کرد یا بعضی لایه‌ها قفل بودن، ولی پروژه سالمه.',
      technical: 'عملیات با هشدار غیرکشنده یا لایه ردشده تمام شد.'
    },
    sleepy: {
      personality: 'اتصال قطع شده… دارم چرت می‌زنم.',
      technical: 'ارتباط با Local Bridge برقرار نیست.'
    },
    love: {
      personality: 'دمت گرم! خوشحالم که کمک کرد.',
      technical: 'بازخورد مثبت کاربر دریافت شد.'
    },
    grumpy: {
      personality: 'متوقف شد.',
      technical: 'اجرا متوقف یا لغو شد.'
    },
    sad: {
      personality: 'یه خطای جدی پیش اومد؛ علتش رو پایین ببین.',
      technical: 'اجرای دستور با خطا متوقف شد.'
    },
    success: {
      personality: 'تموم شد!',
      technical: 'دستور با موفقیت اجرا شد.'
    }
  };

  function createAvatarSpeechBubble(options) {
    options = options || {};
    var containerEl = options.element || null;
    var textEl = options.textElement || null;
    var stateLabelEl = options.stateLabelElement || null;
    var audioHook = options.audioHook || null; // Reserved for future TTS/lip-sync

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

      // Future TTS / lip-sync hook (strictly silent in v1 unless user activates later)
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

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      createAvatarSpeechBubble: createAvatarSpeechBubble,
      STATE_LABELS_FA: STATE_LABELS_FA,
      DEFAULT_MESSAGES: DEFAULT_MESSAGES
    };
  } else {
    global.MuseMotionAvatarSpeechBubble = {
      create: createAvatarSpeechBubble,
      STATE_LABELS_FA: STATE_LABELS_FA,
      DEFAULT_MESSAGES: DEFAULT_MESSAGES
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
