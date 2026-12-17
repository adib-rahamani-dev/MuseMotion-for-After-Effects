(function () {
  'use strict';

  var barEl = document.getElementById('presenceBar');
  var modeEl = document.getElementById('modeBadge');
  var narrationEl = document.getElementById('narrationText');
  var btnPause = document.getElementById('btnPause');
  var btnRevoke = document.getElementById('btnRevoke');
  var btnStop = document.getElementById('btnStop');
  var ringEl = document.getElementById('targetRing');
  var dragLineEl = document.getElementById('dragLine');
  var companionEl = document.getElementById('cursorCompanion');
  var cursorTagEl = document.getElementById('cursorTag');

  var STATE_TAGS_FA = {
    listening: 'Muse · آماده',
    looking: 'در حال بررسی…',
    thinking: 'در حال فکر…',
    moving: 'حرکت نشانگر',
    clicking: 'کلیک',
    dragging: 'کشیدن لایه',
    typing: 'در حال تایپ…',
    waiting_approval: 'منتظر تأیید',
    success: 'انجام شد',
    error: 'خطا',
    paused: 'مکث (کنترل با شما)',
    emergency_stopped: 'توقف اضطراری'
  };

  var MODE_LABELS_FA = {
    observe_only: 'فقط مشاهده',
    api_edit: 'ویرایش API',
    guided_computer_use: 'کنترل هدایت‌شده',
    full_access: 'دسترسی کامل (فعال)'
  };

  var isPaused = false;

  function renderOverlay(st) {
    if (!st) return;
    isPaused = Boolean(st.paused);

    var showBar = st.accessMode === 'full_access' || st.accessMode === 'guided_computer_use' || st.emergencyStopped || st.paused;
    barEl.classList.toggle('hidden', !showBar);
    barEl.classList.toggle('is-full-access', st.accessMode === 'full_access');
    barEl.classList.toggle('is-stopped', Boolean(st.emergencyStopped));

    modeEl.textContent = MODE_LABELS_FA[st.accessMode] || st.accessMode;
    narrationEl.textContent = st.narrationFa || 'کنار پروژه‌ات هستم';
    btnPause.textContent = isPaused ? 'ادامه' : 'مکث';
    btnRevoke.classList.toggle('hidden', st.accessMode !== 'full_access');

    if (st.targetHighlight && typeof st.targetHighlight.x === 'number') {
      ringEl.classList.remove('hidden');
      ringEl.style.left = st.targetHighlight.x + 'px';
      ringEl.style.top = st.targetHighlight.y + 'px';
      ringEl.classList.toggle('is-clicking', st.state === 'clicking');
    } else {
      ringEl.classList.add('hidden');
    }

    if (st.dragPath && typeof st.dragPath.fromX === 'number') {
      dragLineEl.classList.remove('hidden');
      dragLineEl.setAttribute('x1', String(st.dragPath.fromX));
      dragLineEl.setAttribute('y1', String(st.dragPath.fromY));
      dragLineEl.setAttribute('x2', String(st.dragPath.toX));
      dragLineEl.setAttribute('y2', String(st.dragPath.toY));
    } else {
      dragLineEl.classList.add('hidden');
    }

    var activeMotion = ['moving', 'clicking', 'dragging', 'typing', 'looking'].indexOf(st.state) !== -1;
    if (activeMotion && typeof st.x === 'number' && typeof st.y === 'number') {
      companionEl.classList.remove('hidden');
      companionEl.style.left = st.x + 'px';
      companionEl.style.top = st.y + 'px';
      cursorTagEl.textContent = STATE_TAGS_FA[st.state] || 'Muse';
    } else {
      companionEl.classList.add('hidden');
    }
  }

  // Toggle pointer pass-through only when cursor enters the interactive safety bar
  barEl.addEventListener('mouseenter', function () {
    if (window.MuseOverlayApi) window.MuseOverlayApi.setIgnoreMouse(false);
  });
  barEl.addEventListener('mouseleave', function () {
    if (window.MuseOverlayApi) window.MuseOverlayApi.setIgnoreMouse(true);
  });

  btnStop.addEventListener('click', function () {
    if (window.MuseOverlayApi) window.MuseOverlayApi.sendControl('emergency_stop');
  });
  btnPause.addEventListener('click', function () {
    if (window.MuseOverlayApi) window.MuseOverlayApi.sendControl(isPaused ? 'resume' : 'pause');
  });
  btnRevoke.addEventListener('click', function () {
    if (window.MuseOverlayApi) window.MuseOverlayApi.sendControl('revoke_full_access');
  });

  if (window.MuseOverlayApi) {
    window.MuseOverlayApi.onState(renderOverlay);
  }
  window.MuseRenderOverlayState = renderOverlay;
})();
