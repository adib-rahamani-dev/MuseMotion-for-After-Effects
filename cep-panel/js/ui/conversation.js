(function (global) {
  'use strict';

  var THREADS_KEY = 'musemotion.chat.threads.v2';
  var MAX_STORED = 36;

  function sanitizeThreadKey(name) {
    var clean = String(name || 'default').trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06ff_-]+/g, '_');
    return clean.slice(0, 48) || 'default';
  }

  function buildBeforeAfterSlider(beforeSrc, afterSrc) {
    var wrap = document.createElement('div');
    wrap.className = 'muse-ba-wrap';

    var afterImg = document.createElement('img');
    afterImg.className = 'muse-ba-img muse-ba-after';
    afterImg.src = afterSrc;
    afterImg.alt = 'بعد';

    var beforeClip = document.createElement('div');
    beforeClip.className = 'muse-ba-before-clip';
    beforeClip.style.width = '50%';
    var beforeImg = document.createElement('img');
    beforeImg.className = 'muse-ba-img';
    beforeImg.src = beforeSrc;
    beforeImg.alt = 'قبل';
    beforeClip.appendChild(beforeImg);

    var divider = document.createElement('div');
    divider.className = 'muse-ba-divider';
    divider.style.left = '50%';

    var lblBefore = document.createElement('span');
    lblBefore.className = 'muse-ba-label is-before';
    lblBefore.textContent = 'قبل';
    var lblAfter = document.createElement('span');
    lblAfter.className = 'muse-ba-label is-after';
    lblAfter.textContent = 'بعد';

    var slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.value = '50';
    slider.className = 'muse-ba-range';
    slider.setAttribute('aria-label', 'مقایسه قبل و بعد');
    slider.addEventListener('input', function () {
      var pct = slider.value + '%';
      beforeClip.style.width = pct;
      divider.style.left = pct;
    });

    wrap.appendChild(afterImg);
    wrap.appendChild(beforeClip);
    wrap.appendChild(divider);
    wrap.appendChild(lblBefore);
    wrap.appendChild(lblAfter);
    wrap.appendChild(slider);
    return wrap;
  }

  function buildToolStepsPills(steps) {
    var box = document.createElement('div');
    box.className = 'muse-steps-list';
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      if (!s || !s.label) continue;
      var pill = document.createElement('div');
      pill.className = 'muse-step-pill is-' + (s.status || 'done');
      var mark = document.createElement('span');
      mark.textContent = s.status === 'failed' ? '✕' : (s.status === 'running' ? '●' : '✓');
      var txt = document.createElement('span');
      txt.textContent = String(s.label);
      pill.appendChild(mark);
      pill.appendChild(txt);
      box.appendChild(pill);
    }
    return box;
  }

  function appendInlineMarkdown(parent, text) {
    var str = String(text || '');
    // Match `code` or **bold** safely with zero innerHTML
    var re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
    var lastIdx = 0;
    var match;
    while ((match = re.exec(str)) !== null) {
      if (match.index > lastIdx) {
        parent.appendChild(document.createTextNode(str.slice(lastIdx, match.index)));
      }
      var token = match[0];
      if (token.charAt(0) === '`' && token.charAt(token.length - 1) === '`') {
        var code = document.createElement('code');
        code.className = 'muse-inline-code';
        code.setAttribute('dir', 'ltr');
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.slice(0, 2) === '**' && token.slice(-2) === '**') {
        var strong = document.createElement('strong');
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      }
      lastIdx = re.lastIndex;
    }
    if (lastIdx < str.length) {
      parent.appendChild(document.createTextNode(str.slice(lastIdx)));
    }
  }

  function renderSafeMarkdown(container, rawText) {
    while (container.firstChild) container.removeChild(container.firstChild);
    var src = String(rawText || '').replace(/\r\n/g, '\n');
    if (!src) return;

    // Split fenced code blocks first
    var parts = src.split(/(```[\s\S]*?```)/g);
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part) continue;
      if (part.slice(0, 3) === '```' && part.slice(-3) === '```') {
        var inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, '');
        var pre = document.createElement('pre');
        pre.className = 'muse-code-block';
        pre.setAttribute('dir', 'ltr');
        pre.textContent = inner.replace(/\n$/, '');
        container.appendChild(pre);
        continue;
      }

      var lines = part.split('\n');
      var listEl = null;
      var listTag = null;
      for (var li = 0; li < lines.length; li++) {
        var line = lines[li];
        var trimmed = line.trim();
        if (!trimmed) {
          listEl = null;
          listTag = null;
          continue;
        }
        var bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
        var numMatch = /^\d+[.)]\s+(.+)$/.exec(trimmed);
        if (bulletMatch || numMatch) {
          var wantTag = bulletMatch ? 'ul' : 'ol';
          if (!listEl || listTag !== wantTag) {
            listEl = document.createElement(wantTag);
            listEl.className = 'muse-md-list';
            container.appendChild(listEl);
            listTag = wantTag;
          }
          var item = document.createElement('li');
          appendInlineMarkdown(item, bulletMatch ? bulletMatch[1] : numMatch[1]);
          listEl.appendChild(item);
        } else {
          listEl = null;
          listTag = null;
          var p = document.createElement('p');
          p.className = 'muse-md-p';
          appendInlineMarkdown(p, trimmed);
          container.appendChild(p);
        }
      }
    }
  }

  function createIconBtn(label, pathD, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'muse-msg-action-btn';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '13');
    svg.setAttribute('height', '13');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', pathD);
    svg.appendChild(path);
    btn.appendChild(svg);
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      onClick(btn);
    });
    return btn;
  }

  function createConversation(listEl, scrollContainerEl, opts) {
    opts = opts || {};
    var onSpeak = opts.onSpeak || null;
    var onRetry = opts.onRetry || null;
    var onUndo = opts.onUndo || null;
    var emptyStateEl = opts.emptyStateEl || null;
    var activeThreadKey = 'default';
    var storedMessages = [];

    function readAllThreads() {
      try {
        var raw = localStorage.getItem(THREADS_KEY);
        var parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object') ? parsed : {};
      } catch (_e) {
        return {};
      }
    }

    function syncEmptyState() {
      if (!emptyStateEl) return;
      var hasMsgs = listEl.children.length > 0;
      emptyStateEl.classList.toggle('hidden', hasMsgs);
    }

    function scrollToBottom() {
      if (scrollContainerEl) {
        scrollContainerEl.scrollTop = scrollContainerEl.scrollHeight;
      }
    }

    function saveHistory() {
      try {
        var all = readAllThreads();
        all[activeThreadKey] = storedMessages.slice(-MAX_STORED);
        // Cap stored thread count to keep localStorage clean
        var keys = Object.keys(all);
        if (keys.length > 12) {
          for (var i = 0; i < keys.length - 12; i++) {
            if (keys[i] !== activeThreadKey) delete all[keys[i]];
          }
        }
        localStorage.setItem(THREADS_KEY, JSON.stringify(all));
      } catch (_e) {}
    }

    function trimDom() {
      while (listEl.children.length > 44) {
        listEl.removeChild(listEl.firstChild);
      }
    }

    function formatTime(ts) {
      try {
        var d = ts ? new Date(ts) : new Date();
        return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', hour12: false });
      } catch (_e) {
        return '';
      }
    }

    function copyTextSafe(txt, btn) {
      var done = function () {
        if (!btn) return;
        btn.classList.add('is-done');
        setTimeout(function () { btn.classList.remove('is-done'); }, 1100);
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(done).catch(function () {});
          return;
        }
      } catch (_e) {}
      try {
        var ta = document.createElement('textarea');
        ta.value = txt;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        done();
      } catch (_e2) {}
    }

    function addUserMessage(text, meta, skipSave) {
      meta = meta || {};
      var row = document.createElement('div');
      row.className = 'muse-user-row';

      var bubble = document.createElement('div');
      bubble.className = 'muse-user-msg';

      if (meta.isVoice || meta.hasFrame) {
        var badges = document.createElement('div');
        badges.className = 'muse-user-badges';
        if (meta.isVoice) {
          var vb = document.createElement('span');
          vb.className = 'muse-mini-badge';
          vb.textContent = '🎤 پیام صوتی' + (meta.durationSec ? ' · ' + meta.durationSec + 'ث' : '');
          badges.appendChild(vb);
        }
        if (meta.hasFrame) {
          var fb = document.createElement('span');
          fb.className = 'muse-mini-badge';
          fb.textContent = '🖼 همراه فریم فعال';
          badges.appendChild(fb);
        }
        bubble.appendChild(badges);
      }

      var content = document.createElement('div');
      content.className = 'muse-user-text';
      content.textContent = String(text || '');
      bubble.appendChild(content);

      if (meta.frameDataUrl && /^data:image\/(png|jpeg|webp);base64,/i.test(meta.frameDataUrl)) {
        var thumb = document.createElement('img');
        thumb.className = 'muse-user-thumb';
        thumb.src = meta.frameDataUrl;
        thumb.alt = 'فریم پیوست‌شده';
        bubble.appendChild(thumb);
      }

      var timeEl = document.createElement('span');
      timeEl.className = 'muse-msg-time';
      timeEl.textContent = formatTime(meta.timestamp);

      row.appendChild(bubble);
      row.appendChild(timeEl);
      listEl.appendChild(row);
      trimDom();
      syncEmptyState();
      scrollToBottom();

      if (!skipSave) {
        storedMessages.push({ role: 'user', text: String(text || ''), meta: { isVoice: Boolean(meta.isVoice), durationSec: meta.durationSec || 0, hasFrame: Boolean(meta.hasFrame), timestamp: meta.timestamp || new Date().toISOString() } });
        saveHistory();
      }
      return row;
    }

    function buildActionsBar(getTextFn, detailsBtn, isError, getRetryFn) {
      var bar = document.createElement('div');
      bar.className = 'muse-msg-actions';

      var copyBtn = createIconBtn('کپی پاسخ', 'M9 9h13v13H9zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1', function (b) {
        copyTextSafe(getTextFn(), b);
      });
      bar.appendChild(copyBtn);

      if (onSpeak && !isError) {
        var speakBtn = createIconBtn('پخش صوتی', 'M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14', function () {
          onSpeak(getTextFn());
        });
        bar.appendChild(speakBtn);
      }

      if (onRetry && isError && typeof getRetryFn === 'function') {
        var retryBtn = createIconBtn('تلاش مجدد', 'M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15', function () {
          var rt = getRetryFn();
          if (rt) onRetry(rt);
        });
        bar.appendChild(retryBtn);
      }

      if (detailsBtn) {
        bar.appendChild(detailsBtn);
      }
      return bar;
    }

    function createMuseActivityCard(initialTitle, cardOpts) {
      cardOpts = cardOpts || {};
      var currentText = '';
      var isDone = false;
      var retryText = cardOpts.retryText || '';

      var turn = document.createElement('div');
      turn.className = 'muse-muse-turn';

      var activityRow = document.createElement('div');
      activityRow.className = 'muse-activity-line';

      var typingWrap = document.createElement('span');
      typingWrap.className = 'muse-typing-dots';
      typingWrap.setAttribute('aria-hidden', 'true');
      for (var d = 0; d < 3; d++) {
        var dot = document.createElement('span');
        typingWrap.appendChild(dot);
      }

      var labelSpan = document.createElement('span');
      labelSpan.textContent = String(initialTitle || 'در حال فکر کردن…');
      activityRow.appendChild(typingWrap);
      activityRow.appendChild(labelSpan);

      var textEl = document.createElement('div');
      textEl.className = 'muse-muse-text hidden';

      var extrasEl = document.createElement('div');
      extrasEl.className = 'muse-muse-extras hidden';

      var detailsBtn = document.createElement('button');
      detailsBtn.type = 'button';
      detailsBtn.className = 'muse-details-toggle hidden';
      detailsBtn.textContent = 'جزئیات';

      var detailsPre = document.createElement('pre');
      detailsPre.className = 'muse-details-pre hidden';
      detailsPre.setAttribute('dir', 'ltr');

      detailsBtn.addEventListener('click', function () {
        var isHidden = detailsPre.classList.toggle('hidden');
        detailsBtn.textContent = isHidden ? 'جزئیات' : 'بستن جزئیات';
      });

      var metaFooter = document.createElement('div');
      metaFooter.className = 'muse-msg-footer hidden';

      turn.appendChild(activityRow);
      turn.appendChild(extrasEl);
      turn.appendChild(textEl);
      turn.appendChild(metaFooter);
      turn.appendChild(detailsPre);
      listEl.appendChild(turn);
      trimDom();
      syncEmptyState();
      scrollToBottom();

      return {
        setStepText: function (label) {
          labelSpan.textContent = String(label || '');
          scrollToBottom();
        },
        complete: function (humanSummary, detailsObj, isError, skipSave, extra) {
          if (isDone) return;
          isDone = true;
          extra = extra || {};
          currentText = String(humanSummary || '');
          activityRow.classList.add('hidden');

          while (extrasEl.firstChild) extrasEl.removeChild(extrasEl.firstChild);
          var hasExtras = false;
          if (Array.isArray(extra.toolSteps) && extra.toolSteps.length > 0) {
            extrasEl.appendChild(buildToolStepsPills(extra.toolSteps));
            hasExtras = true;
          }
          if (extra.beforeImage && extra.afterImage) {
            extrasEl.appendChild(buildBeforeAfterSlider(extra.beforeImage, extra.afterImage));
            hasExtras = true;
          }
          if (hasExtras) extrasEl.classList.remove('hidden');

          renderSafeMarkdown(textEl, currentText);
          textEl.classList.remove('hidden');
          if (isError) turn.classList.add('is-error');
          if (detailsObj && Object.keys(detailsObj).length > 0) {
            detailsBtn.classList.remove('hidden');
            detailsPre.textContent = JSON.stringify(detailsObj, null, 2);
          }

          var timeSpan = document.createElement('span');
          timeSpan.className = 'muse-msg-time';
          timeSpan.textContent = formatTime(cardOpts.timestamp);
          var actions = buildActionsBar(
            function () { return currentText; },
            detailsBtn,
            Boolean(isError),
            function () { return retryText; }
          );
          if (extra.canUndo && onUndo && !isError) {
            var undoBtn = document.createElement('button');
            undoBtn.type = 'button';
            undoBtn.className = 'muse-undo-chip';
            undoBtn.textContent = '↶ برگرداندن تغییر';
            undoBtn.addEventListener('click', function () {
              undoBtn.disabled = true;
              undoBtn.textContent = 'برگردانده شد';
              onUndo();
            });
            actions.insertBefore(undoBtn, actions.firstChild);
          }
          while (metaFooter.firstChild) metaFooter.removeChild(metaFooter.firstChild);
          metaFooter.appendChild(actions);
          metaFooter.appendChild(timeSpan);
          metaFooter.classList.remove('hidden');

          if (!skipSave) {
            storedMessages.push({
              role: 'muse',
              text: currentText,
              isError: Boolean(isError),
              details: (detailsObj && Object.keys(detailsObj).length > 0) ? detailsObj : null,
              extra: extra.toolSteps ? { toolSteps: extra.toolSteps } : null,
              timestamp: cardOpts.timestamp || new Date().toISOString()
            });
            saveHistory();
          }
          scrollToBottom();
        }
      };
    }

    function addMuseNote(humanText, detailsObj, isError, noteOpts) {
      noteOpts = noteOpts || {};
      var entry = createMuseActivityCard(humanText, noteOpts);
      entry.complete(humanText, detailsObj, isError, Boolean(noteOpts.skipSave));
      return entry;
    }

    function restoreHistory() {
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      try {
        var all = readAllThreads();
        var items = all[activeThreadKey];
        if (!Array.isArray(items) || items.length === 0) {
          storedMessages = [];
          syncEmptyState();
          return 0;
        }
        storedMessages = items.slice(-MAX_STORED);
        for (var i = 0; i < storedMessages.length; i++) {
          var m = storedMessages[i];
          if (!m || !m.text) continue;
          if (m.role === 'user') {
            addUserMessage(m.text, m.meta || { timestamp: m.timestamp }, true);
          } else {
            var ent = createMuseActivityCard(m.text, { timestamp: m.timestamp });
            ent.complete(m.text, m.details || null, Boolean(m.isError), true, m.extra || {});
          }
        }
        syncEmptyState();
        return storedMessages.length;
      } catch (_e) {
        storedMessages = [];
        syncEmptyState();
        return 0;
      }
    }

    function setThread(projectName) {
      var nextKey = sanitizeThreadKey(projectName);
      if (nextKey === activeThreadKey) return activeThreadKey;
      activeThreadKey = nextKey;
      restoreHistory();
      return activeThreadKey;
    }

    function clear() {
      storedMessages = [];
      while (listEl.firstChild) listEl.removeChild(listEl.firstChild);
      try {
        var all = readAllThreads();
        delete all[activeThreadKey];
        localStorage.setItem(THREADS_KEY, JSON.stringify(all));
      } catch (_e) {}
      syncEmptyState();
    }

    syncEmptyState();

    return {
      addUserMessage: addUserMessage,
      createMuseActivityCard: createMuseActivityCard,
      addMuseNote: addMuseNote,
      restoreHistory: restoreHistory,
      setThread: setThread,
      getThread: function () { return activeThreadKey; },
      clear: clear,
      syncEmptyState: syncEmptyState
    };
  }

  global.MuseUIConversation = { create: createConversation, renderSafeMarkdown: renderSafeMarkdown };
})(window);
