(function (global) {
  'use strict';

  var STORAGE_KEY = 'musemotion.avatar.settings.v1';

  var DEFAULT_SETTINGS = {
    enabled: true,
    size: 'medium', // 'small' | 'medium' | 'large'
    packId: 'default',
    animationsEnabled: true,
    reducedMotion: false,
    showSpeechBubble: true,
    personalityMessages: true,
    soundEnabled: false, // Strictly muted in v1
    volume: 0.5
  };

  function createAvatarSettings(storage) {
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    var listeners = [];
    var current = load();

    function cloneDefaults() {
      var copy = {};
      var k;
      for (k in DEFAULT_SETTINGS) {
        if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)) {
          copy[k] = DEFAULT_SETTINGS[k];
        }
      }
      if (typeof global !== 'undefined' && typeof global.matchMedia === 'function') {
        try {
          if (global.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            copy.reducedMotion = true;
          }
        } catch (_e) {}
      }
      return copy;
    }

    function sanitize(raw) {
      var base = cloneDefaults();
      if (!raw || typeof raw !== 'object') return base;
      if (typeof raw.enabled === 'boolean') base.enabled = raw.enabled;
      if (raw.size === 'small' || raw.size === 'medium' || raw.size === 'large') base.size = raw.size;
      if (typeof raw.packId === 'string' && raw.packId.trim()) base.packId = raw.packId.trim();
      if (typeof raw.animationsEnabled === 'boolean') base.animationsEnabled = raw.animationsEnabled;
      if (typeof raw.reducedMotion === 'boolean') base.reducedMotion = raw.reducedMotion;
      if (typeof raw.showSpeechBubble === 'boolean') base.showSpeechBubble = raw.showSpeechBubble;
      if (typeof raw.personalityMessages === 'boolean') base.personalityMessages = raw.personalityMessages;
      if (typeof raw.soundEnabled === 'boolean') base.soundEnabled = false; // v1 enforces silent audio
      if (typeof raw.volume === 'number' && isFinite(raw.volume)) {
        base.volume = Math.max(0, Math.min(1, raw.volume));
      }
      return base;
    }

    function load() {
      try {
        if (store) {
          var raw = store.getItem(STORAGE_KEY);
          if (raw) return sanitize(JSON.parse(raw));
        }
      } catch (_err) {}
      return cloneDefaults();
    }

    function persist() {
      try {
        if (store) {
          store.setItem(STORAGE_KEY, JSON.stringify(current));
        }
      } catch (_err) {}
    }

    function notify() {
      var snap = getAll();
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](snap); } catch (_e) {}
      }
    }

    function getAll() {
      return Object.assign({}, current);
    }

    function update(patch) {
      current = sanitize(Object.assign({}, current, patch));
      persist();
      notify();
      return getAll();
    }

    function resetToDefaults() {
      current = cloneDefaults();
      persist();
      notify();
      return getAll();
    }

    function subscribe(fn) {
      if (typeof fn === 'function') listeners.push(fn);
      return function unsubscribe() {
        listeners = listeners.filter(function (item) { return item !== fn; });
      };
    }

    return {
      DEFAULT_SETTINGS: DEFAULT_SETTINGS,
      getAll: getAll,
      update: update,
      resetToDefaults: resetToDefaults,
      subscribe: subscribe
    };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createAvatarSettings: createAvatarSettings, DEFAULT_SETTINGS: DEFAULT_SETTINGS };
  } else {
    global.MuseMotionAvatarSettings = { create: createAvatarSettings, DEFAULT_SETTINGS: DEFAULT_SETTINGS };
  }
})(typeof window !== 'undefined' ? window : globalThis);
