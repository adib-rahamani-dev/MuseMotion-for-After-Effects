(function (global) {
  'use strict';

  var SEND_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>';
  var STOP_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

  function parseNaturalCommand(text, defaultDryRun) {
    var trimmed = String(text || '').trim();
    if (!trimmed) return null;

    if (trimmed.charAt(0) === '{') {
      try {
        var parsed = JSON.parse(trimmed);
        if (parsed && parsed.tool) return parsed;
      } catch (_e) {}
    }

    var lower = trimmed.toLowerCase();

    if (lower.indexOf('فونت') !== -1 && (lower.indexOf('ببین') !== -1 || lower.indexOf('لیست') !== -1 || lower.indexOf('فهرست') !== -1 || lower.indexOf('استفاده') !== -1 || lower === 'فونت‌های پروژه')) {
      return { tool: 'list_fonts_used', arguments: { scope: 'all_compositions' } };
    }

    var fontMatch = /([A-Za-z0-9_-]{3,}(?:-[A-Za-z0-9_]+)?)/.exec(trimmed);
    if ((lower.indexOf('فونت') !== -1 || lower.indexOf('font') !== -1) && fontMatch) {
      var scope = (lower.indexOf('همه') !== -1 || lower.indexOf('کل') !== -1 || lower.indexOf('پروژه') !== -1)
        ? 'all_compositions'
        : 'selected_layers';
      return {
        tool: 'set_font',
        arguments: { scope: scope, font: fontMatch[1], dryRun: Boolean(defaultDryRun) }
      };
    }

    if (lower.indexOf('انتخاب') !== -1 || lower.indexOf('selected') !== -1) {
      return { tool: 'get_selected_layers', arguments: {} };
    }
    if (lower.indexOf('فریم') !== -1 || lower.indexOf('عکس') !== -1 || lower.indexOf('frame') !== -1) {
      return { tool: 'capture_current_frame', arguments: {} };
    }
    if (lower.indexOf('کامپ') !== -1 || lower.indexOf('comp') !== -1) {
      return { tool: 'list_compositions', arguments: {} };
    }
    if (lower.indexOf('پلاگین') !== -1 || lower.indexOf('افکت') !== -1 || lower.indexOf('plugin') !== -1) {
      return { tool: 'list_installed_effects', arguments: { limit: 100 } };
    }
    if (lower.indexOf('تیتر') !== -1 || lower.indexOf('مرتب') !== -1) {
      return { tool: 'list_text_layers', arguments: { scope: 'active_composition' } };
    }
    if (lower.indexOf('لایه') !== -1 || lower.indexOf('layer') !== -1) {
      return { tool: 'list_layers', arguments: { scope: 'active_composition' } };
    }
    if (lower.indexOf('پروژه') !== -1 || lower.indexOf('اطلاعات') !== -1 || lower.indexOf('project') !== -1) {
      return { tool: 'get_project_info', arguments: {} };
    }

    return { unknownIntent: true, rawText: trimmed };
  }

  function createComposer(opts) {
    var inputEl = opts.inputEl;
    var sendBtn = opts.sendBtn;
    var circleEl = sendBtn.querySelector('.muse-send-circle') || sendBtn;
    var suggestionsEl = opts.suggestionsEl;
    var onSubmit = opts.onSubmit;
    var onStop = opts.onStop;
    var getDefaultDryRun = opts.getDefaultDryRun || function () { return false; };

    var isBusy = false;

    function setBusy(busy) {
      isBusy = Boolean(busy);
      sendBtn.classList.toggle('is-stop', isBusy);
      sendBtn.setAttribute('aria-label', isBusy ? 'توقف ایمن' : 'ارسال دستور');
      sendBtn.title = isBusy ? 'توقف ایمن' : 'ارسال';
      circleEl.innerHTML = isBusy ? STOP_SVG : SEND_SVG;
    }

    function submitText(textOverride) {
      if (isBusy) {
        if (onStop) onStop();
        return;
      }
      var text = textOverride !== undefined ? textOverride : inputEl.value;
      var trimmed = String(text || '').trim();
      if (!trimmed) return;
      if (textOverride === undefined) {
        inputEl.value = '';
        inputEl.style.height = 'auto';
      }
      var cmd = parseNaturalCommand(trimmed, getDefaultDryRun());
      onSubmit(trimmed, cmd);
    }

    inputEl.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        submitText();
      }
    });

    inputEl.addEventListener('input', function () {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 92) + 'px';
    });

    sendBtn.addEventListener('click', function () { submitText(); });

    if (suggestionsEl) {
      suggestionsEl.addEventListener('click', function (ev) {
        var btn = ev.target.closest('[data-prompt]');
        if (!btn) return;
        submitText(btn.getAttribute('data-prompt'));
      });
    }

    setBusy(false);
    return { setBusy: setBusy };
  }

  global.MuseUIComposer = { create: createComposer, parseNaturalCommand: parseNaturalCommand };
})(window);
