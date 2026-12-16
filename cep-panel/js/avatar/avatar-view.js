(function (global) {
  'use strict';

  function createAvatarView(deps) {
    var rootEl = deps.rootEl;
    var stateMachine = deps.stateMachine;
    var assetLoader = deps.assetLoader;
    var settingsStore = deps.settingsStore;
    var speechBubble = deps.speechBubble;
    var eventBridge = deps.eventBridge;
    var onLog = deps.onLog || function () {};

    var expanded = false;
    var settingsOpen = false;
    var currentRenderSeq = 0;
    var activeVideoUrl = null;
    var lastStateObj = stateMachine.getState();

    var ui = {
      dock: rootEl,
      frameBtn: rootEl.querySelector('#avatarFrameBtn'),
      ring: rootEl.querySelector('#avatarRing'),
      img: rootEl.querySelector('#avatarImg'),
      video: rootEl.querySelector('#avatarVideo'),
      expandedVideo: rootEl.querySelector('#avatarExpandedVideo'),
      expandedImg: rootEl.querySelector('#avatarExpandedImg'),
      expandedDrawer: rootEl.querySelector('#avatarExpandedDrawer'),
      progressBarWrap: rootEl.querySelector('#avatarProgressWrap'),
      progressBarFill: rootEl.querySelector('#avatarProgressFill'),
      expandedMeta: rootEl.querySelector('#avatarExpandedMeta'),
      btnSettings: rootEl.querySelector('#btnAvatarSettings'),
      btnLoveReaction: rootEl.querySelector('#btnAvatarLove'),
      settingsPanel: rootEl.querySelector('#avatarSettingsPanel'),
      dropZone: rootEl.querySelector('#avatarDropZone'),
      fileInput: rootEl.querySelector('#avatarPackFileInput'),
      importError: rootEl.querySelector('#avatarImportError'),
      // Settings controls
      chkEnabled: rootEl.querySelector('#setAvatarEnabled'),
      selSize: rootEl.querySelector('#setAvatarSize'),
      selPack: rootEl.querySelector('#setAvatarPack'),
      chkAnim: rootEl.querySelector('#setAvatarAnim'),
      chkReduced: rootEl.querySelector('#setAvatarReduced'),
      chkBubble: rootEl.querySelector('#setAvatarBubble'),
      chkPersonality: rootEl.querySelector('#setAvatarPersonality'),
      chkSound: rootEl.querySelector('#setAvatarSound'),
      rangeVolume: rootEl.querySelector('#setAvatarVolume'),
      btnResetDefaults: rootEl.querySelector('#btnAvatarReset')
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
      if (!ui.dock) return;
      ui.dock.classList.toggle('avatar-hidden-mode', !settings.enabled);
      ui.dock.setAttribute('data-avatar-size', settings.size || 'medium');
      ui.dock.classList.toggle('avatar-reduced-motion', Boolean(settings.reducedMotion || !settings.animationsEnabled));

      if (ui.chkEnabled) ui.chkEnabled.checked = settings.enabled;
      if (ui.selSize) ui.selSize.value = settings.size;
      if (ui.chkAnim) ui.chkAnim.checked = settings.animationsEnabled;
      if (ui.chkReduced) ui.chkReduced.checked = settings.reducedMotion;
      if (ui.chkBubble) ui.chkBubble.checked = settings.showSpeechBubble;
      if (ui.chkPersonality) ui.chkPersonality.checked = settings.personalityMessages;
      if (ui.chkSound) ui.chkSound.checked = Boolean(settings.soundEnabled);
      if (ui.rangeVolume) ui.rangeVolume.value = String(settings.volume);
    }

    function populatePackSelect(activePackId) {
      if (!ui.selPack) return;
      var packs = assetLoader.listAvailablePacks();
      ui.selPack.innerHTML = '';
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
              // Fallback cleanly to poster if video autoplay fails in host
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

      if (ui.dock) {
        ui.dock.setAttribute('data-avatar-state', lastStateObj.state);
      }
      if (ui.frameBtn) {
        ui.frameBtn.title = bubbleResult.stateLabel + ' — ' + bubbleResult.message;
      }

      // Progress bar
      if (ui.progressBarWrap && ui.progressBarFill) {
        var hasProg = typeof lastStateObj.progress === 'number';
        ui.progressBarWrap.classList.toggle('hidden', !hasProg);
        if (hasProg) {
          ui.progressBarFill.style.width = Math.max(0, Math.min(100, lastStateObj.progress)) + '%';
        }
      }

      if (ui.expandedMeta) {
        ui.expandedMeta.textContent =
          'حالت: ' + bubbleResult.stateLabel + ' (' + lastStateObj.state + ')' +
          (lastStateObj.technicalMessage ? ' · ' + lastStateObj.technicalMessage : '');
      }

      if (!settings.enabled) {
        releaseVideo(ui.video);
        releaseVideo(ui.expandedVideo);
        activeVideoUrl = null;
        return;
      }

      try {
        var asset = await assetLoader.resolveStateAsset(lastStateObj.state);
        if (seq !== currentRenderSeq) return; // Newer state already superseded

        var allowVideoMotion = Boolean(settings.animationsEnabled && !settings.reducedMotion);
        showMediaElement(ui.img, ui.video, asset, allowVideoMotion);

        if (expanded) {
          showMediaElement(ui.expandedImg, ui.expandedVideo, asset, allowVideoMotion);
        } else {
          releaseVideo(ui.expandedVideo);
        }
        activeVideoUrl = allowVideoMotion && asset.isVideo ? asset.url : null;
      } catch (err) {
        onLog('Avatar render error (non-fatal): ' + err.message, 'warn');
        releaseVideo(ui.video);
        if (ui.img) {
          ui.img.setAttribute('src', assetLoader.SVG_FALLBACK_DATA_URL);
          ui.img.classList.remove('hidden');
        }
      }
    }

    function toggleExpanded(forceVal) {
      expanded = typeof forceVal === 'boolean' ? forceVal : !expanded;
      if (ui.expandedDrawer) {
        ui.expandedDrawer.classList.toggle('hidden', !expanded);
      }
      renderState(lastStateObj);
    }

    function toggleSettings(forceVal) {
      settingsOpen = typeof forceVal === 'boolean' ? forceVal : !settingsOpen;
      if (ui.settingsPanel) {
        ui.settingsPanel.classList.toggle('hidden', !settingsOpen);
      }
    }

    async function handlePackImport(files) {
      if (ui.importError) ui.importError.classList.add('hidden');
      var res = await assetLoader.importFilesAsCustomPack(files);
      if (!res.ok) {
        if (ui.importError) {
          ui.importError.textContent = res.error;
          ui.importError.classList.remove('hidden');
        }
        onLog('Avatar pack import rejected: ' + res.error, 'warn');
        return;
      }
      populatePackSelect(res.pack.id);
      settingsStore.update({ packId: res.pack.id });
      await assetLoader.loadPack(res.pack.id);
      onLog('Imported custom Avatar Pack: ' + res.pack.name, 'ok');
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
        ui.frameBtn.addEventListener('contextmenu', function (ev) {
          ev.preventDefault();
          toggleSettings();
        });
      }

      if (ui.btnSettings) {
        ui.btnSettings.addEventListener('click', function () { toggleSettings(); });
      }
      if (ui.btnLoveReaction) {
        ui.btnLoveReaction.addEventListener('click', function () { eventBridge.onUserPositiveFeedback(); });
      }

      if (ui.chkEnabled) ui.chkEnabled.addEventListener('change', function () { settingsStore.update({ enabled: ui.chkEnabled.checked }); });
      if (ui.selSize) ui.selSize.addEventListener('change', function () { settingsStore.update({ size: ui.selSize.value }); });
      if (ui.chkAnim) ui.chkAnim.addEventListener('change', function () { settingsStore.update({ animationsEnabled: ui.chkAnim.checked }); });
      if (ui.chkReduced) ui.chkReduced.addEventListener('change', function () { settingsStore.update({ reducedMotion: ui.chkReduced.checked }); });
      if (ui.chkBubble) ui.chkBubble.addEventListener('change', function () { settingsStore.update({ showSpeechBubble: ui.chkBubble.checked }); });
      if (ui.chkPersonality) ui.chkPersonality.addEventListener('change', function () { settingsStore.update({ personalityMessages: ui.chkPersonality.checked }); });
      if (ui.rangeVolume) ui.rangeVolume.addEventListener('input', function () { settingsStore.update({ volume: Number(ui.rangeVolume.value) }); });

      if (ui.selPack) {
        ui.selPack.addEventListener('change', async function () {
          var nextPack = ui.selPack.value;
          settingsStore.update({ packId: nextPack });
          var loadRes = await assetLoader.loadPack(nextPack);
          if (!loadRes.ok) {
            onLog(loadRes.error, 'warn');
          }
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
        ui.dropZone.addEventListener('dragover', function (e) {
          e.preventDefault();
          ui.dropZone.classList.add('dragover');
        });
        ui.dropZone.addEventListener('dragleave', function () {
          ui.dropZone.classList.remove('dragover');
        });
        ui.dropZone.addEventListener('drop', function (e) {
          e.preventDefault();
          ui.dropZone.classList.remove('dragover');
          if (e.dataTransfer && e.dataTransfer.files) {
            handlePackImport(e.dataTransfer.files);
          }
        });
      }
    }

    async function init() {
      var settings = settingsStore.getAll();
      populatePackSelect(settings.packId);
      var loadRes = await assetLoader.loadPack(settings.packId);
      if (!loadRes.ok) {
        onLog(loadRes.error, 'warn');
      }
      bindEvents();
      stateMachine.subscribe(renderState);
      settingsStore.subscribe(function () { renderState(lastStateObj); });
      renderState(stateMachine.getState());
    }

    function destroy() {
      releaseVideo(ui.video);
      releaseVideo(ui.expandedVideo);
    }

    return {
      init: init,
      renderState: renderState,
      toggleExpanded: toggleExpanded,
      toggleSettings: toggleSettings,
      destroy: destroy
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createAvatarView: createAvatarView };
  } else {
    global.MuseMotionAvatarView = { create: createAvatarView };
  }
})(typeof window !== 'undefined' ? window : globalThis);
