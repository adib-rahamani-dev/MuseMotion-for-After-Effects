(function (global) {
  'use strict';

  function createProjectStatus(rootEl) {
    var titleEl = rootEl.querySelector('#projTitleText');
    var chipsEl = rootEl.querySelector('#projChips');
    var emptyEl = rootEl.querySelector('#projEmptyHint');

    function render(summary) {
      if (!summary || !summary.ok || !summary.projectOpen) {
        titleEl.textContent = 'هنوز پروژه‌ای در After Effects باز نیست';
        chipsEl.innerHTML = '';
        emptyEl.textContent = 'یک پروژه یا کامپوزیشن باز کنید تا Muse لایه‌ها، فونت‌ها و زمان فعلی را کنار شما ببیند.';
        emptyEl.classList.remove('hidden');
        return;
      }

      var projName = summary.projectName || 'پروژه بدون نام';
      if (!summary.activeComp) {
        titleEl.textContent = projName;
        chipsEl.innerHTML = '<span class="muse-chip-stat">' + (summary.numItems || 0) + ' آیتم در پروژه</span>';
        emptyEl.textContent = 'هیچ کامپوزیشن فعالی انتخاب نشده؛ یک کامپ را در تایم‌لاین باز کنید.';
        emptyEl.classList.remove('hidden');
        return;
      }

      emptyEl.classList.add('hidden');
      titleEl.textContent = projName + ' · ' + summary.activeComp.name;

      var chips = [];
      if (typeof summary.selectedCount === 'number') {
        chips.push(summary.selectedCount > 0 ? (summary.selectedCount + ' لایه انتخاب‌شده') : 'لایه‌ای انتخاب نشده');
      }
      if (typeof summary.textLayerCount === 'number') {
        chips.push(summary.textLayerCount + ' لایه متنی');
      }
      if (summary.activeComp.time !== undefined && summary.activeComp.time !== null) {
        chips.push('زمان ' + Number(summary.activeComp.time).toFixed(2) + ' ثانیه');
      }

      chipsEl.innerHTML = '';
      chips.forEach(function (txt) {
        var span = document.createElement('span');
        span.className = 'muse-chip-stat';
        span.textContent = txt;
        chipsEl.appendChild(span);
      });
    }

    return { render: render };
  }

  global.MuseUIProjectStatus = { create: createProjectStatus };
})(window);
