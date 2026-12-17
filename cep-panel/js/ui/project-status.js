(function (global) {
  'use strict';

  function createProjectStatus(rootEl) {
    var titleEl = rootEl.querySelector('#projTitleText');
    var subEl = rootEl.querySelector('#projSubText');

    function render(summary) {
      if (!summary || !summary.ok || !summary.projectOpen) {
        titleEl.textContent = 'هنوز پروژه‌ای در After Effects باز نیست';
        subEl.textContent = 'پروژه یا کامپوزیشن خود را باز کنید تا Muse کنار آن آماده باشد.';
        return;
      }

      var projName = summary.projectName || 'پروژه بدون نام';
      if (!summary.activeComp) {
        titleEl.textContent = projName;
        subEl.textContent = (summary.numItems || 0) + ' آیتم · یک کامپوزیشن را باز کنید تا لایه‌ها دیده شوند.';
        return;
      }

      titleEl.textContent = projName + ' — ' + summary.activeComp.name;
      var parts = [];
      if (typeof summary.selectedCount === 'number') {
        parts.push(summary.selectedCount > 0 ? (summary.selectedCount + ' لایه انتخاب‌شده') : 'بدون لایه انتخاب‌شده');
      }
      if (typeof summary.textLayerCount === 'number') {
        parts.push(summary.textLayerCount + ' لایه متنی');
      }
      if (summary.activeComp.time !== undefined && summary.activeComp.time !== null) {
        parts.push('زمان ' + Number(summary.activeComp.time).toFixed(2) + ' ثانیه');
      }
      subEl.textContent = parts.join(' · ');
    }

    return { render: render };
  }

  global.MuseUIProjectStatus = { create: createProjectStatus };
})(window);
