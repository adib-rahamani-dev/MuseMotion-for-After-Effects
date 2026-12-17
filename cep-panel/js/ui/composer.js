(function (global) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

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
    line.setAttribute('x1', '22'); line.setAttribute('y1', '2');
    line.setAttribute('x2', '11'); line.setAttribute('y2', '13');
    var poly = document.createElementNS(SVG_NS, 'polygon');
    poly.setAttribute('points', '22 2 15 22 11 13 2 9 22 2');
    svg.appendChild(line);
    svg.appendChild(poly);
    return svg;
  }

  function buildStopIcon() {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    var rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', '6'); rect.setAttribute('y', '6');
    rect.setAttribute('width', '12'); rect.setAttribute('height', '12');
    rect.setAttribute('rx', '2');
    svg.appendChild(rect);
    return svg;
  }

  function parseNaturalCommand(text, defaultDryRun) {
    var trimmed = String(text || '').trim();
    if (!trimmed) return null;

    var lower = trimmed.toLowerCase();

    if (lower.indexOf('صدا') !== -1 || lower.indexOf('صوتی') !== -1 || lower.indexOf('آهنگ') !== -1 || lower.indexOf('audio') !== -1) {
      return { tool: 'list_project_assets', arguments: { type: 'audio' } };
    }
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
    if (lower.indexOf('مارکر') !== -1 || lower.indexOf('marker') !== -1) {
      return { tool: 'list_markers', arguments: {} };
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
      sendBtn.setAttribute('aria-label', isBusy ? 'توقف اضطراری' : 'ارسال دستور');
      sendBtn.title = isBusy ? 'توقف اضطراری' : 'ارسال';
      while (circleEl.firstChild) circleEl.removeChild(circleEl.firstChild);
      circleEl.appendChild(isBusy ? buildStopIcon() : buildSendIcon());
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
