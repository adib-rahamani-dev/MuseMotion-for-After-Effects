/**
 * MuseMotion CEP CSInterface Compatibility Layer
 * Wraps window.__adobe_cep__ for Adobe After Effects CEP 9+ (Windows & macOS).
 */
(function (global) {
  'use strict';

  var SystemPath = {
    USER_DATA: 'userData',
    COMMON_FILES: 'commonFiles',
    MY_DOCUMENTS: 'myDocuments',
    APPLICATION: 'application',
    EXTENSION: 'extension',
    HOST_APPLICATION: 'hostApplication'
  };

  function CSInterface() {
    this.hostEnvironment = this.getHostEnvironment();
  }

  CSInterface.prototype.getHostEnvironment = function () {
    try {
      if (global.__adobe_cep__ && typeof global.__adobe_cep__.getHostEnvironment === 'function') {
        return JSON.parse(global.__adobe_cep__.getHostEnvironment());
      }
    } catch (_e) {}
    return {
      appName: 'AEFT',
      appVersion: 'unknown',
      appLocale: 'en_US'
    };
  };

  CSInterface.prototype.getSystemPath = function (pathType) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.getSystemPath === 'function') {
      var p = decodeURI(global.__adobe_cep__.getSystemPath(pathType));
      if (p.indexOf('file:///') === 0) {
        p = p.replace('file:///', '');
      }
      return p;
    }
    return '';
  };

  CSInterface.prototype.evalScript = function (script, callback) {
    var cb = typeof callback === 'function' ? callback : function () {};
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.evalScript === 'function') {
      global.__adobe_cep__.evalScript(script, cb);
      return;
    }
    cb('EvalScript error: __adobe_cep__ unavailable (running outside After Effects).');
  };

  CSInterface.prototype.addEventListener = function (type, listener, obj) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.addEventListener === 'function') {
      global.__adobe_cep__.addEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.removeEventListener = function (type, listener, obj) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.removeEventListener === 'function') {
      global.__adobe_cep__.removeEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.getExtensionID = function () {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.getExtensionId === 'function') {
      return global.__adobe_cep__.getExtensionId();
    }
    return 'dev.musemotion.aftereffects.panel';
  };

  CSInterface.prototype.getOSInformation = function () {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.getOSInformation === 'function') {
      return global.__adobe_cep__.getOSInformation();
    }
    return navigator.platform || 'unknown';
  };

  global.SystemPath = SystemPath;
  global.CSInterface = CSInterface;
})(window);
