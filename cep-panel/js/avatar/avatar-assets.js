(function (global) {
  'use strict';

  var ALLOWED_STATES = [
    'idle', 'greeting', 'listening', 'looking', 'thinking', 'talking', 'working', 'loading',
    'moving_cursor', 'clicking', 'dragging', 'typing',
    'approval', 'waiting_approval', 'happy', 'excited', 'surprised', 'confused', 'sleepy', 'offline',
    'paused', 'emergency_stopped', 'love', 'grumpy', 'sad', 'error', 'success'
  ];

  var ALLOWED_EXTS = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif'
  };

  var MAX_ASSET_BYTES = 15 * 1024 * 1024;
  var CUSTOM_PACKS_KEY = 'musemotion.avatar.customPacks.v1';

  // Pure-black inline SVG fallback used ONLY if all pack files fail/missing
  var SVG_FALLBACK_DATA_URL = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
    '<rect width="120" height="120" fill="#000000"/>' +
    '<circle cx="60" cy="64" r="38" fill="#d9a86c"/>' +
    '<polygon points="28,36 42,20 46,40" fill="#c68f4d"/>' +
    '<polygon points="92,36 78,20 74,40" fill="#c68f4d"/>' +
    '<circle cx="47" cy="58" r="4.5" fill="#1a120b"/>' +
    '<circle cx="73" cy="58" r="4.5" fill="#1a120b"/>' +
    '<ellipse cx="60" cy="70" rx="8" ry="6" fill="#6b3e3e"/>' +
    '</svg>'
  );

  function getExt(filename) {
    var m = /\.([a-zA-Z0-9]+)$/.exec(String(filename || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function isVideoMime(mime) {
    return typeof mime === 'string' && mime.indexOf('video/') === 0;
  }

  function createAvatarAssetLoader(options) {
    options = options || {};
    var baseAssetPath = options.baseAssetPath || 'assets/avatar';
    var storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    var fsCheck = options.fileExistsFn || null;
    var readManifestFn = options.readManifestFn || null;

    var activePack = null;
    var customPacks = loadCustomPacks();
    var resolvedCache = {};
    var preloadedUrls = {};

    function loadCustomPacks() {
      try {
        if (storage) {
          var raw = storage.getItem(CUSTOM_PACKS_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') return parsed;
          }
        }
      } catch (_err) {}
      return {};
    }

    function saveCustomPacks() {
      try {
        if (storage) {
          storage.setItem(CUSTOM_PACKS_KEY, JSON.stringify(customPacks));
        }
      } catch (_err) {}
    }

    function resolveLocalFsPath(relOrUrl) {
      try {
        if (typeof require !== 'function' || typeof window === 'undefined' || !window.location) return null;
        if (window.location.protocol !== 'file:') return null;
        var path = require('path');
        var baseDir = decodeURI(window.location.pathname).replace(/^\/([A-Za-z]:)/, '$1');
        baseDir = path.dirname(baseDir);
        return path.resolve(baseDir, relOrUrl);
      } catch (_e) {
        return null;
      }
    }

    async function fetchJsonSafe(url) {
      if (readManifestFn) {
        return readManifestFn(url);
      }
      var localPath = resolveLocalFsPath(url);
      if (localPath) {
        var fs = require('fs');
        if (!fs.existsSync(localPath)) throw new Error('File not found: ' + url);
        return JSON.parse(fs.readFileSync(localPath, 'utf8'));
      }
      if (typeof XMLHttpRequest !== 'undefined') {
        return new Promise(function (resolve, reject) {
          var xhr = new XMLHttpRequest();
          xhr.open('GET', url, true);
          xhr.onload = function () {
            if (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) {
              try { resolve(JSON.parse(xhr.responseText)); } catch (e) { reject(e); }
            } else {
              reject(new Error('HTTP ' + xhr.status));
            }
          };
          xhr.onerror = function () { reject(new Error('XHR error')); };
          xhr.send();
        });
      }
      if (typeof fetch === 'function') {
        var res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      }
      throw new Error('No manifest loader available');
    }

    async function checkAssetExists(url) {
      if (fsCheck) return fsCheck(url);
      if (typeof url === 'string' && url.indexOf('data:') === 0) return true;
      if (typeof url === 'string' && url.indexOf('blob:') === 0) return true;
      var localPath = resolveLocalFsPath(url);
      if (localPath) {
        try {
          return require('fs').existsSync(localPath);
        } catch (_e) {
          return false;
        }
      }
      var ext = getExt(url);
      if ((ext === 'png' || ext === 'webp' || ext === 'gif' || ext === 'svg') && typeof Image !== 'undefined') {
        return new Promise(function (resolve) {
          var probe = new Image();
          probe.onload = function () { resolve(true); };
          probe.onerror = function () { resolve(false); };
          probe.src = url;
        });
      }
      if ((ext === 'mp4' || ext === 'webm') && typeof document !== 'undefined') {
        return new Promise(function (resolve) {
          var v = document.createElement('video');
          var done = false;
          var finish = function (ok) {
            if (done) return;
            done = true;
            v.removeAttribute('src');
            v.load();
            resolve(ok);
          };
          v.onloadedmetadata = function () { finish(true); };
          v.onerror = function () { finish(false); };
          setTimeout(function () { finish(false); }, 1200);
          v.preload = 'metadata';
          v.src = url;
        });
      }
      return true;
    }

    function validateManifest(manifest) {
      if (!manifest || typeof manifest !== 'object') {
        return { ok: false, error: 'فایل manifest.json نامعتبر یا خالی است.' };
      }
      if (!manifest.name || !manifest.states || typeof manifest.states !== 'object') {
        return { ok: false, error: 'ساختار manifest.json ناقص است (فیلدهای name یا states یافت نشد).' };
      }
      return { ok: true };
    }

    async function loadPack(packId) {
      packId = packId || 'default';
      resolvedCache = {};

      if (customPacks[packId]) {
        activePack = customPacks[packId];
        return { ok: true, pack: activePack };
      }

      var manifestUrl = baseAssetPath + '/' + packId + '/manifest.json';
      try {
        var manifest = await fetchJsonSafe(manifestUrl);
        var valid = validateManifest(manifest);
        if (!valid.ok) {
          throw new Error(valid.error);
        }
        activePack = {
          id: manifest.id || packId,
          name: manifest.name,
          version: manifest.version || '1.0.0',
          baseUrl: baseAssetPath + '/' + packId,
          states: manifest.states,
          isCustom: false
        };
        preloadCoreAssets();
        return { ok: true, pack: activePack };
      } catch (err) {
        activePack = {
          id: 'fallback',
          name: 'Fallback SVG',
          version: '1.0.0',
          baseUrl: '',
          states: {
            idle: { file: SVG_FALLBACK_DATA_URL, type: 'image/svg+xml', loop: true, durationMs: 0, fallback: null }
          },
          loadError: err.message
        };
        return { ok: false, error: 'بارگذاری پک آواتار با خطا مواجه شد: ' + err.message, pack: activePack };
      }
    }

    async function resolveStateAsset(stateName) {
      if (!activePack) {
        await loadPack('default');
      }
      if (resolvedCache[stateName]) {
        return resolvedCache[stateName];
      }

      var visited = {};
      var cursor = ALLOWED_STATES.indexOf(stateName) !== -1 ? stateName : 'idle';

      while (cursor && !visited[cursor]) {
        visited[cursor] = true;
        var def = activePack.states[cursor];
        if (def && def.file) {
          var ext = getExt(def.file);
          var mime = def.type || ALLOWED_EXTS[ext] || 'image/png';
          var url = (def.file.indexOf('data:') === 0 || def.file.indexOf('blob:') === 0 || def.file.indexOf('http') === 0)
            ? def.file
            : (activePack.baseUrl ? activePack.baseUrl + '/' + def.file : def.file);
          var exists = await checkAssetExists(url);
          if (exists) {
            var posterUrl = null;
            if (def.poster) {
              posterUrl = (def.poster.indexOf('data:') === 0 || def.poster.indexOf('blob:') === 0)
                ? def.poster
                : (activePack.baseUrl ? activePack.baseUrl + '/' + def.poster : def.poster);
            }
            var resolved = {
              state: stateName,
              resolvedFromState: cursor,
              url: url,
              posterUrl: posterUrl,
              type: mime,
              isVideo: isVideoMime(mime),
              loop: def.loop !== false,
              durationMs: Number(def.durationMs || 0),
              isFallback: cursor !== stateName
            };
            resolvedCache[stateName] = resolved;
            return resolved;
          }
        }
        cursor = (def && def.fallback) ? def.fallback : (cursor !== 'idle' ? 'idle' : null);
      }

      var ultimateFallback = {
        state: stateName,
        resolvedFromState: 'svg_fallback',
        url: SVG_FALLBACK_DATA_URL,
        posterUrl: SVG_FALLBACK_DATA_URL,
        type: 'image/svg+xml',
        isVideo: false,
        loop: true,
        durationMs: 0,
        isFallback: true
      };
      resolvedCache[stateName] = ultimateFallback;
      return ultimateFallback;
    }

    function preloadCoreAssets() {
      if (typeof Image === 'undefined' || !activePack || !activePack.states) return;
      ['idle', 'working', 'thinking', 'loading', 'sad', 'love'].forEach(function (st) {
        var def = activePack.states[st];
        if (!def) return;
        var target = def.poster || (!isVideoMime(def.type) ? def.file : null);
        if (!target) return;
        var url = (target.indexOf('data:') === 0 || target.indexOf('blob:') === 0)
          ? target
          : activePack.baseUrl + '/' + target;
        if (!preloadedUrls[url]) {
          preloadedUrls[url] = true;
          var img = new Image();
          img.src = url;
        }
      });
    }

    async function importFilesAsCustomPack(fileList, packName) {
      if (!fileList || fileList.length === 0) {
        return { ok: false, error: 'هیچ فایلی انتخاب یا رها نشد.' };
      }

      var manifestData = null;
      var filesByName = {};
      var i, file, ext;

      for (i = 0; i < fileList.length; i++) {
        file = fileList[i];
        var baseName = file.name;
        if (baseName === 'manifest.json') {
          try {
            var txt = await file.text();
            manifestData = JSON.parse(txt);
            var check = validateManifest(manifestData);
            if (!check.ok) return { ok: false, error: check.error };
          } catch (e) {
            return { ok: false, error: 'خطا در خواندن manifest.json: ' + e.message };
          }
          continue;
        }

        ext = getExt(baseName);
        if (!ALLOWED_EXTS[ext]) {
          return {
            ok: false,
            error: 'فرمت فایل "' + baseName + '" مجاز نیست. فرمت‌های مجاز: PNG، WebP، GIF، WebM و MP4.'
          };
        }
        if (file.size > MAX_ASSET_BYTES) {
          return {
            ok: false,
            error: 'حجم فایل "' + baseName + '" بیش از ۱۵ مگابایت است.'
          };
        }

        filesByName[baseName] = file;
      }

      var states = {};
      var stateCount = 0;

      function fileToDataUrl(f) {
        return new Promise(function (resolve, reject) {
          var reader = new FileReader();
          reader.onload = function () { resolve(reader.result); };
          reader.onerror = function () { reject(new Error('FileReader error')); };
          reader.readAsDataURL(f);
        });
      }

      if (manifestData && manifestData.states) {
        for (var st in manifestData.states) {
          if (!Object.prototype.hasOwnProperty.call(manifestData.states, st)) continue;
          if (ALLOWED_STATES.indexOf(st) === -1) continue;
          var entry = manifestData.states[st];
          if (entry && entry.file && filesByName[entry.file]) {
            var dataUrl = await fileToDataUrl(filesByName[entry.file]);
            states[st] = {
              file: dataUrl,
              type: entry.type || ALLOWED_EXTS[getExt(entry.file)],
              loop: entry.loop !== false,
              durationMs: Number(entry.durationMs || 0),
              fallback: entry.fallback || 'idle'
            };
            stateCount++;
          }
        }
      } else {
        for (var fname in filesByName) {
          if (!Object.prototype.hasOwnProperty.call(filesByName, fname)) continue;
          var stem = fname.replace(/\.[^.]+$/, '').toLowerCase();
          if (ALLOWED_STATES.indexOf(stem) !== -1) {
            var dUrl = await fileToDataUrl(filesByName[fname]);
            states[stem] = {
              file: dUrl,
              type: ALLOWED_EXTS[getExt(fname)],
              loop: true,
              durationMs: 0,
              fallback: stem === 'idle' ? null : 'idle'
            };
            stateCount++;
          }
        }
      }

      if (stateCount === 0) {
        return {
          ok: false,
          error: 'هیچ فایل حالت معتبری یافت نشد. نام فایل‌ها باید مطابق حالت‌ها (مثل idle.png یا happy.mp4) یا با manifest.json باشد.'
        };
      }

      var customId = 'custom_' + Date.now();
      var newPack = {
        id: customId,
        name: (manifestData && manifestData.name) || packName || 'پک سفارشی کاربر',
        version: (manifestData && manifestData.version) || '1.0.0',
        baseUrl: '',
        states: states,
        isCustom: true
      };

      customPacks[customId] = newPack;
      saveCustomPacks();
      return { ok: true, pack: newPack };
    }

    function listAvailablePacks() {
      var list = [{ id: 'default', name: 'Chow Chow (پیش‌فرض)', isCustom: false }];
      for (var id in customPacks) {
        if (Object.prototype.hasOwnProperty.call(customPacks, id)) {
          list.push({ id: id, name: customPacks[id].name, isCustom: true });
        }
      }
      return list;
    }

    return {
      ALLOWED_STATES: ALLOWED_STATES,
      ALLOWED_EXTS: ALLOWED_EXTS,
      SVG_FALLBACK_DATA_URL: SVG_FALLBACK_DATA_URL,
      loadPack: loadPack,
      resolveStateAsset: resolveStateAsset,
      importFilesAsCustomPack: importFilesAsCustomPack,
      listAvailablePacks: listAvailablePacks,
      getActivePack: function () { return activePack; }
    };
  }

  var exported = {
    create: createAvatarAssetLoader,
    createAvatarAssetLoader: createAvatarAssetLoader,
    ALLOWED_STATES: ALLOWED_STATES,
    ALLOWED_EXTS: ALLOWED_EXTS
  };
  global.MuseMotionAvatarAssets = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
