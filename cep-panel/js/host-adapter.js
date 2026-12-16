/**
 * MuseMotion Host Adapter Abstraction
 *
 * Isolates CEP / ExtendScript specifics from the Panel UI and Bridge client
 * so future migration to Adobe UXP only requires replacing this adapter.
 */
(function (global) {
  'use strict';

  function createCepHostAdapter() {
    var cs = new global.CSInterface();
    var jsxLoaded = false;

    function escapeForEvalScript(str) {
      return String(str)
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n');
    }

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

      // Fallback: explicitly load bundled or modular ExtendScript from extension path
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

      var payloadStr = escapeForEvalScript(JSON.stringify(commandObj));
      var rawResult = await evalPromise('MuseMotion_Execute("' + payloadStr + '")');

      try {
        return JSON.parse(rawResult);
      } catch (err) {
        return {
          id: commandObj.id,
          status: 'failed',
          summary: 'Invalid JSON returned from ExtendScript.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          error: {
            code: 'JSX_INVALID_RESPONSE',
            message: 'Could not parse ExtendScript JSON response.',
            technicalDetails: String(rawResult)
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

    function readBinaryFileAsBase64(filePath) {
      if (global.cep && global.cep.fs && typeof global.cep.fs.readFile === 'function') {
        var res = global.cep.fs.readFile(filePath, global.cep.encoding.Base64);
        if (res.err === 0) {
          return res.data;
        }
        throw new Error('cep.fs.readFile failed with code ' + res.err);
      }
      if (typeof require === 'function') {
        var fs = require('fs');
        return fs.readFileSync(filePath).toString('base64');
      }
      throw new Error('No CEP or Node filesystem API available to read captured frame.');
    }

    function deleteTempFile(filePath) {
      try {
        if (global.cep && global.cep.fs && typeof global.cep.fs.deleteFile === 'function') {
          global.cep.fs.deleteFile(filePath);
          return true;
        }
        if (typeof require === 'function') {
          var fs = require('fs');
          if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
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
      executeCommand: executeCommand,
      getProjectSummary: getProjectSummary,
      readBinaryFileAsBase64: readBinaryFileAsBase64,
      deleteTempFile: deleteTempFile,
      getHostMeta: getHostMeta
    };
  }

  global.MuseMotionHostAdapter = {
    create: createCepHostAdapter
  };
})(window);
