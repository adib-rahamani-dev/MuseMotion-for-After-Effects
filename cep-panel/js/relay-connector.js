/**
 * MuseMotion Direct Cloud Relay Connector (runs inside CEP Panel)
 *
 * Ensures After Effects sends Heartbeat immediately on open (even if the user
 * did not launch the standalone Local Bridge terminal), handles exponential
 * backoff on transient failures, and coordinates with Local Bridge when active.
 */
(function (global) {
  'use strict';

  var DEFAULT_RELAY_URL = 'https://musemotion-relay.vercel.app';
  var HEARTBEAT_INTERVAL_MS = 12000;
  var POLL_INTERVAL_MS = 2200;

  var ALLOWLISTED_TOOLS = {
    // Read
    get_project_info: { access: 'read_only', mutating: false, sensitive: false },
    list_compositions: { access: 'read_only', mutating: false, sensitive: false },
    get_composition_info: { access: 'read_only', mutating: false, sensitive: false },
    list_layers: { access: 'read_only', mutating: false, sensitive: false },
    get_layer_info: { access: 'read_only', mutating: false, sensitive: false },
    list_text_layers: { access: 'read_only', mutating: false, sensitive: false },
    list_fonts_used: { access: 'read_only', mutating: false, sensitive: false },
    get_selected_layers: { access: 'read_only', mutating: false, sensitive: false },
    get_current_time: { access: 'read_only', mutating: false, sensitive: false },
    capture_current_frame: { access: 'read_only', mutating: false, sensitive: false },
    // Text & Fonts
    set_font: { access: 'safe_edit', mutating: true, sensitive: false },
    set_font_size: { access: 'safe_edit', mutating: true, sensitive: false },
    set_text_color: { access: 'safe_edit', mutating: true, sensitive: false },
    replace_text: { access: 'safe_edit', mutating: true, sensitive: true },
    set_text_alignment: { access: 'safe_edit', mutating: true, sensitive: false },
    set_tracking: { access: 'safe_edit', mutating: true, sensitive: false },
    set_leading: { access: 'safe_edit', mutating: true, sensitive: false },
    // Layers
    create_text_layer: { access: 'safe_edit', mutating: true, sensitive: false },
    create_solid_layer: { access: 'safe_edit', mutating: true, sensitive: false },
    create_shape_layer: { access: 'safe_edit', mutating: true, sensitive: false },
    duplicate_layer: { access: 'safe_edit', mutating: true, sensitive: false },
    rename_layer: { access: 'safe_edit', mutating: true, sensitive: false },
    set_layer_position: { access: 'safe_edit', mutating: true, sensitive: false },
    set_layer_scale: { access: 'safe_edit', mutating: true, sensitive: false },
    set_layer_rotation: { access: 'safe_edit', mutating: true, sensitive: false },
    set_layer_opacity: { access: 'safe_edit', mutating: true, sensitive: false },
    set_layer_visibility: { access: 'safe_edit', mutating: true, sensitive: false },
    precompose_layers: { access: 'safe_edit', mutating: true, sensitive: true },
    // Effects & Animation
    list_installed_effects: { access: 'read_only', mutating: false, sensitive: false },
    inspect_effect_parameters: { access: 'read_only', mutating: false, sensitive: false },
    apply_effect_chain: { access: 'safe_edit', mutating: true, sensitive: false },
    add_effect: { access: 'safe_edit', mutating: true, sensitive: false },
    set_effect_property: { access: 'safe_edit', mutating: true, sensitive: false },
    add_expression: { access: 'safe_edit', mutating: true, sensitive: false },
    remove_expression: { access: 'safe_edit', mutating: true, sensitive: true },
    add_keyframe: { access: 'safe_edit', mutating: true, sensitive: false },
    set_keyframe_value: { access: 'safe_edit', mutating: true, sensitive: false },
    apply_easy_ease: { access: 'safe_edit', mutating: true, sensitive: false },
    // Project & Render
    save_project: { access: 'full_control', mutating: true, sensitive: true },
    add_to_render_queue: { access: 'full_control', mutating: true, sensitive: false },
    set_render_output: { access: 'full_control', mutating: true, sensitive: true },
    start_render: { access: 'full_control', mutating: true, sensitive: true },
    // Avatar UI
    set_avatar_state: { access: 'read_only', mutating: false, sensitive: false, avatarOnly: true },
    get_avatar_state: { access: 'read_only', mutating: false, sensitive: false, avatarOnly: true },
    set_avatar_message: { access: 'read_only', mutating: false, sensitive: false, avatarOnly: true },
    play_avatar_reaction: { access: 'read_only', mutating: false, sensitive: false, avatarOnly: true },
    set_avatar_pack: { access: 'read_only', mutating: false, sensitive: false, avatarOnly: true }
  };

  var ACCESS_RANK = { read_only: 1, safe_edit: 2, full_control: 3 };

  function createRelayConnector(options) {
    options = options || {};
    var relayUrl = options.relayUrl || DEFAULT_RELAY_URL;
    var token = options.token || '';
    var getAccessLevel = options.getAccessLevel || function () { return 'safe_edit'; };
    var getRequireBroadApproval = options.getRequireBroadApproval || function () { return true; };
    var getHostMeta = options.getHostMeta || function () { return {}; };
    var getProjectSummary = options.getProjectSummary || async function () { return null; };
    var isDelegatedToLocalBridge = options.isDelegatedToLocalBridge || function () { return false; };
    var isStoppedOrPaused = options.isStoppedOrPaused || function () { return false; };
    var onExecuteAe = options.onExecuteAe;
    var onExecuteAvatar = options.onExecuteAvatar;
    var onApprovalNeeded = options.onApprovalNeeded;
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
      var targetUrl = relayUrl.replace(/\/+$/, '') + reqPath;
      var payload = bodyObj !== undefined && bodyObj !== null ? JSON.stringify(bodyObj) : null;

      // Prefer Node https inside CEP (--enable-nodejs) to bypass file:// CORS quirks
      if (typeof require === 'function') {
        try {
          var urlMod = require('url');
          var parsed = new urlMod.URL(targetUrl);
          var transport = parsed.protocol === 'https:' ? require('https') : require('http');
          return new Promise(function (resolve, reject) {
            var headers = { 'Accept': 'application/json' };
            if (token) headers['X-MuseMotion-Token'] = token;
            if (payload !== null) {
              headers['Content-Type'] = 'application/json; charset=utf-8';
              headers['Content-Length'] = Buffer.byteLength(payload);
            }
            var req = transport.request(parsed, { method: method, headers: headers, timeout: 10000 }, function (res) {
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

      // Browser/fetch fallback
      var fetchHeaders = { 'Accept': 'application/json' };
      if (token) fetchHeaders['X-MuseMotion-Token'] = token;
      if (payload !== null) fetchHeaders['Content-Type'] = 'application/json';
      return fetch(targetUrl, { method: method, headers: fetchHeaders, body: payload }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' on ' + reqPath);
        return r.json();
      });
    }

    async function sendHeartbeat() {
      if (!running || paused || isDelegatedToLocalBridge()) return;
      try {
        var meta = getHostMeta() || {};
        var proj = await getProjectSummary();
        var res = await httpRequest('/api/relay/heartbeat', 'POST', {
          accessLevel: getAccessLevel(),
          aeVersion: meta.aeVersion || null,
          projectSummary: proj,
          source: 'cep_direct'
        });
        failureCount = 0;
        lastHeartbeatAt = res.lastHeartbeatAt || new Date().toISOString();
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
      var backoff = failureCount > 0
        ? Math.min(delay * Math.pow(2, Math.min(failureCount, 4)), 30000)
        : delay;
      pollTimer = setTimeout(pollOnce, backoff);
    }

    async function processCommand(cmd) {
      if (!cmd || !cmd.id || seenCommandIds.has(cmd.id)) return;
      seenCommandIds.add(cmd.id);
      if (seenCommandIds.size > 250) {
        var first = seenCommandIds.values().next().value;
        seenCommandIds.delete(first);
      }

      if (isStoppedOrPaused()) {
        await postResult(cmd.id, 'cancelled', {
          id: cmd.id,
          status: 'cancelled',
          summary: 'اجرای دستور متوقف شده است.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: []
        }, { code: 'EMERGENCY_STOP_ACTIVE', message: 'Panel is paused or stopped.' });
        return;
      }

      var toolDef = ALLOWLISTED_TOOLS[cmd.tool];
      if (!toolDef) {
        await postResult(cmd.id, 'failed', null, {
          code: 'UNSUPPORTED_TOOL',
          message: 'ابزار "' + cmd.tool + '" در فهرست مجاز MuseMotion نیست.'
        });
        return;
      }

      var curAccess = getAccessLevel();
      if ((ACCESS_RANK[curAccess] || 0) < (ACCESS_RANK[toolDef.access] || 99)) {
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

      var args = cmd.arguments || {};
      var isDryRun = args.dryRun === true;
      var isBroad = args.scope === 'all_compositions' && toolDef.mutating;
      var needsApproval = !isDryRun && (Boolean(cmd.requiresApproval) || toolDef.sensitive || (isBroad && getRequireBroadApproval()));

      if (needsApproval && onApprovalNeeded) {
        var approved = await onApprovalNeeded(cmd);
        if (!approved) {
          await postResult(cmd.id, 'cancelled', {
            id: cmd.id,
            status: 'cancelled',
            summary: 'تغییر توسط کاربر در پنل MuseMotion لغو شد.',
            changed: 0,
            skipped: 0,
            warnings: [],
            details: []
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
      if (paused || isDelegatedToLocalBridge()) {
        scheduleNextPoll(POLL_INTERVAL_MS);
        return;
      }
      if (polling) {
        scheduleNextPoll(POLL_INTERVAL_MS);
        return;
      }
      polling = true;
      try {
        var qs = '?accessLevel=' + encodeURIComponent(getAccessLevel()) + '&source=cep_direct';
        var resp = await httpRequest('/api/relay/poll' + qs, 'GET');
        failureCount = 0;
        lastHeartbeatAt = resp.lastHeartbeatAt || new Date().toISOString();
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
      if (!isDelegatedToLocalBridge()) {
        try {
          await httpRequest('/api/relay/offline', 'POST', { reason: reason || 'panel_closed' });
        } catch (_err) {}
      }
    }

    function setPaused(val) {
      paused = Boolean(val);
    }

    function configure(opts) {
      if (opts.relayUrl) relayUrl = opts.relayUrl;
      if (opts.token !== undefined) token = opts.token;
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
