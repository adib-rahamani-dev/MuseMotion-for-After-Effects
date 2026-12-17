(function (global) {
  'use strict';

  // Strip Unicode Bidi override chars, zero-width spoofers, and C0/C1 controls
  var BIDI_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

  function sanitizeSafeDisplay(text, maxLen) {
    var cap = maxLen || 120;
    var clean = String(text === undefined || text === null ? '' : text)
      .replace(BIDI_CONTROL_RE, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (clean.length <= cap) return clean;
    return clean.slice(0, cap - 1) + '…';
  }

  function formatScopeFa(args) {
    var s = (args && args.scope) || 'active_composition';
    if (s === 'selected_layers') return 'لایه‌های انتخاب‌شده';
    if (s === 'all_compositions') return 'تمام کامپوزیشن‌های پروژه';
    if (s === 'layers_matching_name') return 'لایه‌های هم‌نام با «' + sanitizeSafeDisplay(args.namePattern || '', 48) + '»';
    if (s === 'text_layers_only') return 'فقط لایه‌های متنی';
    return 'کامپوزیشن فعال';
  }

  function describeToolHuman(cmd) {
    var t = sanitizeSafeDisplay(cmd.tool, 60);
    var a = cmd.arguments || {};
    if (t === 'set_font') return 'تغییر فونت به «' + sanitizeSafeDisplay(a.font, 60) + '» در ' + formatScopeFa(a);
    if (t === 'replace_text') return 'جایگزینی متن در ' + formatScopeFa(a);
    if (t === 'delete_layer') return 'حذف لایه «' + sanitizeSafeDisplay(a.layerName || ('#' + (a.layerIndex || '?')), 60) + '»';
    if (t === 'save_project') return 'ذخیره پروژه After Effects' + (a.path ? ' در ' + sanitizeSafeDisplay(a.path, 60) : '');
    if (t === 'start_render') return 'شروع رندر صف Render Queue';
    if (t === 'set_render_output') return 'تنظیم مسیر خروجی رندر به ' + sanitizeSafeDisplay(a.outputPath, 60);
    if (t === 'precompose_layers') return 'تبدیل لایه‌ها به Pre-comp جدید';
    if (t === 'add_expression') return 'اعمال کد Expression روی «' + sanitizeSafeDisplay(a.propertyPath || '', 60) + '»';
    if (t === 'remove_expression') return 'حذف Expression از «' + sanitizeSafeDisplay(a.propertyPath || '', 60) + '»';
    if (t === 'read_clipboard' || t === 'write_clipboard') return 'دسترسی به کلیپ‌بورد سیستم';
    if (t === 'close_app') return 'بستن پنجره برنامه «' + sanitizeSafeDisplay(a.appName || '', 48) + '»';
    return 'اجرای عملیات «' + t + '» در ' + formatScopeFa(a);
  }

  function createApprovalCard(containerEl) {
    function clearChildren(node) {
      while (node.firstChild) node.removeChild(node.firstChild);
    }

    function renderPending(items, handlers) {
      clearChildren(containerEl);
      if (!items || items.length === 0) {
        containerEl.classList.add('hidden');
        return;
      }
      containerEl.classList.remove('hidden');

      items.forEach(function (item) {
        var cmd = item.cmd || item;
        var preview = item.preview || null;
        var args = cmd.arguments || {};

        var card = document.createElement('div');
        card.className = 'muse-soft-surface muse-approval-card';
        card.setAttribute('data-command-id', sanitizeSafeDisplay(cmd.id || '', 64));

        var label = document.createElement('div');
        label.className = 'muse-approval-label';
        label.textContent = cmd.irreversible
          ? 'هشدار: این عملیات ممکن است غیرقابل بازگشت باشد — هنوز اجرا نشده است'
          : 'پیش‌نمایش آماده است — هنوز هیچ تغییری در پروژه اعمال نشده است';

        var title = document.createElement('div');
        title.className = 'muse-muse-text muse-approval-title';
        title.textContent = describeToolHuman(cmd);

        var metaGrid = document.createElement('div');
        metaGrid.className = 'muse-approval-meta-grid';

        var rows = [
          ['ابزار', sanitizeSafeDisplay(cmd.tool, 60), true],
          ['محدوده / هدف', formatScopeFa(args), false]
        ];
        if (preview) {
          rows.push(['تعداد تحت‌تأثیر', String(preview.plannedChanges || 0) + ' مورد' + (preview.skipped ? (' (' + preview.skipped + ' ردشده)') : ''), false]);
        }
        if (cmd.payloadHash) {
          rows.push(['اثرانگشت پارامترها', sanitizeSafeDisplay(cmd.payloadHash.slice(0, 16), 24), true]);
        }
        if (cmd.expiresAt) {
          var remSec = Math.max(0, Math.round((Date.parse(cmd.expiresAt) - Date.now()) / 1000));
          rows.push(['انقضای تأیید', remSec + ' ثانیه', false]);
        }

        rows.forEach(function (r) {
          var rowEl = document.createElement('div');
          rowEl.className = 'muse-approval-meta-row';
          var kEl = document.createElement('span');
          kEl.className = 'muse-approval-meta-key';
          kEl.textContent = r[0] + ':';
          var vEl = document.createElement('bdi');
          vEl.className = 'muse-approval-meta-val';
          if (r[2]) vEl.setAttribute('dir', 'ltr');
          vEl.textContent = r[1];
          rowEl.appendChild(kEl);
          rowEl.appendChild(vEl);
          metaGrid.appendChild(rowEl);
        });

        card.appendChild(label);
        card.appendChild(title);
        card.appendChild(metaGrid);

        if (preview && Array.isArray(preview.details) && preview.details.length > 0) {
          var sampleList = document.createElement('pre');
          sampleList.className = 'muse-details-pre';
          sampleList.setAttribute('dir', 'ltr');
          sampleList.textContent = preview.details.slice(0, 5).map(function (d) {
            return (d.compName ? sanitizeSafeDisplay(d.compName, 40) + ' / ' : '') +
              sanitizeSafeDisplay(d.layerName || '', 48) +
              (d.before !== undefined ? ': ' + sanitizeSafeDisplay(JSON.stringify(d.before), 40) + ' -> ' + sanitizeSafeDisplay(JSON.stringify(d.after), 40) : '');
          }).join('\n');
          card.appendChild(sampleList);
        }

        if (preview && Array.isArray(preview.warnings) && preview.warnings.length > 0) {
          var warn = document.createElement('div');
          warn.className = 'muse-status-line muse-warn-text';
          warn.textContent = sanitizeSafeDisplay(preview.warnings[0], 160);
          card.appendChild(warn);
        }

        var actions = document.createElement('div');
        actions.className = 'muse-approval-actions';

        var btnApply = document.createElement('button');
        btnApply.type = 'button';
        btnApply.className = 'muse-btn muse-btn-primary';
        btnApply.textContent = 'تأیید و اعمال';
        btnApply.addEventListener('click', function () {
          btnApply.disabled = true;
          btnCancel.disabled = true;
          handlers.onApprove(cmd.id, cmd.payloadHash || null);
        });

        var btnCancel = document.createElement('button');
        btnCancel.type = 'button';
        btnCancel.className = 'muse-btn muse-btn-quiet';
        btnCancel.textContent = 'لغو';
        btnCancel.addEventListener('click', function () {
          btnApply.disabled = true;
          btnCancel.disabled = true;
          handlers.onReject(cmd.id);
        });

        actions.appendChild(btnApply);
        actions.appendChild(btnCancel);
        card.appendChild(actions);
        containerEl.appendChild(card);
      });
    }

    return { renderPending: renderPending };
  }

  global.MuseUIApprovalCard = {
    create: createApprovalCard,
    describeToolHuman: describeToolHuman,
    sanitizeSafeDisplay: sanitizeSafeDisplay
  };
})(window);
