/**
 * MuseMotion Host Adapter Abstraction (Hardened)
 *
 * Isolates CEP / ExtendScript specifics from the Panel UI and Bridge client
 * so future migration to Adobe UXP only requires replacing this adapter.
 *
 * Security hardening:
 * - Strictly ASCII-escapes every non-ASCII, quote, backslash, control char,
 *   and U+2028/U+2029 line separator before evalScript string interpolation.
 * - Restricts temp frame reading/deletion to verified regular .png files inside os.tmpdir().
 */
(function (global) {
  'use strict';

  function escapeForEvalScript(str) {
    var s = String(str);
    var out = '';
    var i, code, ch;
    for (i = 0; i < s.length; i++) {
      code = s.charCodeAt(i);
      ch = s.charAt(i);
      if (ch === '\\') {
        out += '\\\\';
      } else if (ch === '"') {
        out += '\\"';
      } else if (ch === "'") {
        out += "\\'";
      } else if (code === 10) {
        out += '\\n';
      } else if (code === 13) {
        out += '\\r';
      } else if (code === 9) {
        out += '\\t';
      } else if (code < 32 || code >= 127) {
        // Escapes all control chars, U+2028, U+2029, and non-ASCII into pure ASCII \uXXXX
        out += '\\u' + ('0000' + code.toString(16)).slice(-4);
      } else {
        out += ch;
      }
    }
    return out;
  }

  function createCepHostAdapter() {
    var cs = new global.CSInterface();
    var jsxLoaded = false;

    function evalPromise(script) {
      return new Promise(function (resolve) {
        cs.evalScript(script, function (res) {
          resolve(res);
        });
      });
    }

    async function ensureExtendScriptLoaded() {
      if (jsxLoaded) return true;
      var pingRes = await evalPromise('typeof MuseMotion_Execute === "function" ? "ok" : "missing"');
      if (pingRes === 'ok') {
        jsxLoaded = true;
        return true;
      }

      var extPath = cs.getSystemPath(global.SystemPath.EXTENSION);
      if (extPath) {
        var bundlePath = extPath.replace(/\\/g, '/') + '/jsx/musemotion.bundle.jsx';
        var devEntryPath = extPath.replace(/\\/g, '/') + '/../extendscript/musemotion.jsx';
        var loadScript =
          '(function(){' +
          'var f1 = new File("' + escapeForEvalScript(bundlePath) + '");' +
          'if (f1.exists) { $.evalFile(f1); return "loaded_bundle"; }' +
          'var f2 = new File("' + escapeForEvalScript(devEntryPath) + '");' +
          'if (f2.exists) { $.evalFile(f2); return "loaded_dev"; }' +
          'return "not_found";' +
          '})();';
        var loadRes = await evalPromise(loadScript);
        if (loadRes === 'loaded_bundle' || loadRes === 'loaded_dev') {
          jsxLoaded = true;
          return true;
        }
      }
      return false;
    }

    async function executeCommand(commandObj) {
      var loaded = await ensureExtendScriptLoaded();
      if (!loaded) {
        return {
          id: commandObj.id,
          status: 'failed',
          summary: 'ExtendScript engine not loaded in After Effects.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          error: {
            code: 'JSX_NOT_LOADED',
            message: 'MuseMotion_Execute is unavailable in After Effects ExtendScript context.'
          }
        };
      }

      // Only pass strict structured envelope fields to ExtendScript
      var safeEnvelope = {
        id: String(commandObj.id || 'unknown'),
        tool: String(commandObj.tool || ''),
        arguments: (commandObj.arguments && typeof commandObj.arguments === 'object') ? commandObj.arguments : {}
      };
      var payloadStr = escapeForEvalScript(JSON.stringify(safeEnvelope));
      var rawResult = await evalPromise('MuseMotion_Execute("' + payloadStr + '")');

      try {
        return JSON.parse(rawResult);
      } catch (_err) {
        return {
          id: safeEnvelope.id,
          status: 'failed',
          summary: 'Invalid JSON returned from ExtendScript.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          error: {
            code: 'JSX_INVALID_RESPONSE',
            message: 'Could not parse ExtendScript JSON response.'
          }
        };
      }
    }

    async function getProjectSummary() {
      var loaded = await ensureExtendScriptLoaded();
      if (!loaded) return null;
      var raw = await evalPromise('MuseMotion_GetProjectSummary()');
      try {
        return JSON.parse(raw);
      } catch (_err) {
        return null;
      }
    }

    function verifyCapturedFramePath(filePath) {
      if (typeof filePath !== 'string' || !filePath.trim() || filePath.indexOf('\0') !== -1) {
        throw new Error('Invalid frame file path.');
      }
      if (typeof require === 'function') {
        var fs = require('fs');
        var path = require('path');
        var os = require('os');
        var resolvedTemp = fs.realpathSync(os.tmpdir());
        var resolvedTarget = fs.realpathSync(filePath);
        var rel = path.relative(resolvedTemp, resolvedTarget);
        if (rel.indexOf('..') === 0 || path.isAbsolute(rel)) {
          throw new Error('Captured frame path escapes OS temp directory.');
        }
        var base = path.basename(resolvedTarget);
        if (!/^musemotion_frame_[a-zA-Z0-9_-]+\.png$/.test(base)) {
          throw new Error('Unexpected captured frame filename.');
        }
        var lst = fs.lstatSync(filePath);
        if (!lst.isFile() || lst.isSymbolicLink()) {
          throw new Error('Captured frame target must be a regular non-symlink file.');
        }
        return resolvedTarget;
      }
      var simpleBase = filePath.replace(/\\/g, '/').split('/').pop();
      if (!/^musemotion_frame_[a-zA-Z0-9_-]+\.png$/.test(simpleBase)) {
        throw new Error('Unexpected captured frame filename.');
      }
      return filePath;
    }

    function readBinaryFileAsBase64(filePath) {
      var safePath = verifyCapturedFramePath(filePath);
      if (global.cep && global.cep.fs && typeof global.cep.fs.readFile === 'function') {
        var res = global.cep.fs.readFile(safePath, global.cep.encoding.Base64);
        if (res.err === 0) {
          return res.data;
        }
        throw new Error('cep.fs.readFile failed with code ' + res.err);
      }
      if (typeof require === 'function') {
        var fs = require('fs');
        return fs.readFileSync(safePath).toString('base64');
      }
      throw new Error('No CEP or Node filesystem API available to read captured frame.');
    }

    function deleteTempFile(filePath) {
      try {
        var safePath = verifyCapturedFramePath(filePath);
        if (global.cep && global.cep.fs && typeof global.cep.fs.deleteFile === 'function') {
          global.cep.fs.deleteFile(safePath);
          return true;
        }
        if (typeof require === 'function') {
          var fs = require('fs');
          if (fs.existsSync(safePath)) fs.unlinkSync(safePath);
          return true;
        }
      } catch (_err) {}
      return false;
    }

    function getHostMeta() {
      var env = cs.getHostEnvironment();
      return {
        runtime: 'CEP',
        aeVersion: env.appVersion || 'unknown',
        platform: cs.getOSInformation()
      };
    }

    return {
      runtime: 'CEP',
      escapeForEvalScript: escapeForEvalScript,
      executeCommand: executeCommand,
      getProjectSummary: getProjectSummary,
      readBinaryFileAsBase64: readBinaryFileAsBase64,
      deleteTempFile: deleteTempFile,
      getHostMeta: getHostMeta
    };
  }

  var api = {
    create: createCepHostAdapter,
    escapeForEvalScript: escapeForEvalScript
  };
  global.MuseMotionHostAdapter = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
