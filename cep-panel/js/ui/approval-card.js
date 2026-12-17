(function (global) {
  'use strict';

  function formatScopeFa(args) {
    var s = (args && args.scope) || 'active_composition';
    if (s === 'selected_layers') return 'لایه‌های انتخاب‌شده';
    if (s === 'all_compositions') return 'تمام کامپوزیشن‌های پروژه';
    if (s === 'layers_matching_name') return 'لایه‌های هم‌نام با "' + (args.namePattern || '') + '"';
    if (s === 'text_layers_only') return 'فقط لایه‌های متنی';
    return 'کامپوزیشن فعال';
  }

  function describeToolHuman(cmd) {
    var t = cmd.tool;
    var a = cmd.arguments || {};
    if (t === 'set_font') return 'تغییر فونت به "' + a.font + '" در ' + formatScopeFa(a);
    if (t === 'replace_text') return 'جایگزینی متن در ' + formatScopeFa(a);
    if (t === 'save_project') return 'ذخیره پروژه After Effects';
    if (t === 'start_render') return 'شروع رندر صف Render Queue';
    if (t === 'set_render_output') return 'تنظیم مسیر خروجی رندر';
    if (t === 'precompose_layers') return 'تبدیل لایه‌ها به Pre-comp جدید';
    if (t === 'remove_expression') return 'حذف Expression از "' + (a.propertyPath || '') + '"';
    return 'اجرای عملیات "' + t + '" در ' + formatScopeFa(a);
  }

  function createApprovalCard(containerEl) {
    function renderPending(items, handlers) {
      containerEl.innerHTML = '';
      if (!items || items.length === 0) {
        containerEl.classList.add('hidden');
        return;
      }
      containerEl.classList.remove('hidden');

      items.forEach(function (item) {
        var cmd = item.cmd || item;
        var preview = item.preview || null;

        var card = document.createElement('div');
        card.className = 'muse-soft-surface muse-approval-card';

        var label = document.createElement('div');
        label.className = 'muse-approval-label';
        label.textContent = 'هنوز هیچ تغییری در پروژه اعمال نشده است';

        var title = document.createElement('div');
        title.className = 'muse-muse-text';
        title.style.fontWeight = '600';
        title.textContent = describeToolHuman(cmd);

        var meta = document.createElement('div');
        meta.className = 'muse-status-line';
        if (preview) {
          meta.textContent =
            (preview.plannedChanges || 0) + ' لایه تغییر می‌کند' +
            (preview.skipped ? ' و ' + preview.skipped + ' مورد قفل/نامعتبر رد می‌شود' : '') +
            '. بعد از اعمال با یک Ctrl+Z برمی‌گردد.';
        } else {
          meta.textContent = 'محدوده: ' + formatScopeFa(cmd.arguments || {}) + ' · منتظر تأیید شما برای اجرا.';
        }

        card.appendChild(label);
        card.appendChild(title);
        card.appendChild(meta);

        if (preview && Array.isArray(preview.details) && preview.details.length > 0) {
          var sampleList = document.createElement('pre');
          sampleList.className = 'muse-details-pre';
          sampleList.setAttribute('dir', 'ltr');
          sampleList.textContent = preview.details.slice(0, 5).map(function (d) {
            return (d.compName ? d.compName + ' / ' : '') + (d.layerName || '') +
              (d.before !== undefined ? ': ' + JSON.stringify(d.before) + ' -> ' + JSON.stringify(d.after) : '');
          }).join('\n');
          card.appendChild(sampleList);
        }

        if (preview && Array.isArray(preview.warnings) && preview.warnings.length > 0) {
          var warn = document.createElement('div');
          warn.className = 'muse-status-line';
          warn.style.color = 'var(--warn-quiet)';
          warn.textContent = preview.warnings[0];
          card.appendChild(warn);
        }

        var actions = document.createElement('div');
        actions.className = 'muse-approval-actions';

        var btnApply = document.createElement('button');
        btnApply.type = 'button';
        btnApply.className = 'muse-btn muse-btn-primary';
        btnApply.textContent = 'اعمال تغییرات';
        btnApply.addEventListener('click', function () {
          btnApply.disabled = true;
          btnCancel.disabled = true;
          handlers.onApprove(cmd.id);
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

  global.MuseUIApprovalCard = { create: createApprovalCard, describeToolHuman: describeToolHuman };
})(window);
