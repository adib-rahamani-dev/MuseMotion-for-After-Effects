/**
 * MuseMotion Direct Cloud Relay Connector (Hardened, Zero-Trust)
 *
 * Runs inside CEP Panel when Local Bridge is not delegating relay polling:
 * - Requires HTTPS outside loopback and valid token (fails closed when unconfigured)
 * - Uses POST /api/relay/poll with X-MuseMotion-Device
 * - Sends privacy-minimized heartbeats (never leaks project content/layer names)
 * - Re-validates every tool against the allowlist, 4-mode access level, command expiration,
 *   and local human approval gate before touching After Effects.
 */
(function (global) {
  'use strict';

  var DEFAULT_RELAY_URL = 'https://musemotion-relay.vercel.app';
  var HEARTBEAT_INTERVAL_MS = 12000;
  var POLL_INTERVAL_MS = 2200;

  var ALLOWLISTED_TOOLS = {
    // Read & Timeline
    get_project_info: { access: 'observe_only', mutating: false, sensitive: false },
    list_compositions: { access: 'observe_only', mutating: false, sensitive: false },
    get_composition_info: { access: 'observe_only', mutating: false, sensitive: false },
    open_composition: { access: 'api_edit', mutating: false, sensitive: false },
    list_layers: { access: 'observe_only', mutating: false, sensitive: false },
    get_layer_info: { access: 'observe_only', mutating: false, sensitive: false },
    list_text_layers: { access: 'observe_only', mutating: false, sensitive: false },
    list_fonts_used: { access: 'observe_only', mutating: false, sensitive: false },
    get_selected_layers: { access: 'observe_only', mutating: false, sensitive: false },
    get_current_time: { access: 'observe_only', mutating: false, sensitive: false },
    set_current_time: { access: 'api_edit', mutating: false, sensitive: false },
    set_work_area: { access: 'api_edit', mutating: true, sensitive: false },
    add_marker: { access: 'api_edit', mutating: true, sensitive: false },
    list_markers: { access: 'observe_only', mutating: false, sensitive: false },
    capture_current_frame: { access: 'observe_only', mutating: false, sensitive: false },
    // Audio & Assets
    list_project_assets: { access: 'observe_only', mutating: false, sensitive: false },
    add_audio_layer: { access: 'api_edit', mutating: true, sensitive: false },
    duplicate_layer_at_time: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_timing: { access: 'api_edit', mutating: true, sensitive: false },
    set_audio_levels: { access: 'api_edit', mutating: true, sensitive: false },
    get_audio_layer_info: { access: 'observe_only', mutating: false, sensitive: false },
    // Text & Fonts
    set_font: { access: 'api_edit', mutating: true, sensitive: false },
    set_font_size: { access: 'api_edit', mutating: true, sensitive: false },
    set_text_color: { access: 'api_edit', mutating: true, sensitive: false },
    replace_text: { access: 'api_edit', mutating: true, sensitive: true },
    set_text_alignment: { access: 'api_edit', mutating: true, sensitive: false },
    set_tracking: { access: 'api_edit', mutating: true, sensitive: false },
    set_leading: { access: 'api_edit', mutating: true, sensitive: false },
    // Layers
    create_text_layer: { access: 'api_edit', mutating: true, sensitive: false },
    create_solid_layer: { access: 'api_edit', mutating: true, sensitive: false },
    create_shape_layer: { access: 'api_edit', mutating: true, sensitive: false },
    duplicate_layer: { access: 'api_edit', mutating: true, sensitive: false },
    rename_layer: { access: 'api_edit', mutating: true, sensitive: false },
    reorder_layer: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_position: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_scale: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_rotation: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_opacity: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_visibility: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_solo: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_shy: { access: 'api_edit', mutating: true, sensitive: false },
    set_layer_lock: { access: 'api_edit', mutating: true, sensitive: false },
    delete_layer: { access: 'api_edit', mutating: true, sensitive: true },
    precompose_layers: { access: 'api_edit', mutating: true, sensitive: true },
    // Effects & Animation
    list_installed_effects: { access: 'observe_only', mutating: false, sensitive: false },
    inspect_effect_parameters: { access: 'observe_only', mutating: false, sensitive: false },
    apply_effect_chain: { access: 'api_edit', mutating: true, sensitive: false },
    add_effect: { access: 'api_edit', mutating: true, sensitive: false },
    set_effect_property: { access: 'api_edit', mutating: true, sensitive: false },
    apply_expression_template: { access: 'api_edit', mutating: true, sensitive: false },
    add_expression: { access: 'api_edit', mutating: true, sensitive: true },
    remove_expression: { access: 'api_edit', mutating: true, sensitive: true },
    add_keyframe: { access: 'api_edit', mutating: true, sensitive: false },
    set_keyframe_value: { access: 'api_edit', mutating: true, sensitive: false },
    apply_easy_ease: { access: 'api_edit', mutating: true, sensitive: false },
    // Project & Render
    save_project_copy: { access: 'api_edit', mutating: true, sensitive: false },
    save_project: { access: 'full_access', mutating: true, sensitive: true },
    list_render_queue: { access: 'observe_only', mutating: false, sensitive: false },
    add_to_render_queue: { access: 'full_access', mutating: true, sensitive: false },
    set_render_output: { access: 'full_access', mutating: true, sensitive: true },
    remove_render_queue_item: { access: 'full_access', mutating: true, sensitive: true },
    start_render: { access: 'full_access', mutating: true, sensitive: true },
    // Avatar UI
    set_avatar_state: { access: 'observe_only', mutating: false, sensitive: false, avatarOnly: true },
    get_avatar_state: { access: 'observe_only', mutating: false, sensitive: false, avatarOnly: true },
    set_avatar_message: { access: 'observe_only', mutating: false, sensitive: false, avatarOnly: true },
    play_avatar_reaction: { access: 'observe_only', mutating: false, sensitive: false, avatarOnly: true },
    set_avatar_pack: { access: 'observe_only', mutating: false, sensitive: false, avatarOnly: true }
  };

  var ACCESS_RANK = {
    observe_only: 1,
    read_only: 1,
    api_edit: 2,
    safe_edit: 2,
    guided_computer_use: 3,
    full_access: 4,
    full_control: 4
  };

  function isSafeRelayUrl(urlStr) {
    try {
      var u = new URL(urlStr);
      if (u.protocol === 'https:') return true;
      if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
      return false;
    } catch (_e) {
      return false;
    }
  }

  function createRelayConnector(options) {
    options = options || {};
    var relayUrl = options.relayUrl || DEFAULT_RELAY_URL;
    var token = options.token || '';
    var deviceId = options.deviceId || 'default';
    var getAccessLevel = options.getAccessLevel || function () { return 'api_edit'; };
    var getRequireBroadApproval = options.getRequireBroadApproval || function () { return true; };
    var getHostMeta = options.getHostMeta || function () { return {}; };
    var isDelegatedToLocalBridge = options.isDelegatedToLocalBridge || function () { return false; };
    var isStoppedOrPaused = options.isStoppedOrPaused || function () { return false; };
    var onExecuteAe = options.onExecuteAe;
    var onExecuteAvatar = options.onExecuteAvatar;
    var onApprovalNeeded = options.onApprovalNeeded;
    var onRemoteControlSync = options.onRemoteControlSync || function () {};
    var onStatusChange = options.onStatusChange || function () {};
    var onLog = options.onLog || function () {};

    var running = false;
    var paused = false;
    var hbTimer = null;
    var pollTimer = null;
    var polling = false;
    var failureCount = 0;
    var lastHeartbeatAt = null;
    var seenCommandIds = new Set();

    function httpRequest(reqPath, method, bodyObj) {
      if (!token) {
        return Promise.reject(new Error('Relay token not configured (fail-closed).'));
      }
      if (!isSafeRelayUrl(relayUrl)) {
        return Promise.reject(new Error('Refusing insecure non-HTTPS relay URL.'));
      }

      var targetUrl = relayUrl.replace(/\/+$/, '') + reqPath;
      var payload = bodyObj !== undefined && bodyObj !== null ? JSON.stringify(bodyObj) : null;

      if (typeof require === 'function') {
        try {
          var urlMod = require('url');
          var parsed = new urlMod.URL(targetUrl);
          var transport = parsed.protocol === 'https:' ? require('https') : require('http');
          return new Promise(function (resolve, reject) {
            var headers = {
              'Accept': 'application/json',
              'X-MuseMotion-Token': token,
              'X-MuseMotion-Device': deviceId,
              'X-MuseMotion-Client': 'cep-panel'
            };
            if (payload !== null) {
              headers['Content-Type'] = 'application/json; charset=utf-8';
              headers['Content-Length'] = Buffer.byteLength(payload);
            }
            var req = transport.request(parsed, { method: method, headers: headers, timeout: 10000, rejectUnauthorized: true }, function (res) {
              var chunks = [];
              res.on('data', function (c) { chunks.push(c); });
              res.on('end', function () {
                var raw = Buffer.concat(chunks).toString('utf8');
                if (res.statusCode >= 400) {
                  reject(new Error('HTTP ' + res.statusCode + ' on ' + reqPath));
                  return;
                }
                try { resolve(JSON.parse(raw || '{}')); } catch (_e) { resolve({}); }
              });
            });
            req.on('timeout', function () { req.destroy(new Error('Timeout on ' + reqPath)); });
            req.on('error', reject);
            if (payload !== null) req.write(payload);
            req.end();
          });
        } catch (_nodeErr) {}
      }

      var fetchHeaders = {
        'Accept': 'application/json',
        'X-MuseMotion-Token': token,
        'X-MuseMotion-Device': deviceId,
        'X-MuseMotion-Client': 'cep-panel'
      };
      if (payload !== null) fetchHeaders['Content-Type'] = 'application/json';
      return fetch(targetUrl, { method: method, headers: fetchHeaders, body: payload, credentials: 'omit', cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' on ' + reqPath);
        return r.json();
      });
    }

    async function sendHeartbeat() {
      if (!running || paused || isDelegatedToLocalBridge()) return;
      if (!token) {
        onStatusChange({ state: 'offline', error: 'missing_token' });
        return;
      }
      try {
        var meta = getHostMeta() || {};
        // Privacy minimization: send only version/mode/capability (never project names/content)
        var res = await httpRequest('/api/relay/heartbeat', 'POST', {
          workerType: 'ae',
          accessMode: getAccessLevel(),
          aeVersion: meta.aeVersion || null,
          platform: meta.platform || null,
          aeLive: true,
          source: 'cep_direct'
        });
        failureCount = 0;
        lastHeartbeatAt = res.lastHeartbeatAt || new Date().toISOString();
        if (res.control) onRemoteControlSync(res.control);
        onStatusChange({ state: 'connected', lastHeartbeatAt: lastHeartbeatAt, mode: 'cloud_direct' });
      } catch (err) {
        failureCount += 1;
        onStatusChange({ state: 'reconnecting', error: err.message, attempt: failureCount });
        onLog('Relay heartbeat failed (' + err.message + ')', 'warn');
      }
    }

    function scheduleNextPoll(delay) {
      if (!running) return;
      if (pollTimer) clearTimeout(pollTimer);
      var exp = failureCount > 0
        ? Math.min(delay * Math.pow(2, Math.min(failureCount, 4)), 30000)
        : delay;
      var jitter = Math.floor(Math.random() * 200);
      pollTimer = setTimeout(pollOnce, exp + jitter);
    }

    async function processCommand(cmd) {
      if (!cmd || !cmd.id || seenCommandIds.has(cmd.id)) return;
      seenCommandIds.add(cmd.id);
      if (seenCommandIds.size > 250) {
        var first = seenCommandIds.values().next().value;
        seenCommandIds.delete(first);
      }

      if (cmd.expiresAtMs && Number(cmd.expiresAtMs) <= Date.now()) {
        await postResult(cmd.id, 'cancelled', null, { code: 'COMMAND_EXPIRED', message: 'Stale command expired before execution.' });
        return;
      }

      if (isStoppedOrPaused()) {
        await postResult(cmd.id, 'cancelled', {
          id: cmd.id, status: 'cancelled', summary: 'اجرای دستور متوقف شده است.', changed: 0, skipped: 0, warnings: [], details: []
        }, { code: 'EMERGENCY_STOP_ACTIVE', message: 'Panel is paused or stopped.' });
        return;
      }

      if (cmd.script || cmd.evalScript || cmd.code) {
        await postResult(cmd.id, 'failed', null, { code: 'ARBITRARY_SCRIPT_FORBIDDEN', message: 'Arbitrary code execution is forbidden.' });
        return;
      }

      var toolDef = Object.prototype.hasOwnProperty.call(ALLOWLISTED_TOOLS, cmd.tool) ? ALLOWLISTED_TOOLS[cmd.tool] : null;
      if (!toolDef) {
        await postResult(cmd.id, 'failed', null, {
          code: 'UNSUPPORTED_TOOL',
          message: 'ابزار "' + cmd.tool + '" در فهرست مجاز MuseMotion نیست.'
        });
        return;
      }

      var args = (cmd.arguments && typeof cmd.arguments === 'object') ? cmd.arguments : {};
      var isDryRun = args.dryRun === true;
      var curAccess = getAccessLevel();
      if (!isDryRun && (ACCESS_RANK[curAccess] || 0) < (ACCESS_RANK[toolDef.access] || 99)) {
        await postResult(cmd.id, 'failed', null, {
          code: 'ACCESS_LEVEL_DENIED',
          message: 'ابزار "' + cmd.tool + '" نیازمند سطح دسترسی "' + toolDef.access + '" است.'
        });
        return;
      }

      if (toolDef.avatarOnly && onExecuteAvatar) {
        var avRes = await onExecuteAvatar(cmd);
        await postResult(cmd.id, avRes.status || 'completed', avRes, avRes.error || null);
        return;
      }

      var isBroad = args.scope === 'all_compositions' && toolDef.mutating;
      var needsApproval = !isDryRun && (Boolean(cmd.requiresApproval) || toolDef.sensitive || (isBroad && getRequireBroadApproval()));

      if (needsApproval && onApprovalNeeded) {
        var approved = await onApprovalNeeded(cmd);
        if (!approved) {
          await postResult(cmd.id, 'cancelled', {
            id: cmd.id, status: 'cancelled', summary: 'تغییر توسط کاربر در پنل MuseMotion لغو شد.', changed: 0, skipped: 0, warnings: [], details: []
          }, { code: 'USER_REJECTED', message: 'Rejected by user.' });
          return;
        }
      }

      try {
        var aeResult = await onExecuteAe(cmd);
        await postResult(cmd.id, aeResult.status || 'completed', aeResult, aeResult.error || null);
      } catch (err) {
        await postResult(cmd.id, 'failed', null, { code: 'EXECUTION_ERROR', message: err.message });
      }
    }

    async function postResult(id, status, result, error) {
      try {
        await httpRequest('/api/relay/result', 'POST', { id: id, status: status, result: result, error: error });
      } catch (err) {
        onLog('Failed sending result for ' + id + ': ' + err.message, 'error');
      }
    }

    async function pollOnce() {
      if (!running) return;
      if (paused || isDelegatedToLocalBridge() || !token) {
        scheduleNextPoll(POLL_INTERVAL_MS);
        return;
      }
      if (polling) {
        scheduleNextPoll(POLL_INTERVAL_MS);
        return;
      }
      polling = true;
      try {
        var meta = getHostMeta() || {};
        var resp = await httpRequest('/api/relay/poll', 'POST', {
          executor: 'ae',
          accessMode: getAccessLevel(),
          aeVersion: meta.aeVersion || null,
          platform: meta.platform || null,
          source: 'cep_direct',
          aeLive: true
        });
        failureCount = 0;
        lastHeartbeatAt = resp.lastHeartbeatAt || new Date().toISOString();
        if (resp.control) onRemoteControlSync(resp.control);
        onStatusChange({ state: 'connected', lastHeartbeatAt: lastHeartbeatAt, mode: 'cloud_direct' });
        if (resp && Array.isArray(resp.commands)) {
          for (var i = 0; i < resp.commands.length; i++) {
            await processCommand(resp.commands[i]);
          }
        }
      } catch (err) {
        failureCount += 1;
        onStatusChange({ state: 'reconnecting', error: err.message, attempt: failureCount });
      } finally {
        polling = false;
        scheduleNextPoll(POLL_INTERVAL_MS);
      }
    }

    function start() {
      if (running) return;
      running = true;
      paused = false;
      failureCount = 0;
      if (!token) {
        onStatusChange({ state: 'offline', error: 'missing_token' });
        return;
      }
      onStatusChange({ state: 'connecting' });
      sendHeartbeat();
      if (hbTimer) clearInterval(hbTimer);
      hbTimer = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
      scheduleNextPoll(350);
    }

    async function stop(reason) {
      running = false;
      if (hbTimer) { clearInterval(hbTimer); hbTimer = null; }
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      onStatusChange({ state: 'offline' });
      if (!isDelegatedToLocalBridge() && token) {
        try {
          await httpRequest('/api/relay/offline', 'POST', { workerType: 'ae', reason: reason || 'panel_closed' });
        } catch (_err) {}
      }
    }

    function setPaused(val) { paused = Boolean(val); }
    function configure(opts) {
      if (opts.relayUrl) relayUrl = opts.relayUrl;
      if (opts.token !== undefined) token = opts.token;
      if (opts.deviceId) deviceId = opts.deviceId;
    }
    function reconnect() {
      failureCount = 0;
      if (hbTimer) clearInterval(hbTimer);
      if (pollTimer) clearTimeout(pollTimer);
      running = false;
      start();
    }

    return {
      start: start,
      stop: stop,
      reconnect: reconnect,
      sendHeartbeat: sendHeartbeat,
      setPaused: setPaused,
      configure: configure,
      getLastHeartbeatAt: function () { return lastHeartbeatAt; },
      isRunning: function () { return running; }
    };
  }

  global.MuseMotionRelayConnector = {
    create: createRelayConnector,
    DEFAULT_RELAY_URL: DEFAULT_RELAY_URL,
    ALLOWLISTED_TOOLS: ALLOWLISTED_TOOLS
  };
})(window);
