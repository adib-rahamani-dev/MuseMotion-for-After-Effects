/**
 * MuseMotion CEP Panel UI & Bridge WebSocket Controller
 */
(function () {
  'use strict';

  var STORAGE_KEYS = {
    bridgeUrl: 'musemotion.bridgeUrl',
    rememberToken: 'musemotion.rememberToken',
    token: 'musemotion.token',
    autoConnect: 'musemotion.autoConnect',
    autoReconnect: 'musemotion.autoReconnect'
  };

  var hostAdapter = window.MuseMotionHostAdapter.create();
  var hostMeta = hostAdapter.getHostMeta();

  var state = {
    ws: null,
    connected: false,
    connecting: false,
    manualDisconnect: false,
    paused: false,
    emergencyStopped: false,
    accessLevel: 'safe_edit',
    reconnectAttempt: 0,
    reconnectTimer: null,
    heartbeatTimer: null,
    pendingApprovals: []
  };

  var el = {
    avatarHeaderDock: document.getElementById('avatarHeaderDock'),
    statusBadge: document.getElementById('statusBadge'),
    statusText: document.getElementById('statusText'),
    emergencyBanner: document.getElementById('emergencyBanner'),
    btnClearEmergency: document.getElementById('btnClearEmergency'),
    aeVersionTag: document.getElementById('aeVersionTag'),
    bridgeUrlInput: document.getElementById('bridgeUrlInput'),
    tokenInput: document.getElementById('tokenInput'),
    rememberTokenChk: document.getElementById('rememberTokenChk'),
    autoConnectChk: document.getElementById('autoConnectChk'),
    autoReconnectChk: document.getElementById('autoReconnectChk'),
    accessLevelSelect: document.getElementById('accessLevelSelect'),
    btnConnect: document.getElementById('btnConnect'),
    btnDisconnect: document.getElementById('btnDisconnect'),
    btnPause: document.getElementById('btnPause'),
    btnResume: document.getElementById('btnResume'),
    btnEmergencyStop: document.getElementById('btnEmergencyStop'),
    btnRefreshProject: document.getElementById('btnRefreshProject'),
    projNameVal: document.getElementById('projNameVal'),
    activeCompVal: document.getElementById('activeCompVal'),
    projStatsVal: document.getElementById('projStatsVal'),
    approvalsSection: document.getElementById('approvalsSection'),
    approvalCountBadge: document.getElementById('approvalCountBadge'),
    approvalsList: document.getElementById('approvalsList'),
    lastCmdStatus: document.getElementById('lastCmdStatus'),
    lastCmdTool: document.getElementById('lastCmdTool'),
    lastCmdId: document.getElementById('lastCmdId'),
    lastResultSummary: document.getElementById('lastResultSummary'),
    lastResultCounts: document.getElementById('lastResultCounts'),
    lastResultDetails: document.getElementById('lastResultDetails'),
    lastErrorBox: document.getElementById('lastErrorBox'),
    lastErrorCode: document.getElementById('lastErrorCode'),
    lastErrorMessage: document.getElementById('lastErrorMessage'),
    lastErrorTech: document.getElementById('lastErrorTech'),
    btnClearLog: document.getElementById('btnClearLog'),
    activityLog: document.getElementById('activityLog')
  };

  // Fault-isolated Living Avatar Subsystem
  var avatar = (function initAvatarSubsystem() {
    try {
      var settingsStore = window.MuseMotionAvatarSettings.create();
      var assetLoader = window.MuseMotionAvatarAssets.create({ baseAssetPath: 'assets/avatar' });
      var stateMachine = window.MuseMotionAvatarStateMachine.create();
      var speechBubble = window.MuseMotionAvatarSpeechBubble.create({
        element: document.getElementById('avatarSpeechBubble'),
        textElement: document.getElementById('avatarSpeechText'),
        stateLabelElement: document.getElementById('avatarStateLabel')
      });
      var eventBridge = window.MuseMotionAvatarEventBridge.create(stateMachine);
      var view = window.MuseMotionAvatarView.create({
        rootEl: el.avatarHeaderDock,
        stateMachine: stateMachine,
        assetLoader: assetLoader,
        settingsStore: settingsStore,
        speechBubble: speechBubble,
        eventBridge: eventBridge,
        onLog: addLog
      });
      view.init();
      return {
        settingsStore: settingsStore,
        assetLoader: assetLoader,
        stateMachine: stateMachine,
        eventBridge: eventBridge,
        view: view
      };
    } catch (err) {
      return null;
    }
  })();

  function safeAvatarCall(fnName) {
    if (!avatar || !avatar.eventBridge || typeof avatar.eventBridge[fnName] !== 'function') return;
    try {
      var args = Array.prototype.slice.call(arguments, 1);
      avatar.eventBridge[fnName].apply(avatar.eventBridge, args);
    } catch (_err) {}
  }

  function addLog(message, level) {
    var line = document.createElement('div');
    line.className = 'mm-log-line ' + (level || '');
    var ts = new Date().toLocaleTimeString('en-US', { hour12: false });
    line.textContent = '[' + ts + '] ' + message;
    el.activityLog.appendChild(line);
    while (el.activityLog.children.length > 80) {
      el.activityLog.removeChild(el.activityLog.firstChild);
    }
    el.activityLog.scrollTop = el.activityLog.scrollHeight;
  }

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

  function loadSettings() {
    var localCfg = readLocalHomeConfig();
    var savedUrl = localStorage.getItem(STORAGE_KEYS.bridgeUrl);
    if (savedUrl) {
      el.bridgeUrlInput.value = savedUrl;
    } else if (localCfg && localCfg.host && localCfg.port) {
      var wsProto = (localCfg.tls && localCfg.tls.enabled) ? 'wss' : 'ws';
      el.bridgeUrlInput.value = wsProto + '://' + localCfg.host + ':' + localCfg.port + '/ws/panel';
    }

    var remember = localStorage.getItem(STORAGE_KEYS.rememberToken) === 'true';
    el.rememberTokenChk.checked = remember;
    if (remember) {
      var savedTok = localStorage.getItem(STORAGE_KEYS.token);
      if (savedTok) el.tokenInput.value = savedTok;
    }

    if (!el.tokenInput.value && localCfg && localCfg.token) {
      el.tokenInput.value = localCfg.token;
      addLog('Auto-loaded local config from ~/.musemotion/config.json', 'ok');
    }

    var autoConn = localStorage.getItem(STORAGE_KEYS.autoConnect);
    if (autoConn !== null) el.autoConnectChk.checked = autoConn === 'true';

    var autoRec = localStorage.getItem(STORAGE_KEYS.autoReconnect);
    if (autoRec !== null) el.autoReconnectChk.checked = autoRec === 'true';

    el.aeVersionTag.textContent = hostMeta.runtime + ' · AE ' + hostMeta.aeVersion;
  }

  function saveSettings() {
    localStorage.setItem(STORAGE_KEYS.bridgeUrl, el.bridgeUrlInput.value.trim());
    localStorage.setItem(STORAGE_KEYS.rememberToken, String(el.rememberTokenChk.checked));
    localStorage.setItem(STORAGE_KEYS.autoConnect, String(el.autoConnectChk.checked));
    localStorage.setItem(STORAGE_KEYS.autoReconnect, String(el.autoReconnectChk.checked));
    if (el.rememberTokenChk.checked) {
      localStorage.setItem(STORAGE_KEYS.token, el.tokenInput.value.trim());
    } else {
      localStorage.removeItem(STORAGE_KEYS.token);
    }
  }

  function updateUiState() {
    el.statusBadge.className = 'mm-badge';
    if (state.emergencyStopped) {
      el.statusBadge.classList.add('mm-badge-emergency');
      el.statusText.textContent = 'توقف اضطراری';
    } else if (state.connected && state.paused) {
      el.statusBadge.classList.add('mm-badge-paused');
      el.statusText.textContent = 'متوقف (Pause)';
    } else if (state.connected) {
      el.statusBadge.classList.add('mm-badge-connected');
      el.statusText.textContent = 'متصل';
    } else if (state.connecting) {
      el.statusBadge.classList.add('mm-badge-paused');
      el.statusText.textContent = 'در حال اتصال...';
    } else {
      el.statusBadge.classList.add('mm-badge-disconnected');
      el.statusText.textContent = 'قطع';
    }

    el.emergencyBanner.classList.toggle('hidden', !state.emergencyStopped);
    el.btnConnect.disabled = state.connected || state.connecting;
    el.btnDisconnect.disabled = !state.connected && !state.connecting;
    el.btnPause.disabled = !state.connected || state.paused || state.emergencyStopped;
    el.btnResume.disabled = !state.connected || !state.paused || state.emergencyStopped;
    el.accessLevelSelect.value = state.accessLevel;
  }

  async function refreshProjectSummary() {
    var summary = await hostAdapter.getProjectSummary();
    if (!summary || !summary.ok) {
      el.projNameVal.textContent = 'پروژه‌ای باز نیست / خطا';
      el.activeCompVal.textContent = '—';
      el.projStatsVal.textContent = '—';
      return null;
    }
    el.projNameVal.textContent = summary.projectName || 'Untitled';
    el.activeCompVal.textContent = summary.activeComp ? summary.activeComp.name : 'بدون کامپ فعال';
    el.projStatsVal.textContent = summary.numItems + ' items' + (summary.activeComp ? ' · ' + Number(summary.activeComp.time).toFixed(2) + 's' : '');
    return summary;
  }

  function renderApprovals() {
    var items = state.pendingApprovals || [];
    el.approvalsSection.classList.toggle('hidden', items.length === 0);
    el.approvalCountBadge.textContent = String(items.length);
    el.approvalsList.innerHTML = '';

    items.forEach(function (cmd) {
      var card = document.createElement('div');
      card.className = 'mm-approval-item';

      var head = document.createElement('div');
      head.className = 'mm-approval-head';
      head.innerHTML = '<span class="mm-mono" dir="ltr">' + cmd.tool + '</span><span class="mm-tag mm-mono" dir="ltr">' + cmd.id + '</span>';

      var argsPre = document.createElement('pre');
      argsPre.className = 'mm-code-block';
      argsPre.setAttribute('dir', 'ltr');
      argsPre.textContent = JSON.stringify(cmd.arguments || {}, null, 2);

      var actions = document.createElement('div');
      actions.className = 'mm-approval-actions';

      var btnApprove = document.createElement('button');
      btnApprove.className = 'mm-btn mm-btn-primary mm-btn-sm';
      btnApprove.textContent = 'تأیید و اجرا';
      btnApprove.onclick = function () {
        sendWs({ type: 'approval_decision', id: cmd.id, approved: true });
        addLog('Approved command ' + cmd.id + ' (' + cmd.tool + ')', 'ok');
      };

      var btnReject = document.createElement('button');
      btnReject.className = 'mm-btn mm-btn-danger mm-btn-sm';
      btnReject.textContent = 'رد دستور';
      btnReject.onclick = function () {
        sendWs({ type: 'approval_decision', id: cmd.id, approved: false, reason: 'رد شده توسط کاربر در پنل افترافکت.' });
        addLog('Rejected command ' + cmd.id + ' (' + cmd.tool + ')', 'warn');
      };

      actions.appendChild(btnApprove);
      actions.appendChild(btnReject);
      card.appendChild(head);
      card.appendChild(argsPre);
      card.appendChild(actions);
      el.approvalsList.appendChild(card);
    });
  }

  function renderCommandResult(cmd, result) {
    el.lastCmdTool.textContent = cmd.tool || '—';
    el.lastCmdId.textContent = cmd.id || '—';
    el.lastCmdStatus.textContent = result.status || '—';

    el.lastResultSummary.textContent = result.summary || '—';
    if (typeof result.changed === 'number' || typeof result.skipped === 'number') {
      el.lastResultCounts.classList.remove('hidden');
      el.lastResultCounts.textContent =
        'تغییر یافته: ' + (result.changed || 0) +
        '  |  رد شده: ' + (result.skipped || 0) +
        (result.dryRun ? '  |  [پیش‌نمایش Dry Run]' : '');
    } else {
      el.lastResultCounts.classList.add('hidden');
    }

    var detailPayload = {};
    if (result.warnings && result.warnings.length > 0) detailPayload.warnings = result.warnings;
    if (result.details && result.details.length > 0) detailPayload.details = result.details.slice(0, 25);
    if (result.data) detailPayload.data = result.data;

    if (Object.keys(detailPayload).length > 0) {
      el.lastResultDetails.classList.remove('hidden');
      el.lastResultDetails.textContent = JSON.stringify(detailPayload, null, 2);
    } else {
      el.lastResultDetails.classList.add('hidden');
    }

    if (result.status === 'failed' && result.error) {
      el.lastErrorBox.classList.remove('hidden');
      el.lastErrorCode.textContent = result.error.code || 'EXECUTION_ERROR';
      el.lastErrorMessage.textContent = result.error.message || 'خطای اجرا';
      if (result.error.technicalDetails) {
        el.lastErrorTech.classList.remove('hidden');
        el.lastErrorTech.textContent = result.error.technicalDetails;
      } else {
        el.lastErrorTech.classList.add('hidden');
      }
    } else {
      el.lastErrorBox.classList.add('hidden');
    }
  }

  function sendWs(obj) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  async function handleExecuteCommand(cmd) {
    if (state.emergencyStopped) {
      sendWs({
        type: 'command_result',
        id: cmd.id,
        result: {
          id: cmd.id,
          status: 'failed',
          summary: 'Emergency Stop active in panel.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          error: { code: 'EMERGENCY_STOP_ACTIVE', message: 'Panel Emergency Stop is active.' }
        }
      });
      return;
    }

    sendWs({ type: 'command_ack', id: cmd.id });
    addLog('Executing ' + cmd.tool + ' (' + cmd.id + ')...');
    safeAvatarCall('onCommandReceived', cmd);
    safeAvatarCall('onCommandStarted', cmd);

    var result = await hostAdapter.executeCommand(cmd);
    var frameBase64 = null;

    if (cmd.tool === 'capture_current_frame' && result.status === 'completed' && result.data && result.data.tempFilePath) {
      try {
        frameBase64 = hostAdapter.readBinaryFileAsBase64(result.data.tempFilePath);
        hostAdapter.deleteTempFile(result.data.tempFilePath);
      } catch (readErr) {
        result = {
          id: cmd.id,
          status: 'failed',
          summary: 'Frame was rendered by After Effects but could not be read by CEP panel.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          error: {
            code: 'FRAME_READ_FAILED',
            message: 'Failed reading temporary PNG frame.',
            technicalDetails: readErr.message
          }
        };
      }
    }

    renderCommandResult(cmd, result);
    safeAvatarCall('onCommandFinished', cmd, result);
    addLog(
      'Finished ' + cmd.tool + ' -> ' + result.status + ' (changed=' + (result.changed || 0) + ', skipped=' + (result.skipped || 0) + ')',
      result.status === 'failed' ? 'error' : 'ok'
    );

    sendWs({
      type: 'command_result',
      id: cmd.id,
      result: result,
      frameBase64: frameBase64
    });

    refreshProjectSummary();
  }

  async function handleAvatarCommand(cmd) {
    sendWs({ type: 'command_ack', id: cmd.id });
    var args = cmd.arguments || {};
    var result;
    try {
      if (!avatar) {
        throw new Error('Avatar subsystem is unavailable.');
      }
      if (cmd.tool === 'get_avatar_state') {
        result = {
          id: cmd.id,
          status: 'completed',
          summary: 'Retrieved current avatar state.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          data: {
            avatar: avatar.stateMachine.getState(),
            settings: avatar.settingsStore.getAll(),
            packs: avatar.assetLoader.listAvailablePacks()
          }
        };
      } else if (cmd.tool === 'set_avatar_state') {
        var resState = avatar.eventBridge.handleExternalAvatarEvent({
          state: args.state,
          message: args.message,
          progress: args.progress,
          durationMs: args.durationMs,
          priority: args.priority,
          force: true
        });
        result = {
          id: cmd.id,
          status: resState.ok ? 'completed' : 'failed',
          summary: resState.ok ? ('Avatar state set to "' + args.state + '".') : ('Could not set avatar state: ' + resState.reason),
          changed: resState.ok ? 1 : 0,
          skipped: 0,
          warnings: [],
          details: [],
          data: resState.state
        };
      } else if (cmd.tool === 'set_avatar_message') {
        var cur = avatar.stateMachine.getState();
        var msgRes = avatar.eventBridge.handleExternalAvatarEvent({
          state: cur.state === 'idle' || cur.state === 'listening' ? 'talking' : cur.state,
          message: args.message,
          durationMs: args.durationMs !== undefined ? args.durationMs : 3500,
          force: true
        });
        result = {
          id: cmd.id,
          status: 'completed',
          summary: 'Updated avatar speech bubble.',
          changed: 1,
          skipped: 0,
          warnings: [],
          details: [],
          data: msgRes.state
        };
      } else if (cmd.tool === 'play_avatar_reaction') {
        var reactRes = avatar.eventBridge.handleExternalAvatarEvent({
          state: args.reaction,
          message: args.message,
          durationMs: args.durationMs !== undefined ? args.durationMs : 2600,
          force: true
        });
        result = {
          id: cmd.id,
          status: 'completed',
          summary: 'Played avatar reaction "' + args.reaction + '".',
          changed: 1,
          skipped: 0,
          warnings: [],
          details: [],
          data: reactRes.state
        };
      } else if (cmd.tool === 'set_avatar_pack') {
        avatar.settingsStore.update({ packId: args.packId });
        var loadOut = await avatar.assetLoader.loadPack(args.packId);
        avatar.view.renderState(avatar.stateMachine.getState());
        result = {
          id: cmd.id,
          status: loadOut.ok ? 'completed' : 'failed',
          summary: loadOut.ok ? ('Switched avatar pack to "' + args.packId + '".') : loadOut.error,
          changed: loadOut.ok ? 1 : 0,
          skipped: 0,
          warnings: [],
          details: [],
          data: { packId: args.packId, loaded: loadOut.ok }
        };
      } else {
        result = {
          id: cmd.id,
          status: 'failed',
          summary: 'Unsupported avatar command.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          error: { code: 'UNSUPPORTED_AVATAR_TOOL', message: 'Unknown avatar tool: ' + cmd.tool }
        };
      }
    } catch (err) {
      result = {
        id: cmd.id,
        status: 'failed',
        summary: err.message,
        changed: 0,
        skipped: 0,
        warnings: [],
        details: [],
        error: { code: 'AVATAR_ERROR', message: err.message }
      };
    }
    sendWs({ type: 'command_result', id: cmd.id, result: result });
  }

  function stopHeartbeat() {
    if (state.heartbeatTimer) {
      clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
  }

  function startHeartbeat() {
    stopHeartbeat();
    state.heartbeatTimer = setInterval(async function () {
      if (!state.connected) return;
      var summary = await refreshProjectSummary();
      sendWs({
        type: 'heartbeat',
        aeVersion: hostMeta.aeVersion,
        platform: hostMeta.platform,
        projectSummary: summary
      });
    }, 10000);
  }

  function scheduleReconnect() {
    if (state.manualDisconnect || !el.autoReconnectChk.checked) return;
    if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
    var delay = Math.min(1000 * Math.pow(2, state.reconnectAttempt), 15000);
    state.reconnectAttempt += 1;
    addLog('Reconnecting in ' + Math.round(delay / 1000) + 's...', 'warn');
    state.reconnectTimer = setTimeout(function () {
      connect();
    }, delay);
  }

  function connect() {
    var url = el.bridgeUrlInput.value.trim();
    var token = el.tokenInput.value.trim();
    if (!url || !token) {
      addLog('Bridge URL and auth token are required.', 'error');
      return;
    }

    saveSettings();
    state.manualDisconnect = false;
    state.connecting = true;
    updateUiState();
    safeAvatarCall('onConnecting', state.reconnectAttempt > 0);

    try {
      var ws = new WebSocket(url);
      state.ws = ws;

      ws.onopen = async function () {
        var proj = await refreshProjectSummary();
        ws.send(JSON.stringify({
          type: 'auth',
          token: token,
          aeVersion: hostMeta.aeVersion,
          platform: hostMeta.platform,
          projectSummary: proj
        }));
      };

      ws.onmessage = function (ev) {
        var msg;
        try {
          msg = JSON.parse(ev.data);
        } catch (_err) {
          return;
        }

        if (msg.type === 'welcome') {
          state.connected = true;
          state.connecting = false;
          state.reconnectAttempt = 0;
          state.accessLevel = msg.accessLevel || 'safe_edit';
          state.paused = Boolean(msg.paused);
          state.emergencyStopped = Boolean(msg.emergencyStopped);
          state.pendingApprovals = msg.pendingApprovals || [];
          updateUiState();
          renderApprovals();
          startHeartbeat();
          addLog('Connected to MuseMotion Bridge (' + state.accessLevel + ')', 'ok');
          safeAvatarCall('onConnected');
          if (state.pendingApprovals.length > 0) {
            safeAvatarCall('onApprovalRequired', state.pendingApprovals[0], state.pendingApprovals.length);
          }
          return;
        }

        if (msg.type === 'state_update' || msg.type === 'control_state') {
          if (msg.accessLevel) state.accessLevel = msg.accessLevel;
          if (typeof msg.paused === 'boolean') state.paused = msg.paused;
          if (typeof msg.emergencyStopped === 'boolean') {
            state.emergencyStopped = msg.emergencyStopped;
            safeAvatarCall('onEmergencyStop', state.emergencyStopped);
          }
          if (Array.isArray(msg.pendingApprovals)) {
            state.pendingApprovals = msg.pendingApprovals;
            renderApprovals();
            if (state.pendingApprovals.length > 0) {
              safeAvatarCall('onApprovalRequired', state.pendingApprovals[0], state.pendingApprovals.length);
            } else {
              safeAvatarCall('onApprovalCleared');
            }
          }
          updateUiState();
          return;
        }

        if (msg.type === 'approval_required' && msg.command) {
          addLog('Approval requested for ' + msg.command.tool + ' (' + msg.command.id + ')', 'warn');
          safeAvatarCall('onApprovalRequired', msg.command, (state.pendingApprovals || []).length || 1);
          return;
        }

        if (msg.type === 'avatar_command' && msg.command) {
          handleAvatarCommand(msg.command);
          return;
        }

        if (msg.type === 'execute_command' && msg.command) {
          handleExecuteCommand(msg.command);
        }
      };

      ws.onerror = function () {
        addLog('WebSocket connection error.', 'error');
      };

      ws.onclose = function (ev) {
        stopHeartbeat();
        state.ws = null;
        state.connected = false;
        state.connecting = false;
        updateUiState();
        safeAvatarCall('onDisconnected', ev.reason || ('code ' + ev.code));
        addLog('Disconnected (code=' + ev.code + (ev.reason ? ', ' + ev.reason : '') + ')', 'warn');
        if (ev.code === 4001) {
          addLog('Authentication rejected by Bridge. Check token.', 'error');
          return;
        }
        scheduleReconnect();
      };
    } catch (err) {
      state.connecting = false;
      updateUiState();
      addLog('Failed to open WebSocket: ' + err.message, 'error');
    }
  }

  function disconnect() {
    state.manualDisconnect = true;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    stopHeartbeat();
    if (state.ws) {
      state.ws.close(1000, 'User disconnected');
    }
    state.connected = false;
    state.connecting = false;
    updateUiState();
  }

  // Event bindings
  el.btnConnect.addEventListener('click', connect);
  el.btnDisconnect.addEventListener('click', disconnect);
  el.btnPause.addEventListener('click', function () {
    sendWs({ type: 'control', action: 'pause' });
    addLog('Paused execution queue.', 'warn');
  });
  el.btnResume.addEventListener('click', function () {
    sendWs({ type: 'control', action: 'resume' });
    addLog('Resumed execution queue.', 'ok');
  });
  el.btnEmergencyStop.addEventListener('click', function () {
    state.emergencyStopped = true;
    state.paused = true;
    updateUiState();
    safeAvatarCall('onEmergencyStop', true);
    sendWs({ type: 'control', action: 'emergency_stop' });
    addLog('EMERGENCY STOP ACTIVATED!', 'error');
  });
  el.btnClearEmergency.addEventListener('click', function () {
    safeAvatarCall('onEmergencyStop', false);
    sendWs({ type: 'control', action: 'clear_emergency_stop' });
    addLog('Emergency Stop cleared.', 'ok');
  });
  el.accessLevelSelect.addEventListener('change', function () {
    var nextLevel = el.accessLevelSelect.value;
    sendWs({ type: 'control', action: 'set_access_level', accessLevel: nextLevel });
    addLog('Requested access level: ' + nextLevel);
  });
  el.btnRefreshProject.addEventListener('click', refreshProjectSummary);
  el.btnClearLog.addEventListener('click', function () {
    el.activityLog.innerHTML = '';
  });

  loadSettings();
  updateUiState();
  addLog('MuseMotion CEP Panel ready.');
  safeAvatarCall('onPanelInit');
  setTimeout(function () {
    refreshProjectSummary();
    if (el.autoConnectChk.checked && el.bridgeUrlInput.value.trim() && el.tokenInput.value.trim()) {
      addLog('Auto-connecting to MuseMotion Bridge...');
      connect();
    }
  }, 150);
})();
