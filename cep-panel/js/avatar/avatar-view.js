(function (global) {
  'use strict';

  function createAvatarView(deps) {
    var shellEl = deps.shellEl;
    var stateMachine = deps.stateMachine;
    var assetLoader = deps.assetLoader;
    var settingsStore = deps.settingsStore;
    var speechBubble = deps.speechBubble;
    var eventBridge = deps.eventBridge;
    var onLog = deps.onLog || function () {};

    var expanded = false;
    var currentRenderSeq = 0;
    var activeVideoUrl = null;
    var lastStateObj = stateMachine.getState();

    var ui = {
      frameBtn: shellEl.querySelector('#avatarFrameBtn'),
      img: shellEl.querySelector('#avatarImg'),
      video: shellEl.querySelector('#avatarVideo'),
      expandedCard: shellEl.querySelector('#avatarExpandedCard'),
      expandedImg: shellEl.querySelector('#avatarExpandedImg'),
      expandedVideo: shellEl.querySelector('#avatarExpandedVideo'),
      progressWrap: shellEl.querySelector('#avatarProgressWrap'),
      progressFill: shellEl.querySelector('#avatarProgressFill'),
      expandedMeta: shellEl.querySelector('#avatarExpandedMeta'),
      // Settings controls inside SettingsSheet
      chkEnabled: document.getElementById('setAvatarEnabled'),
      selSize: document.getElementById('setAvatarSize'),
      selPack: document.getElementById('setAvatarPack'),
      chkAnim: document.getElementById('setAvatarAnim'),
      chkReduced: document.getElementById('setReducedMotion'),
      chkPersonality: document.getElementById('setAvatarPersonality'),
      dropZone: document.getElementById('avatarDropZone'),
      fileInput: document.getElementById('avatarPackFileInput'),
      importError: document.getElementById('avatarImportError'),
      btnResetDefaults: document.getElementById('btnAvatarReset')
    };

    function releaseVideo(v) {
      if (!v) return;
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
      } catch (_err) {}
    }

    function applySettingsClasses(settings) {
      if (!shellEl) return;
      shellEl.classList.toggle('muse-avatar-hidden', !settings.enabled);
      shellEl.setAttribute('data-avatar-size', settings.size || 'medium');
      shellEl.classList.toggle('reduced-motion', Boolean(settings.reducedMotion || !settings.animationsEnabled));

      if (ui.chkEnabled) ui.chkEnabled.checked = settings.enabled;
      if (ui.selSize) ui.selSize.value = settings.size;
      if (ui.chkAnim) ui.chkAnim.checked = settings.animationsEnabled;
      if (ui.chkReduced) ui.chkReduced.checked = settings.reducedMotion;
      if (ui.chkPersonality) ui.chkPersonality.checked = settings.personalityMessages;
    }

    function populatePackSelect(activePackId) {
      if (!ui.selPack) return;
      var packs = assetLoader.listAvailablePacks();
      while (ui.selPack.firstChild) {
        ui.selPack.removeChild(ui.selPack.firstChild);
      }
      packs.forEach(function (p) {
        var opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        if (p.id === activePackId) opt.selected = true;
        ui.selPack.appendChild(opt);
      });
    }

    function showMediaElement(targetImg, targetVideo, asset, animateVideo) {
      if (animateVideo && asset.isVideo) {
        if (targetImg) targetImg.classList.add('hidden');
        if (targetVideo) {
          targetVideo.classList.remove('hidden');
          if (activeVideoUrl !== asset.url || targetVideo.getAttribute('src') !== asset.url) {
            targetVideo.setAttribute('src', asset.url);
            targetVideo.loop = asset.loop !== false;
            targetVideo.muted = true;
            if (asset.posterUrl) targetVideo.setAttribute('poster', asset.posterUrl);
          }
          var playPromise = targetVideo.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(function () {
              if (targetImg && asset.posterUrl) {
                targetVideo.classList.add('hidden');
                targetImg.setAttribute('src', asset.posterUrl);
                targetImg.classList.remove('hidden');
              }
            });
          }
        }
      } else {
        releaseVideo(targetVideo);
        if (targetVideo) targetVideo.classList.add('hidden');
        if (targetImg) {
          var imgSrc = asset.isVideo ? (asset.posterUrl || assetLoader.SVG_FALLBACK_DATA_URL) : asset.url;
          targetImg.onerror = function () {
            targetImg.onerror = null;
            targetImg.setAttribute('src', asset.posterUrl || assetLoader.SVG_FALLBACK_DATA_URL);
          };
          targetImg.setAttribute('src', imgSrc);
          targetImg.classList.remove('hidden');
        }
      }
    }

    async function renderState(stateObj) {
      lastStateObj = stateObj || stateMachine.getState();
      var settings = settingsStore.getAll();
      var seq = ++currentRenderSeq;

      applySettingsClasses(settings);
      var bubbleResult = speechBubble.render(lastStateObj, settings);

      if (shellEl) {
        shellEl.setAttribute('data-avatar-state', lastStateObj.state);
        shellEl.setAttribute('data-avatar-pack', settings.packId || 'default');
        shellEl.setAttribute('data-avatar-message', bubbleResult.message || '');
      }
      if (ui.frameBtn) {
        ui.frameBtn.title = bubbleResult.stateLabel + ' — ' + bubbleResult.message;
      }

      if (ui.progressWrap && ui.progressFill) {
        var hasProg = typeof lastStateObj.progress === 'number';
        ui.progressWrap.classList.toggle('hidden', !hasProg);
        if (hasProg) {
          ui.progressFill.style.width = Math.max(0, Math.min(100, lastStateObj.progress)) + '%';
        }
      }

      if (ui.expandedMeta) {
        ui.expandedMeta.textContent = bubbleResult.stateLabel + (lastStateObj.technicalMessage ? ' — ' + lastStateObj.technicalMessage : '');
      }

      if (!settings.enabled) {
        releaseVideo(ui.video);
        releaseVideo(ui.expandedVideo);
        activeVideoUrl = null;
        return;
      }

      try {
        var asset = await assetLoader.resolveStateAsset(lastStateObj.state);
        if (seq !== currentRenderSeq) return;

        var allowVideoMotion = Boolean(settings.animationsEnabled && !settings.reducedMotion);
        showMediaElement(ui.img, ui.video, asset, allowVideoMotion);

        if (expanded && ui.expandedCard) {
          showMediaElement(ui.expandedImg, ui.expandedVideo, asset, allowVideoMotion);
        } else {
          releaseVideo(ui.expandedVideo);
        }
        activeVideoUrl = allowVideoMotion && asset.isVideo ? asset.url : null;
      } catch (err) {
        onLog('Avatar render error: ' + err.message, 'warn');
        releaseVideo(ui.video);
        if (ui.img) {
          ui.img.setAttribute('src', assetLoader.SVG_FALLBACK_DATA_URL);
          ui.img.classList.remove('hidden');
        }
      }
    }

    function toggleExpanded(forceVal) {
      expanded = typeof forceVal === 'boolean' ? forceVal : !expanded;
      if (ui.expandedCard) {
        ui.expandedCard.classList.toggle('hidden', !expanded);
      }
      renderState(lastStateObj);
    }

    async function handlePackImport(files) {
      if (ui.importError) ui.importError.classList.add('hidden');
      var res = await assetLoader.importFilesAsCustomPack(files);
      if (!res.ok) {
        if (ui.importError) {
          ui.importError.textContent = res.error;
          ui.importError.classList.remove('hidden');
        }
        return;
      }
      populatePackSelect(res.pack.id);
      settingsStore.update({ packId: res.pack.id });
      await assetLoader.loadPack(res.pack.id);
      renderState(lastStateObj);
    }

    function bindEvents() {
      var clickTimer = null;
      if (ui.frameBtn) {
        ui.frameBtn.addEventListener('click', function () {
          if (clickTimer) clearTimeout(clickTimer);
          clickTimer = setTimeout(function () {
            clickTimer = null;
            toggleExpanded();
          }, 210);
        });
        ui.frameBtn.addEventListener('dblclick', function (ev) {
          ev.preventDefault();
          if (clickTimer) {
            clearTimeout(clickTimer);
            clickTimer = null;
          }
          eventBridge.onUserDoubleClick();
        });
      }

      if (ui.chkEnabled) ui.chkEnabled.addEventListener('change', function () { settingsStore.update({ enabled: ui.chkEnabled.checked }); });
      if (ui.selSize) ui.selSize.addEventListener('change', function () { settingsStore.update({ size: ui.selSize.value }); });
      if (ui.chkAnim) ui.chkAnim.addEventListener('change', function () { settingsStore.update({ animationsEnabled: ui.chkAnim.checked }); });
      if (ui.chkReduced) ui.chkReduced.addEventListener('change', function () { settingsStore.update({ reducedMotion: ui.chkReduced.checked }); });
      if (ui.chkPersonality) ui.chkPersonality.addEventListener('change', function () { settingsStore.update({ personalityMessages: ui.chkPersonality.checked }); });

      if (ui.selPack) {
        ui.selPack.addEventListener('change', async function () {
          var nextPack = ui.selPack.value;
          settingsStore.update({ packId: nextPack });
          await assetLoader.loadPack(nextPack);
          renderState(lastStateObj);
        });
      }

      if (ui.btnResetDefaults) {
        ui.btnResetDefaults.addEventListener('click', async function () {
          var def = settingsStore.resetToDefaults();
          await assetLoader.loadPack(def.packId);
          populatePackSelect(def.packId);
          renderState(lastStateObj);
        });
      }

      if (ui.fileInput) {
        ui.fileInput.addEventListener('change', function () {
          if (ui.fileInput.files && ui.fileInput.files.length > 0) {
            handlePackImport(ui.fileInput.files);
          }
        });
      }

      if (ui.dropZone) {
        ui.dropZone.addEventListener('dragover', function (e) { e.preventDefault(); ui.dropZone.classList.add('dragover'); });
        ui.dropZone.addEventListener('dragleave', function () { ui.dropZone.classList.remove('dragover'); });
        ui.dropZone.addEventListener('drop', function (e) {
          e.preventDefault();
          ui.dropZone.classList.remove('dragover');
          if (e.dataTransfer && e.dataTransfer.files) handlePackImport(e.dataTransfer.files);
        });
      }
    }

    async function init() {
      var settings = settingsStore.getAll();
      populatePackSelect(settings.packId);
      await assetLoader.loadPack(settings.packId);
      bindEvents();
      stateMachine.subscribe(renderState);
      settingsStore.subscribe(function () { renderState(lastStateObj); });
      renderState(stateMachine.getState());
    }

    function getVisibleSnapshot() {
      return {
        domState: shellEl ? shellEl.getAttribute('data-avatar-state') : null,
        domPack: shellEl ? shellEl.getAttribute('data-avatar-pack') : null,
        domMessage: shellEl ? shellEl.getAttribute('data-avatar-message') : null,
        expanded: expanded
      };
    }

    return {
      init: init,
      renderState: renderState,
      toggleExpanded: toggleExpanded,
      getVisibleSnapshot: getVisibleSnapshot,
      destroy: function () {
        releaseVideo(ui.video);
        releaseVideo(ui.expandedVideo);
      }
    };
  }

  var exported = { create: createAvatarView, createAvatarView: createAvatarView };
  global.MuseMotionAvatarView = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
