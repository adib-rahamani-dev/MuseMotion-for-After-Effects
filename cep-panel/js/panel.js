/**
 * MuseMotion for After Effects — Muse Panel Orchestrator
 * Coordinates Direct Cloud Relay Heartbeat/Polling, optional Local Bridge WS,
 * ExtendScript Host Adapter, Approval Gate, Conversation UI, and Living Avatar.
 */
(function () {
  'use strict';

  var SETTINGS_KEY = 'musemotion.panel.preferences.v2';
  var hostAdapter = window.MuseMotionHostAdapter.create();
  var hostMeta = hostAdapter.getHostMeta();

  var prefs = loadPrefs();
  var state = {
    localWs: null,
    localWsConnected: false,
    relayHandledByBridge: false,
    relayState: 'connecting',
    accessLevel: prefs.accessLevel || 'safe_edit',
    paused: false,
    emergencyStopped: false,
    busy: false,
    pendingApprovals: [], // { cmd, preview, resolveFn }
    reconnectTimer: null,
    reconnectAttempt: 0,
    heartbeatTimer: null
  };

  var el = {
    shell: document.getElementById('museShell'),
    connPill: document.getElementById('connPill'),
    connText: document.getElementById('connText'),
    btnOpenSettings: document.getElementById('btnOpenSettings'),
    btnCloseSettings: document.getElementById('btnCloseSettings'),
    settingsBackdrop: document.getElementById('settingsBackdrop'),
    emergencyBanner: document.getElementById('emergencyBanner'),
    btnClearEmergency: document.getElementById('btnClearEmergency'),
    btnRefreshProject: document.getElementById('btnRefreshProject'),
    projectStatusCard: document.getElementById('projectStatusCard'),
    approvalsContainer: document.getElementById('approvalsContainer'),
    conversationList: document.getElementById('conversationList'),
    scrollArea: document.getElementById('museScrollArea'),
    composerInput: document.getElementById('composerInput'),
    composerSendBtn: document.getElementById('composerSendBtn'),
    suggestionsRow: document.getElementById('suggestionsRow'),
    accessLevelSelect: document.getElementById('accessLevelSelect'),
    chkRequireBroadApproval: document.getElementById('chkRequireBroadApproval'),
    chkDefaultDryRun: document.getElementById('chkDefaultDryRun'),
    selThemeMode: document.getElementById('selThemeMode'),
    settingsConnStatus: document.getElementById('settingsConnStatus'),
    settingsLastHeartbeat: document.getElementById('settingsLastHeartbeat'),
    btnReconnectAll: document.getElementById('btnReconnectAll'),
    btnEmergencyStop: document.getElementById('btnEmergencyStop')
  };

  function readLocalHomeConfig() {
    try {
      if (typeof require !== 'function') return null;
      var fs = require('fs');
      var path = require('path');
      var os = require('os');
      var cfgPath = path.join(os.homedir(), '.musemotion', 'config.json');
      if (!fs.existsSync(cfgPath)) return null;
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    } catch (_err) {
      return null;
    }
  }

  function loadPrefs() {
    var defaults = {
      theme: 'light',
      accessLevel: 'safe_edit',
      requireBroadApproval: true,
      defaultDryRun: true
    };
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) return Object.assign({}, defaults, JSON.parse(raw));
    } catch (_e) {}
    return defaults;
  }

  function savePrefs() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(prefs));
    } catch (_e) {}
  }

  function applyTheme(mode) {
    var resolved = mode || 'light';
    if (resolved === 'system' && typeof window.matchMedia === 'function') {
      resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', resolved === 'dark' ? 'dark' : 'light');
  }

  function safeLog(msg, level) {
    // Strip any accidental token-like strings before console output
    var clean = String(msg || '').replace(/mm_tok_[a-fA-F0-9]+/g, 'mm_tok_[REDACTED]');
    if (level === 'error') console.error('[MuseMotion]', clean);
    else if (level === 'warn') console.warn('[MuseMotion]', clean);
    else console.info('[MuseMotion]', clean);
  }

  // UI Modules
  var projectStatus = window.MuseUIProjectStatus.create(el.projectStatusCard);
  var conversation = window.MuseUIConversation.create(el.conversationList, el.scrollArea);
  var approvalCard = window.MuseUIApprovalCard.create(el.approvalsContainer);
  var composer = window.MuseUIComposer.create({
    inputEl: el.composerInput,
    sendBtn: el.composerSendBtn,
    suggestionsEl: el.suggestionsRow,
    getDefaultDryRun: function () { return Boolean(prefs.defaultDryRun); },
    onSubmit: handleComposerSubmit,
    onStop: activateEmergencyStop
  });

  // Fault-Isolated Avatar Subsystem
  var avatar = (function initAvatar() {
    try {
      var settingsStore = window.MuseMotionAvatarSettings.create();
      var assetLoader = window.MuseMotionAvatarAssets.create({ baseAssetPath: 'assets/avatar' });
      var stateMachine = window.MuseMotionAvatarStateMachine.create();
      var speechBubble = window.MuseMotionAvatarSpeechBubble.create({
        element: document.getElementById('avatarSpeechBubble'),
        textElement: document.getElementById('avatarSpeechText')
      });
      var eventBridge = window.MuseMotionAvatarEventBridge.create(stateMachine);
      var view = window.MuseMotionAvatarView.create({
        shellEl: el.shell,
        stateMachine: stateMachine,
        assetLoader: assetLoader,
        settingsStore: settingsStore,
        speechBubble: speechBubble,
        eventBridge: eventBridge,
        onLog: safeLog
      });
      view.init();
      return {
        settingsStore: settingsStore,
        assetLoader: assetLoader,
        stateMachine: stateMachine,
        eventBridge: eventBridge,
        view: view
      };
    } catch (_err) {
      return null;
    }
  })();

  function safeAvatar(fnName) {
    if (!avatar || !avatar.eventBridge || typeof avatar.eventBridge[fnName] !== 'function') return;
    try {
      avatar.eventBridge[fnName].apply(avatar.eventBridge, Array.prototype.slice.call(arguments, 1));
    } catch (_err) {}
  }

  function updateConnectionUi() {
    var online = state.relayState === 'connected' || state.localWsConnected;
    var connecting = !online && state.relayState === 'connecting';
    var reconnecting = !online && state.relayState === 'reconnecting';

    el.connPill.className = 'muse-conn-pill';
    if (online) {
      el.connPill.classList.add('is-online');
      el.connText.textContent = 'متصل';
      el.settingsConnStatus.textContent = state.localWsConnected ? 'متصل (Local Bridge + Relay)' : 'متصل به Relay ابری';
    } else if (connecting || reconnecting) {
      el.connPill.classList.add('is-connecting');
      el.connText.textContent = reconnecting ? 'تلاش برای اتصال…' : 'در حال اتصال…';
      el.settingsConnStatus.textContent = el.connText.textContent;
    } else {
      el.connText.textContent = 'آفلاین';
      el.settingsConnStatus.textContent = 'آفلاین';
    }

    var hb = relayConnector.getLastHeartbeatAt();
    if (hb) {
      el.settingsLastHeartbeat.textContent = new Date(hb).toLocaleTimeString('en-US', { hour12: false });
    }
    el.emergencyBanner.classList.toggle('hidden', !state.emergencyStopped);
  }

  async function refreshProjectSummary() {
    var summary = await hostAdapter.getProjectSummary();
    projectStatus.render(summary);
    return summary;
  }

  function formatHumanSuccess(cmd, result) {
    if (result.status === 'failed') {
      var err = result.error || {};
      return 'مشکلی پیش آمد: ' + (err.message || result.summary || 'خطای نامشخص در اجرا') + ' — پروژه تغییری نکرد یا بخش سالم باقی ماند.';
    }
    if (result.status === 'cancelled') {
      return result.summary || 'عملیات متوقف یا لغو شد.';
    }
    if (result.dryRun) {
      return 'پیش‌نمایش آماده شد (' + (result.plannedChanges || 0) + ' مورد آماده تغییر). هنوز هیچ تغییری در پروژه اعمال نشده است.';
    }
    if (cmd.tool === 'list_fonts_used' && result.data && Array.isArray(result.data.fonts)) {
      if (result.data.fonts.length === 0) return 'هیچ لایه متنی با فونت در این محدوده پیدا نشد.';
      var names = result.data.fonts.map(function (f) { return f.font + ' (' + f.count + ')'; }).join('، ');
      return 'فونت‌های استفاده‌شده در پروژه: ' + names;
    }
    if (cmd.tool === 'get_project_info' && result.data) {
      return 'پروژه "' + result.data.name + '" شامل ' + result.data.compositionsCount + ' کامپوزیشن است.';
    }
    if (cmd.tool === 'list_installed_effects' && result.data) {
      return result.data.returned + ' افکت و پلاگین مطابق پیدا شد (مجموع نصب‌شده: ' + result.data.totalInstalled + ').';
    }
    if (cmd.tool === 'capture_current_frame' && result.status === 'completed') {
      return 'تصویر فریم فعلی کامپوزیشن گرفته شد.';
    }
    var msg = result.summary || 'عملیات با موفقیت انجام شد.';
    if (result.changed > 0) {
      msg += ' (با یک Undo یا Ctrl+Z در After Effects قابل بازگشت است.)';
    }
    return msg;
  }

  async function executeAeCommandWithUi(cmd, activityLabel) {
    state.busy = true;
    composer.setBusy(true);
    safeAvatar('onCommandReceived', cmd);

    var activity = conversation.createMuseActivityCard(
      activityLabel || 'در حال بررسی و اجرا…',
      ['بررسی پروژه و محدوده هدف', 'اجرا در After Effects', 'آماده‌سازی گزارش']
    );

    safeAvatar('onCommandStarted', cmd);
    activity.setStep(1);

    var result = await hostAdapter.executeCommand(cmd);
    activity.setStep(2);

    var detailsObj = {
      tool: cmd.tool,
      status: result.status,
      changed: result.changed || 0,
      skipped: result.skipped || 0,
      warnings: result.warnings || [],
      data: result.data || undefined
    };

    activity.complete(formatHumanSuccess(cmd, result), detailsObj, result.status === 'failed');
    safeAvatar('onCommandFinished', cmd, result);
    state.busy = false;
    composer.setBusy(false);
    refreshProjectSummary();
    return result;
  }

  function renderApprovalQueue() {
    approvalCard.renderPending(state.pendingApprovals, {
      onApprove: function (cmdId) {
        var idx = state.pendingApprovals.findIndex(function (x) { return x.cmd.id === cmdId; });
        if (idx === -1) return;
        var item = state.pendingApprovals.splice(idx, 1)[0];
        renderApprovalQueue();
        if (state.pendingApprovals.length === 0) safeAvatar('onApprovalCleared');
        if (item.source === 'local_ws') {
          sendWs({ type: 'approval_decision', id: cmdId, approved: true });
        } else if (item.resolveFn) {
          item.resolveFn(true);
        }
      },
      onReject: function (cmdId) {
        var idx = state.pendingApprovals.findIndex(function (x) { return x.cmd.id === cmdId; });
        if (idx === -1) return;
        var item = state.pendingApprovals.splice(idx, 1)[0];
        renderApprovalQueue();
        if (state.pendingApprovals.length === 0) safeAvatar('onApprovalCleared');
        if (item.source === 'local_ws') {
          sendWs({ type: 'approval_decision', id: cmdId, approved: false, reason: 'تغییر توسط کاربر لغو شد.' });
        } else if (item.resolveFn) {
          item.resolveFn(false);
        }
        conversation.addMuseNote('تغییر پیشنهادی لغو شد و پروژه دست‌نخورده باقی ماند.');
      }
    });
  }

  function requestManualApproval(cmd, previewResult) {
    return new Promise(function (resolve) {
      state.pendingApprovals.push({ cmd: cmd, preview: previewResult || null, source: 'direct', resolveFn: resolve });
      renderApprovalQueue();
      safeAvatar('onApprovalRequired', cmd, state.pendingApprovals.length);
    });
  }

  async function handleComposerSubmit(rawText, parsedCmd) {
    conversation.addUserMessage(rawText);

    if (!parsedCmd || parsedCmd.unknownIntent) {
      conversation.addMuseNote(
        'این درخواست را با دکمه‌های سریع یا عبارت‌های ساده‌تر بنویسید (مثلاً: «فونت‌های پروژه»، «تغییر فونت به Vazirmatn-Bold در همه کامپ‌ها»، «تصویر فریم فعلی»، «پلاگین‌های نصب‌شده»).'
      );
      return;
    }

    var cmdId = 'local_' + Date.now();
    var cmd = {
      id: cmdId,
      tool: parsedCmd.tool,
      arguments: parsedCmd.arguments || {}
    };

    // If Dry Run first, show preview and offer one-click Apply in ApprovalCard!
    if (cmd.arguments.dryRun === true) {
      var preview = await executeAeCommandWithUi(cmd, 'در حال آماده‌سازی پیش‌نمایش تغییرات…');
      if (preview.status === 'completed' && (preview.plannedChanges > 0)) {
        var applyCmd = {
          id: 'apply_' + Date.now(),
          tool: cmd.tool,
          arguments: Object.assign({}, cmd.arguments, { dryRun: false })
        };
        var ok = await requestManualApproval(applyCmd, preview);
        if (ok) {
          await executeAeCommandWithUi(applyCmd, 'در حال اعمال تغییرات تأییدشده…');
        }
      }
      return;
    }

    await executeAeCommandWithUi(cmd, 'در حال انجام درخواست شما…');
  }

  async function handleAvatarToolCommand(cmd) {
    var args = cmd.arguments || {};
    try {
      if (!avatar) throw new Error('Avatar subsystem unavailable.');
      if (cmd.tool === 'get_avatar_state') {
        return {
          id: cmd.id, status: 'completed', summary: 'وضعیت آواتار خوانده شد.', changed: 0, skipped: 0, warnings: [], details: [],
          data: { avatar: avatar.stateMachine.getState(), settings: avatar.settingsStore.getAll() }
        };
      }
      if (cmd.tool === 'set_avatar_state') {
        var r = avatar.eventBridge.handleExternalAvatarEvent({
          state: args.state, message: args.message, progress: args.progress, durationMs: args.durationMs, priority: args.priority, force: true
        });
        return { id: cmd.id, status: r.ok ? 'completed' : 'failed', summary: 'حالت آواتار به‌روز شد.', changed: r.ok ? 1 : 0, skipped: 0, warnings: [], details: [], data: r.state };
      }
      if (cmd.tool === 'set_avatar_message') {
        var mr = avatar.eventBridge.handleExternalAvatarEvent({ state: 'talking', message: args.message, durationMs: args.durationMs || 3500, force: true });
        return { id: cmd.id, status: 'completed', summary: 'پیام آواتار نمایش داده شد.', changed: 1, skipped: 0, warnings: [], details: [], data: mr.state };
      }
      if (cmd.tool === 'play_avatar_reaction') {
        var rr = avatar.eventBridge.handleExternalAvatarEvent({ state: args.reaction, message: args.message, durationMs: args.durationMs || 2600, force: true });
        return { id: cmd.id, status: 'completed', summary: 'واکنش آواتار اجرا شد.', changed: 1, skipped: 0, warnings: [], details: [], data: rr.state };
      }
      if (cmd.tool === 'set_avatar_pack') {
        avatar.settingsStore.update({ packId: args.packId });
        var lRes = await avatar.assetLoader.loadPack(args.packId);
        avatar.view.renderState(avatar.stateMachine.getState());
        return { id: cmd.id, status: lRes.ok ? 'completed' : 'failed', summary: lRes.ok ? 'پک آواتار تغییر کرد.' : lRes.error, changed: lRes.ok ? 1 : 0, skipped: 0, warnings: [], details: [] };
      }
      return { id: cmd.id, status: 'failed', summary: 'ابزار آواتار ناشناخته است.', changed: 0, skipped: 0, warnings: [], details: [], error: { code: 'UNSUPPORTED_AVATAR_TOOL', message: 'Unknown tool' } };
    } catch (err) {
      return { id: cmd.id, status: 'failed', summary: err.message, changed: 0, skipped: 0, warnings: [], details: [], error: { code: 'AVATAR_ERROR', message: err.message } };
    }
  }

  // Initialize Direct Cloud Relay Connector (always runs when Local Bridge isn't delegating)
  var localCfg = readLocalHomeConfig() || {};
  var relayConnector = window.MuseMotionRelayConnector.create({
    relayUrl: localCfg.relayUrl || window.MuseMotionRelayConnector.DEFAULT_RELAY_URL,
    token: localCfg.token || '',
    getAccessLevel: function () { return state.accessLevel; },
    getRequireBroadApproval: function () { return Boolean(prefs.requireBroadApproval); },
    getHostMeta: function () { return hostMeta; },
    getProjectSummary: refreshProjectSummary,
    isDelegatedToLocalBridge: function () { return state.localWsConnected && state.relayHandledByBridge; },
    isStoppedOrPaused: function () { return state.emergencyStopped || state.paused; },
    onExecuteAe: function (cmd) { return executeAeCommandWithUi(cmd); },
    onExecuteAvatar: handleAvatarToolCommand,
    onApprovalNeeded: function (cmd) { return requestManualApproval(cmd, null); },
    onStatusChange: function (info) {
      var prev = state.relayState;
      state.relayState = info.state;
      updateConnectionUi();
      if (info.state === 'connected' && prev !== 'connected') {
        safeAvatar('onConnected');
      } else if (info.state === 'reconnecting' && prev !== 'reconnecting') {
        safeAvatar('onConnecting', true);
      } else if (info.state === 'offline') {
        safeAvatar('onDisconnected', 'offline');
      }
    },
    onLog: safeLog
  });

  // Optional Local Bridge WebSocket (for local MCP tools alongside Cloud Relay)
  function sendWs(obj) {
    if (state.localWs && state.localWs.readyState === WebSocket.OPEN) {
      state.localWs.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  function connectLocalWsIfAvailable() {
    if (!localCfg.token) return;
    var host = localCfg.host || '127.0.0.1';
    var port = localCfg.port || 47890;
    var proto = (localCfg.tls && localCfg.tls.enabled) ? 'wss' : 'ws';
    var wsUrl = proto + '://' + host + ':' + port + '/ws/panel';

    try {
      var ws = new WebSocket(wsUrl);
      state.localWs = ws;

      ws.onopen = async function () {
        var proj = await refreshProjectSummary();
        ws.send(JSON.stringify({
          type: 'auth',
          token: localCfg.token,
          aeVersion: hostMeta.aeVersion,
          platform: hostMeta.platform,
          projectSummary: proj
        }));
      };

      ws.onmessage = async function (ev) {
        var msg;
        try { msg = JSON.parse(ev.data); } catch (_e) { return; }

        if (msg.type === 'welcome') {
          state.localWsConnected = true;
          state.relayHandledByBridge = Boolean(msg.relayHandledByBridge);
          state.reconnectAttempt = 0;
          if (msg.accessLevel) state.accessLevel = msg.accessLevel;
          state.paused = Boolean(msg.paused);
          state.emergencyStopped = Boolean(msg.emergencyStopped);
          updateConnectionUi();
          if (state.heartbeatTimer) clearInterval(state.heartbeatTimer);
          state.heartbeatTimer = setInterval(async function () {
            if (!state.localWsConnected) return;
            var proj = await refreshProjectSummary();
            sendWs({ type: 'heartbeat', aeVersion: hostMeta.aeVersion, platform: hostMeta.platform, projectSummary: proj });
          }, 10000);
          return;
        }

        if (msg.type === 'state_update' || msg.type === 'control_state') {
          if (msg.accessLevel) state.accessLevel = msg.accessLevel;
          if (typeof msg.paused === 'boolean') state.paused = msg.paused;
          if (typeof msg.emergencyStopped === 'boolean') {
            state.emergencyStopped = msg.emergencyStopped;
            safeAvatar('onEmergencyStop', state.emergencyStopped);
          }
          if (Array.isArray(msg.pendingApprovals)) {
            state.pendingApprovals = msg.pendingApprovals.map(function (c) {
              return { cmd: c, preview: null, source: 'local_ws' };
            });
            renderApprovalQueue();
          }
          updateConnectionUi();
          return;
        }

        if (msg.type === 'avatar_command' && msg.command) {
          sendWs({ type: 'command_ack', id: msg.command.id });
          var avRes = await handleAvatarToolCommand(msg.command);
          sendWs({ type: 'command_result', id: msg.command.id, result: avRes });
          return;
        }

        if (msg.type === 'execute_command' && msg.command) {
          sendWs({ type: 'command_ack', id: msg.command.id });
          var res = await executeAeCommandWithUi(msg.command);
          var frameB64 = null;
          if (msg.command.tool === 'capture_current_frame' && res.status === 'completed' && res.data && res.data.tempFilePath) {
            try {
              frameB64 = hostAdapter.readBinaryFileAsBase64(res.data.tempFilePath);
              hostAdapter.deleteTempFile(res.data.tempFilePath);
            } catch (_fe) {}
          }
          sendWs({ type: 'command_result', id: msg.command.id, result: res, frameBase64: frameB64 });
        }
      };

      ws.onclose = function () {
        if (state.heartbeatTimer) { clearInterval(state.heartbeatTimer); state.heartbeatTimer = null; }
        state.localWsConnected = false;
        state.relayHandledByBridge = false;
        state.localWs = null;
        updateConnectionUi();
        // Gentle background check for Local Bridge without disturbing Relay direct mode
        if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
        var delay = Math.min(3000 * Math.pow(2, Math.min(state.reconnectAttempt, 4)), 30000);
        state.reconnectAttempt += 1;
        state.reconnectTimer = setTimeout(connectLocalWsIfAvailable, delay);
      };
    } catch (_err) {}
  }

  function activateEmergencyStop() {
    state.emergencyStopped = true;
    state.paused = true;
    safeAvatar('onEmergencyStop', true);
    sendWs({ type: 'control', action: 'emergency_stop' });
    updateConnectionUi();
    conversation.addMuseNote('توقف اضطراری فعال شد؛ عملیات متوقف شد و پروژه در امان است.');
  }

  function clearEmergencyStop() {
    state.emergencyStopped = false;
    state.paused = false;
    safeAvatar('onEmergencyStop', false);
    sendWs({ type: 'control', action: 'clear_emergency_stop' });
    updateConnectionUi();
  }

  // Settings Sheet Bindings
  el.btnOpenSettings.addEventListener('click', function () {
    el.settingsBackdrop.classList.remove('hidden');
  });
  el.btnCloseSettings.addEventListener('click', function () {
    el.settingsBackdrop.classList.add('hidden');
  });
  el.settingsBackdrop.addEventListener('click', function (ev) {
    if (ev.target === el.settingsBackdrop) el.settingsBackdrop.classList.add('hidden');
  });

  el.selThemeMode.value = prefs.theme || 'light';
  el.accessLevelSelect.value = state.accessLevel;
  el.chkRequireBroadApproval.checked = Boolean(prefs.requireBroadApproval);
  el.chkDefaultDryRun.checked = Boolean(prefs.defaultDryRun);

  el.selThemeMode.addEventListener('change', function () {
    prefs.theme = el.selThemeMode.value;
    savePrefs();
    applyTheme(prefs.theme);
  });
  el.accessLevelSelect.addEventListener('change', function () {
    state.accessLevel = el.accessLevelSelect.value;
    prefs.accessLevel = state.accessLevel;
    savePrefs();
    sendWs({ type: 'control', action: 'set_access_level', accessLevel: state.accessLevel });
    relayConnector.sendHeartbeat();
  });
  el.chkRequireBroadApproval.addEventListener('change', function () {
    prefs.requireBroadApproval = el.chkRequireBroadApproval.checked;
    savePrefs();
  });
  el.chkDefaultDryRun.addEventListener('change', function () {
    prefs.defaultDryRun = el.chkDefaultDryRun.checked;
    savePrefs();
  });
  el.btnReconnectAll.addEventListener('click', function () {
    safeAvatar('onConnecting', true);
    relayConnector.reconnect();
    connectLocalWsIfAvailable();
    el.settingsBackdrop.classList.add('hidden');
  });
  el.btnEmergencyStop.addEventListener('click', function () {
    activateEmergencyStop();
    el.settingsBackdrop.classList.add('hidden');
  });
  el.btnClearEmergency.addEventListener('click', clearEmergencyStop);
  el.btnRefreshProject.addEventListener('click', refreshProjectSummary);

  // Clean offline signal when panel or After Effects closes
  window.addEventListener('beforeunload', function () {
    relayConnector.stop('panel_closed');
  });

  // Boot Sequence
  applyTheme(prefs.theme);
  updateConnectionUi();
  safeAvatar('onPanelInit');
  conversation.addMuseNote('سلام! کنار پروژه‌ت هستم. هر کاری در کامپوزیشن یا لایه‌ها داری بگو یا یکی از پیشنهادهای پایین را بزن.');

  setTimeout(function () {
    refreshProjectSummary();
    relayConnector.start();
    connectLocalWsIfAvailable();
  }, 120);
})();
