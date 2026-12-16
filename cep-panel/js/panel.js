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
          return;
        }

        if (msg.type === 'state_update' || msg.type === 'control_state') {
          if (msg.accessLevel) state.accessLevel = msg.accessLevel;
          if (typeof msg.paused === 'boolean') state.paused = msg.paused;
          if (typeof msg.emergencyStopped === 'boolean') state.emergencyStopped = msg.emergencyStopped;
          if (Array.isArray(msg.pendingApprovals)) {
            state.pendingApprovals = msg.pendingApprovals;
            renderApprovals();
          }
          updateUiState();
          return;
        }

        if (msg.type === 'approval_required' && msg.command) {
          addLog('Approval requested for ' + msg.command.tool + ' (' + msg.command.id + ')', 'warn');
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
    sendWs({ type: 'control', action: 'emergency_stop' });
    addLog('EMERGENCY STOP ACTIVATED!', 'error');
  });
  el.btnClearEmergency.addEventListener('click', function () {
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
  refreshProjectSummary();
  addLog('MuseMotion CEP Panel ready.');
  if (el.autoConnectChk.checked && el.bridgeUrlInput.value.trim() && el.tokenInput.value.trim()) {
    addLog('Auto-connecting to MuseMotion Bridge...');
    connect();
  }
})();
