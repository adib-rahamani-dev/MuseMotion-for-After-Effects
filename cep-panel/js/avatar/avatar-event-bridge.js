(function (global) {
  'use strict';

  function createAvatarEventBridge(stateMachine, options) {
    options = options || {};

    function safeDispatch(evt) {
      try {
        return stateMachine.dispatch(evt);
      } catch (_err) {
        return { accepted: false };
      }
    }

    function onPanelInit() {
      stateMachine.setBaseline('idle', 'آماده‌ام، چی رو درست کنم؟');
      safeDispatch({
        state: 'greeting',
        message: 'سلام! آماده‌ام، چی رو درست کنم؟',
        technicalMessage: 'پنل MuseMotion آماده است.',
        durationMs: 2200,
        priority: 40
      });
    }

    function onConnecting(isReconnect) {
      safeDispatch({
        state: 'loading',
        message: isReconnect ? 'اتصال قطع شد، دارم دوباره وصل می‌شم…' : 'دارم وصل می‌شم…',
        technicalMessage: isReconnect ? 'در حال تلاش برای اتصال مجدد به Bridge…' : 'در حال اتصال به Bridge…',
        priority: 65,
        durationMs: 0
      });
    }

    function onConnected() {
      stateMachine.setBaseline('listening', 'گوش به زنگم؛ دستور بعدی چیه؟');
      safeDispatch({
        state: 'success',
        message: 'وصل شدم! آماده‌ام.',
        technicalMessage: 'اتصال به Local Bridge برقرار شد.',
        durationMs: 1400,
        priority: 45,
        force: true
      });
    }

    function onDisconnected(reason) {
      stateMachine.setBaseline('sleepy', 'اتصال قطع شده');
      safeDispatch({
        state: 'sleepy',
        message: 'اتصال قطع شده',
        technicalMessage: 'اتصال با Bridge قطع شد' + (reason ? ' (' + reason + ')' : ''),
        durationMs: 0,
        priority: 60,
        force: true
      });
    }

    function onCommandReceived(cmd) {
      var isDryRun = Boolean(cmd && cmd.arguments && cmd.arguments.dryRun);
      safeDispatch({
        state: 'thinking',
        message: isDryRun ? 'دارم پیش‌نمایش تغییرات رو بررسی می‌کنم…' : 'دارم پروژه رو بررسی می‌کنم…',
        technicalMessage: (isDryRun ? '[Dry Run] ' : '') + 'تحلیل دستور ' + (cmd && cmd.tool ? cmd.tool : ''),
        durationMs: 0,
        priority: 60
      });
    }

    function onCommandStarted(cmd, progress) {
      var isDryRun = Boolean(cmd && cmd.arguments && cmd.arguments.dryRun);
      if (isDryRun) {
        onCommandReceived(cmd);
        return;
      }
      safeDispatch({
        state: 'working',
        message: 'دارم انجامش می‌دم، دست نزن به چیزی!',
        technicalMessage: 'در حال اجرا: ' + (cmd && cmd.tool ? cmd.tool : ''),
        progress: typeof progress === 'number' ? progress : null,
        durationMs: 0,
        priority: 70
      });
    }

    function onCommandProgress(progress, message) {
      safeDispatch({
        state: 'working',
        message: message || 'دارم انجامش می‌دم…',
        technicalMessage: 'پیشرفت عملیات',
        progress: progress,
        durationMs: 0,
        priority: 70
      });
    }

    function onApprovalRequired(cmd, count) {
      var label = cmd && cmd.tool ? cmd.tool : 'عملیات حساس';
      stateMachine.setApprovalPending(
        true,
        'برای اجرای ' + label + ' تأییدت رو لازم دارم.' + (count > 1 ? ' (' + count + ' دستور در صف)' : '')
      );
    }

    function onApprovalCleared() {
      stateMachine.setApprovalPending(false);
    }

    function onCommandFinished(cmd, result) {
      result = result || {};
      var changed = Number(result.changed || 0);
      var skipped = Number(result.skipped || 0);
      var warnings = Array.isArray(result.warnings) ? result.warnings : [];

      if (result.status === 'failed') {
        var err = result.error || {};
        var errMsg = err.message || result.summary || 'خطای نامشخص در اجرا';
        safeDispatch({
          state: 'sad',
          message: 'خطا رخ داد: ' + errMsg + ' — پروژه دست‌نخورده ماند یا جزئیات را بررسی کنید.',
          technicalMessage: '[' + (err.code || 'ERROR') + '] ' + errMsg,
          durationMs: 5500,
          priority: 80,
          force: true
        });
        return;
      }

      if (result.status === 'cancelled') {
        safeDispatch({
          state: 'grumpy',
          message: 'دستور لغو شد.',
          technicalMessage: result.summary || 'Command cancelled.',
          durationMs: 2500,
          priority: 60
        });
        return;
      }

      if (result.dryRun) {
        safeDispatch({
          state: 'talking',
          message: 'قبل از اجرا، این تغییرها رو ببین: ' + (result.plannedChanges || 0) + ' مورد آماده تغییر.',
          technicalMessage: result.summary || 'پیش‌نمایش Dry Run آماده شد.',
          durationMs: 4200,
          priority: 55
        });
        return;
      }

      if (skipped > 0 || warnings.length > 0) {
        safeDispatch({
          state: 'confused',
          message: changed + ' مورد انجام شد، ولی ' + skipped + ' مورد رد شد (مثل لایه قفل‌شده).',
          technicalMessage: result.summary || (changed + ' changed, ' + skipped + ' skipped.'),
          durationMs: 4500,
          priority: 55
        });
        return;
      }

      if (cmd && cmd.tool === 'start_render') {
        safeDispatch({
          state: 'excited',
          message: 'رندر با موفقیت کامل شد!',
          technicalMessage: result.summary || 'Render completed.',
          durationMs: 3600,
          priority: 52
        });
        return;
      }

      if (changed >= 25) {
        safeDispatch({
          state: 'surprised',
          message: 'واو! ' + changed + ' تغییر یکجا انجام شد!',
          technicalMessage: result.summary || (changed + ' layers updated.'),
          durationMs: 2400,
          priority: 50
        });
        return;
      }

      if (changed >= 8) {
        safeDispatch({
          state: 'excited',
          message: 'تموم شد! ' + changed + ' مورد با موفقیت تغییر کرد.',
          technicalMessage: result.summary || (changed + ' layers updated.'),
          durationMs: 3200,
          priority: 50
        });
        return;
      }

      safeDispatch({
        state: 'success',
        message: changed > 0 ? ('تموم شد. ' + changed + ' مورد تغییر کرد.') : (result.summary || 'انجام شد!'),
        technicalMessage: result.summary || 'Completed.',
        durationMs: 2600,
        priority: 45
      });
    }

    function onEmergencyStop(active) {
      stateMachine.setEmergencyStop(active);
    }

    function onUserPositiveFeedback() {
      safeDispatch({
        state: 'love',
        message: 'خوشحالم که راضی بودی!',
        technicalMessage: 'واکنش مثبت کاربر',
        durationMs: 2600,
        priority: 40
      });
    }

    function onUserDoubleClick() {
      var cur = stateMachine.getState();
      var reaction = cur.state === 'idle' || cur.state === 'listening' ? 'happy' : 'greeting';
      safeDispatch({
        state: reaction,
        message: reaction === 'happy' ? 'حالم خوبه! آماده‌ام برای کار بعدی.' : 'سلام دوباره!',
        technicalMessage: 'واکنش تعاملی آواتار',
        durationMs: 2200,
        priority: 40
      });
    }

    function handleExternalAvatarEvent(evt) {
      if (!evt || typeof evt !== 'object') return { ok: false, error: 'Invalid event payload' };
      var res = safeDispatch({
        state: evt.state,
        message: evt.message,
        technicalMessage: evt.technicalMessage || evt.message,
        progress: evt.progress,
        durationMs: evt.durationMs,
        priority: evt.priority,
        force: Boolean(evt.force)
      });
      return { ok: res.accepted, state: res.state || stateMachine.getState(), reason: res.reason };
    }

    return {
      onPanelInit: onPanelInit,
      onConnecting: onConnecting,
      onConnected: onConnected,
      onDisconnected: onDisconnected,
      onCommandReceived: onCommandReceived,
      onCommandStarted: onCommandStarted,
      onCommandProgress: onCommandProgress,
      onApprovalRequired: onApprovalRequired,
      onApprovalCleared: onApprovalCleared,
      onCommandFinished: onCommandFinished,
      onEmergencyStop: onEmergencyStop,
      onUserPositiveFeedback: onUserPositiveFeedback,
      onUserDoubleClick: onUserDoubleClick,
      handleExternalAvatarEvent: handleExternalAvatarEvent
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createAvatarEventBridge: createAvatarEventBridge };
  } else {
    global.MuseMotionAvatarEventBridge = { create: createAvatarEventBridge };
  }
})(typeof window !== 'undefined' ? window : globalThis);
