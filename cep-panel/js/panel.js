/**
 * MuseMotion for After Effects — Muse Panel Orchestrator (Hardened & Resilient)
 * Coordinates:
 * - Guaranteed resilient Living Chow Chow Avatar (never falsely reports "Avatar subsystem unavailable")
 * - Direct Cloud Relay & Local Bridge WS + Desktop Companion state sync
 * - 4-tier Access Modes (Observe Only / API Edit / Guided Computer Use / Full Access with timer)
 * - Always-reachable Emergency Stop (button + Ctrl/Cmd+Shift+Escape) + Pause/Resume
 * - Parameter-bound Approval Cards & natural Persian conversation timeline
 */
(function () {
  'use strict';

  var SETTINGS_KEY = 'musemotion.panel.preferences.v4';
  var hostAdapter = window.MuseMotionHostAdapter.create();
  var hostMeta = hostAdapter.getHostMeta();

  function normalizeMode(m) {
    if (m === 'read_only') return 'observe_only';
    if (m === 'safe_edit') return 'api_edit';
    if (m === 'full_control') return 'full_access';
    if (['observe_only', 'api_edit', 'guided_computer_use', 'full_access'].indexOf(m) !== -1) return m;
    return 'api_edit';
  }

  var prefs = loadPrefs();
  var state = {
    localWs: null,
    localWsConnected: false,
    companionConnected: false,
    relayHandledByBridge: false,
    relayState: 'connecting',
    accessLevel: normalizeMode(prefs.accessLevel || 'api_edit'),
    chatMode: prefs.chatMode || 'chat',
    voiceModeOpen: false,
    attachFramePending: false,
    fullAccessExpiresAt: null,
    allowedApps: ['After Effects'],
    paused: false,
    emergencyStopped: false,
    busy: false,
    pendingApprovals: [],
    reconnectTimer: null,
    reconnectAttempt: 0,
    heartbeatTimer: null,
    fullAccessCountdownTimer: null,
    pendingFullAccessReturnMode: 'api_edit'
  };

  var el = {
    shell: document.getElementById('museShell'),
    connPill: document.getElementById('connPill'),
    connText: document.getElementById('connText'),
    btnQuickStop: document.getElementById('btnQuickStop'),
    btnOpenSettings: document.getElementById('btnOpenSettings'),
    btnCloseSettings: document.getElementById('btnCloseSettings'),
    settingsBackdrop: document.getElementById('settingsBackdrop'),
    inlineAccessMode: document.getElementById('inlineAccessMode'),
    btnPauseResume: document.getElementById('btnPauseResume'),
    companionQuietBadge: document.getElementById('companionQuietBadge'),
    fullAccessBanner: document.getElementById('fullAccessBanner'),
    allowedAppsLabel: document.getElementById('allowedAppsLabel'),
    fullAccessTimer: document.getElementById('fullAccessTimer'),
    btnRevokeFullAccess: document.getElementById('btnRevokeFullAccess'),
    fullAccessDialog: document.getElementById('fullAccessDialog'),
    fullAccessDurationSelect: document.getElementById('fullAccessDurationSelect'),
    btnConfirmFullAccess: document.getElementById('btnConfirmFullAccess'),
    btnCancelFullAccess: document.getElementById('btnCancelFullAccess'),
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
    btnEmergencyStop: document.getElementById('btnEmergencyStop'),
    diagRelayUrl: document.getElementById('diagRelayUrl'),
    diagAuthConfigured: document.getElementById('diagAuthConfigured'),
    diagWorkersStatus: document.getElementById('diagWorkersStatus'),
    diagVersions: document.getElementById('diagVersions'),
    diagTokenMeta: document.getElementById('diagTokenMeta'),
    diagTokenTimestamps: document.getElementById('diagTokenTimestamps'),
    diagTokenLifecycle: document.getElementById('diagTokenLifecycle'),
    diagLastCommandAt: document.getElementById('diagLastCommandAt'),
    diagLastError: document.getElementById('diagLastError'),
    btnCopyDiagnostics: document.getElementById('btnCopyDiagnostics'),
    btnRotateAgentToken: document.getElementById('btnRotateAgentToken'),
    verifyCopiedTokenInput: document.getElementById('verifyCopiedTokenInput'),
    btnVerifyCopiedToken: document.getElementById('btnVerifyCopiedToken'),
    verifyCopiedTokenResult: document.getElementById('verifyCopiedTokenResult'),
    btnCopyOneTimeToken: document.getElementById('btnCopyOneTimeToken'),
    localHarnessSelect: document.getElementById('localHarnessSelect'),
    btnCopyLocalHarnessPrompt: document.getElementById('btnCopyLocalHarnessPrompt'),
    localHarnessHint: document.getElementById('localHarnessHint'),
    tokenOneTimeBox: document.getElementById('tokenOneTimeBox'),
    tokenOneTimeValue: document.getElementById('tokenOneTimeValue'),
    btnVoiceMode: document.getElementById('btnVoiceMode'),
    btnNewChat: document.getElementById('btnNewChat'),
    btnQuickTheme: document.getElementById('btnQuickTheme'),
    voiceModeCard: document.getElementById('voiceModeCard'),
    voiceModeStatusText: document.getElementById('voiceModeStatusText'),
    btnCloseVoiceMode: document.getElementById('btnCloseVoiceMode'),
    btnVoiceOrb: document.getElementById('btnVoiceOrb'),
    voiceModeWave: document.getElementById('voiceModeWave'),
    voiceModeTimer: document.getElementById('voiceModeTimer'),
    voiceLiveTranscript: document.getElementById('voiceLiveTranscript'),
    chatEmptyState: document.getElementById('chatEmptyState'),
    chatModesBar: document.getElementById('chatModesBar'),
    slashMenu: document.getElementById('slashMenu'),
    voiceRecBar: document.getElementById('voiceRecBar'),
    voiceInlineWave: document.getElementById('voiceInlineWave'),
    voiceRecTimer: document.getElementById('voiceRecTimer'),
    voiceRecStatus: document.getElementById('voiceRecStatus'),
    btnVoiceCancel: document.getElementById('btnVoiceCancel'),
    btnVoiceDone: document.getElementById('btnVoiceDone'),
    btnMicDictate: document.getElementById('btnMicDictate'),
    btnSlashMenu: document.getElementById('btnSlashMenu'),
    btnAttachFrame: document.getElementById('btnAttachFrame'),
    composerFrameBadge: document.getElementById('composerFrameBadge'),
    btnClearAttachFrame: document.getElementById('btnClearAttachFrame'),
    selVoiceLang: document.getElementById('selVoiceLang'),
    chkVoiceAutoSend: document.getElementById('chkVoiceAutoSend'),
    chkVoiceVad: document.getElementById('chkVoiceVad'),
    chkVoiceTts: document.getElementById('chkVoiceTts'),
    diagVoiceSttStatus: document.getElementById('diagVoiceSttStatus'),
    diagUpdateStatus: document.getElementById('diagUpdateStatus'),
    chkAutoUpdateCheck: document.getElementById('chkAutoUpdateCheck'),
    btnCheckUpdate: document.getElementById('btnCheckUpdate'),
    btnApplyUpdate: document.getElementById('btnApplyUpdate'),
    updateBanner: document.getElementById('updateBanner'),
    updateBannerText: document.getElementById('updateBannerText'),
    btnBannerApplyUpdate: document.getElementById('btnBannerApplyUpdate'),
    btnOpenPresets: document.getElementById('btnOpenPresets'),
    btnClosePresets: document.getElementById('btnClosePresets'),
    presetsBackdrop: document.getElementById('presetsBackdrop'),
    presetsList: document.getElementById('presetsList'),
    presetNewName: document.getElementById('presetNewName'),
    presetNewFont: document.getElementById('presetNewFont'),
    btnSavePreset: document.getElementById('btnSavePreset')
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
      accessLevel: 'api_edit',
      requireBroadApproval: true,
      defaultDryRun: true,
      chatMode: 'chat',
      voiceLang: 'fa-IR',
      voiceAutoSend: true,
      voiceVad: true,
      voiceTts: true,
      autoUpdateCheck: true
    };
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        var parsed = Object.assign({}, defaults, JSON.parse(raw));
        parsed.accessLevel = normalizeMode(parsed.accessLevel);
        // Never restore full_access automatically across panel restarts (deliberate opt-in only!)
        if (parsed.accessLevel === 'full_access') parsed.accessLevel = 'api_edit';
        return parsed;
      }
    } catch (_e) {}
    return defaults;
  }

  function savePrefs() {
    try {
      var toSave = Object.assign({}, prefs);
      if (toSave.accessLevel === 'full_access') toSave.accessLevel = 'api_edit';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(toSave));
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
    var clean = String(msg || '').replace(/mm_(?:tok|own|agt|brd|pnl|cmp|adm)_[a-fA-F0-9]+/g, 'mm_[REDACTED]');
    if (level === 'error') console.error('[MuseMotion]', clean);
    else if (level === 'warn') console.warn('[MuseMotion]', clean);
    else console.info('[MuseMotion]', clean);
  }

  // UI Modules
  var voiceChat = null;
  var projectStatus = window.MuseUIProjectStatus.create(el.projectStatusCard);
  var conversation = window.MuseUIConversation.create(el.conversationList, el.scrollArea, {
    emptyStateEl: el.chatEmptyState,
    onSpeak: function (txt) {
      if (!voiceChat) return;
      safeAvatar('onExternalState', 'talking', 'در حال خواندن پاسخ…');
      voiceChat.speakText(txt, prefs.voiceLang === 'auto' ? null : prefs.voiceLang, {
        onEnd: function () { safeAvatar('onIdle'); }
      });
    },
    onRetry: function (retryText) {
      if (retryText) composer.submitText(retryText);
    },
    onUndo: function () {
      executeAeCommandWithUi({ id: 'undo_' + Date.now(), tool: 'undo_last_action', arguments: { steps: 1 } }, 'در حال برگرداندن تغییر…');
    }
  });
  var approvalCard = window.MuseUIApprovalCard.create(el.approvalsContainer);
  var composer = window.MuseUIComposer.create({
    inputEl: el.composerInput,
    sendBtn: el.composerSendBtn,
    suggestionsEl: el.suggestionsRow,
    slashMenuEl: el.slashMenu,
    getDefaultDryRun: function () { return Boolean(prefs.defaultDryRun); },
    onSubmit: handleComposerSubmit,
    onStop: activateEmergencyStop,
    onLocalAction: function (action) {
      if (action === 'clear') {
        conversation.clear();
        if (voiceChat) voiceChat.stopSpeaking();
      } else if (action === 'voice') {
        toggleVoiceMode(!state.voiceModeOpen);
      }
    }
  });

  // Resilient Avatar Subsystem: initializes every piece defensively so avatar API tools ALWAYS stay live & DOM-synced
  var avatar = (function initAvatar() {
    var settingsStore;
    try {
      settingsStore = window.MuseMotionAvatarSettings.create();
    } catch (_e1) {
      var fallbackSettings = { enabled: true, size: 'medium', packId: 'default', animationsEnabled: true, reducedMotion: false, personalityMessages: true, showSpeechBubble: true };
      settingsStore = {
        getAll: function () { return Object.assign({}, fallbackSettings); },
        update: function (p) { Object.assign(fallbackSettings, p || {}); return Object.assign({}, fallbackSettings); },
        resetToDefaults: function () { return Object.assign({}, fallbackSettings); },
        subscribe: function () { return function () {}; }
      };
    }

    var stateMachine = window.MuseMotionAvatarStateMachine.create();
    var speechBubble = window.MuseMotionAvatarSpeechBubble.create({
      element: document.getElementById('avatarSpeechBubble'),
      textElement: document.getElementById('avatarSpeechText')
    });
    var eventBridge = window.MuseMotionAvatarEventBridge.create(stateMachine);

    var assetLoader = null;
    try {
      assetLoader = window.MuseMotionAvatarAssets.create({ baseAssetPath: 'assets/avatar' });
    } catch (e2) {
      safeLog('Avatar asset loader degraded: ' + e2.message, 'warn');
    }

    var view = null;
    try {
      if (assetLoader) {
        view = window.MuseMotionAvatarView.create({
          shellEl: el.shell,
          stateMachine: stateMachine,
          assetLoader: assetLoader,
          settingsStore: settingsStore,
          speechBubble: speechBubble,
          eventBridge: eventBridge,
          onLog: safeLog
        });
        Promise.resolve(view.init()).catch(function (ve) {
          safeLog('Avatar view async init warning: ' + (ve && ve.message), 'warn');
        });
      }
    } catch (e3) {
      safeLog('Avatar view degraded to text-sync mode: ' + e3.message, 'warn');
      stateMachine.subscribe(function (st) {
        speechBubble.render(st, settingsStore.getAll());
        if (el.shell) el.shell.setAttribute('data-avatar-state', st.state);
      });
    }

    return {
      settingsStore: settingsStore,
      assetLoader: assetLoader,
      stateMachine: stateMachine,
      speechBubble: speechBubble,
      eventBridge: eventBridge,
      view: view
    };
  })();

  function safeAvatar(fnName) {
    if (!avatar || !avatar.eventBridge || typeof avatar.eventBridge[fnName] !== 'function') return;
    try {
      avatar.eventBridge[fnName].apply(avatar.eventBridge, Array.prototype.slice.call(arguments, 1));
    } catch (_err) {}
  }

  function updateFullAccessBanner() {
    var isFull = state.accessLevel === 'full_access';
    el.fullAccessBanner.classList.toggle('hidden', !isFull);
    el.allowedAppsLabel.textContent = (state.allowedApps && state.allowedApps.length > 0)
      ? state.allowedApps.join(', ')
      : 'After Effects';

    if (isFull && state.fullAccessExpiresAt) {
      var remMs = Math.max(0, Date.parse(state.fullAccessExpiresAt) - Date.now());
      if (remMs <= 0) {
        revokeFullAccess('زمان نشست دسترسی کامل به پایان رسید.');
        return;
      }
      var mins = Math.floor(remMs / 60000);
      var secs = Math.floor((remMs % 60000) / 1000);
      el.fullAccessTimer.textContent = String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    }
  }

  function updateConnectionUi() {
    var relayOnline = state.relayState === 'connected';
    var connecting = !relayOnline && state.relayState === 'connecting';
    var reconnecting = !relayOnline && state.relayState === 'reconnecting';

    el.connPill.className = 'muse-conn-status';
    if (relayOnline) {
      el.connPill.classList.add('is-online');
      el.connText.textContent = 'متصل';
      el.settingsConnStatus.textContent = state.localWsConnected ? 'متصل (Bridge محلی + Relay)' : 'متصل به Relay';
    } else if (state.localWsConnected) {
      el.connPill.classList.add('is-connecting');
      el.connText.textContent = 'فقط Bridge محلی';
      el.settingsConnStatus.textContent = 'فقط Bridge محلی (Relay هنوز تأیید نشده)';
    } else if (connecting || reconnecting) {
      el.connPill.classList.add('is-connecting');
      el.connText.textContent = reconnecting ? 'در حال اتصال مجدد…' : 'در حال اتصال…';
      el.settingsConnStatus.textContent = el.connText.textContent;
    } else {
      el.connText.textContent = 'آفلاین';
      el.settingsConnStatus.textContent = 'آفلاین';
    }

    if (el.companionQuietBadge) {
      el.companionQuietBadge.textContent = state.companionConnected ? 'دسکتاپ: آماده' : 'دسکتاپ: غیرفعال';
    }

    if (el.inlineAccessMode && el.inlineAccessMode.value !== state.accessLevel) {
      el.inlineAccessMode.value = state.accessLevel;
    }
    if (el.accessLevelSelect && el.accessLevelSelect.value !== state.accessLevel) {
      el.accessLevelSelect.value = state.accessLevel;
    }
    if (el.btnPauseResume) {
      el.btnPauseResume.textContent = state.paused ? 'ادامه' : 'مکث';
      el.btnPauseResume.disabled = state.emergencyStopped;
    }

    var hb = relayConnector.getLastHeartbeatAt();
    if (hb) {
      el.settingsLastHeartbeat.textContent = new Date(hb).toLocaleTimeString('en-US', { hour12: false });
    }

    var diagCfg = readLocalHomeConfig() || {};
    if (el.diagRelayUrl) {
      el.diagRelayUrl.textContent = String(diagCfg.relayUrl || 'https://musemotion-relay.vercel.app');
    }
    if (el.diagAuthConfigured) {
      el.diagAuthConfigured.textContent = (diagCfg.panelToken || diagCfg.token) ? 'بله' : 'خیر';
    }
    if (el.diagWorkersStatus) {
      el.diagWorkersStatus.textContent =
        'Relay: ' + (state.relayState === 'connected' ? 'آنلاین' : 'آفلاین') +
        ' | Bridge: ' + (state.localWsConnected ? 'متصل' : 'آفلاین') +
        ' | Companion: ' + (state.companionConnected ? 'آماده' : 'غیرفعال') +
        ' | MCP: آماده';
    }
    if (el.diagVersions) {
      el.diagVersions.textContent = 'Panel 2.0.0 | ' + (state.deploymentId || 'dpl') + ' (' + (state.environment || 'prod') + ')';
    }
    if (el.diagTokenMeta) {
      el.diagTokenMeta.textContent = (state.lastTokenId || '—') + ' | redis: ' + (state.redisNamespace || 'mm:') + ' | dev: ' + (diagCfg.deviceId || 'default');
    }
    if (el.diagTokenTimestamps) {
      el.diagTokenTimestamps.textContent = 'created: ' + (state.tokenCreatedAt || '—') + ' | verified: ' + (state.tokenVerifiedAt || '—');
    }
    if (el.diagTokenLifecycle) {
      el.diagTokenLifecycle.textContent = state.lastTokenLifecycle || '—';
    }
    if (el.diagLastCommandAt) {
      el.diagLastCommandAt.textContent = state.lastSuccessCommandAt || '—';
    }
    if (el.diagLastError) {
      el.diagLastError.textContent = state.lastSafeError || 'بدون خطا';
    }
    el.emergencyBanner.classList.toggle('hidden', !state.emergencyStopped);
    updateFullAccessBanner();
  }

  async function refreshProjectSummary() {
    var summary = await hostAdapter.getProjectSummary();
    projectStatus.render(summary);
    return summary;
  }

  function formatHumanSuccess(cmd, result) {
    if (result.status === 'failed') {
      var err = result.error || {};
      return 'مشکلی پیش آمد: ' + (err.message || result.summary || 'خطای نامشخص در اجرا') + ' — پروژه دست‌نخورده ماند یا جزئیات قابل بررسی است.';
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
    if (cmd.tool === 'list_project_assets' && result.data && Array.isArray(result.data.assets)) {
      if (result.data.assets.length === 0) return 'هیچ فایل مطابقی در پروژه پیدا نشد.';
      var aNames = result.data.assets.slice(0, 8).map(function (a) { return a.name; }).join('، ');
      return result.data.returned + ' فایل در پروژه پیدا شد: ' + aNames;
    }
    if (cmd.tool === 'get_project_info' && result.data) {
      return 'پروژه «' + result.data.name + '» شامل ' + result.data.compositionsCount + ' کامپوزیشن است.';
    }
    if (cmd.tool === 'list_installed_effects' && result.data) {
      return result.data.returned + ' افکت و پلاگین مطابق پیدا شد (مجموع نصب‌شده: ' + result.data.totalInstalled + ').';
    }
    if (cmd.tool === 'capture_current_frame' && result.status === 'completed') {
      return 'تصویر فریم فعلی کامپوزیشن گرفته شد.';
    }
    var msg = result.summary || 'عملیات با موفقیت انجام شد.';
    if (result.changed > 0) {
      msg += ' (با یک Undo یا Ctrl+Z قابل بازگشت است.)';
    }
    return msg;
  }

  async function executeAeCommandWithUi(cmd, activityLabel) {
    state.busy = true;
    composer.setBusy(true);
    safeAvatar('onCommandReceived', cmd);

    var activity = conversation.createMuseActivityCard(activityLabel || 'در حال انجام درخواست شما…');

    safeAvatar('onCommandStarted', cmd);
    var result = await hostAdapter.executeCommand(cmd);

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
      onApprove: function (cmdId, payloadHash) {
        var idx = state.pendingApprovals.findIndex(function (x) { return x.cmd.id === cmdId; });
        if (idx === -1) return;
        var item = state.pendingApprovals.splice(idx, 1)[0];
        renderApprovalQueue();
        if (state.pendingApprovals.length === 0) safeAvatar('onApprovalCleared');
        if (item.source === 'local_ws') {
          sendWs({ type: 'approval_decision', id: cmdId, payloadHash: payloadHash, approved: true });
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

  function panelHttpJson(fullUrl, opts) {
    opts = opts || {};
    if (typeof require === 'function') {
      return new Promise(function (resolve, reject) {
        try {
          var urlMod = require('url');
          var parsedUrl = new urlMod.URL(fullUrl);
          var mod = parsedUrl.protocol === 'https:' ? require('https') : require('http');
          var bodyStr = opts.body !== undefined ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : null;
          var hdrs = Object.assign({}, opts.headers || {});
          if (bodyStr !== null) hdrs['Content-Length'] = Buffer.byteLength(bodyStr);
          var req = mod.request(fullUrl, { method: opts.method || 'GET', headers: hdrs, timeout: 15000 }, function (res) {
            var chunks = [];
            res.on('data', function (c) { chunks.push(c); });
            res.on('end', function () {
              var txt = Buffer.concat(chunks).toString('utf8');
              var json = {};
              try { json = txt ? JSON.parse(txt) : {}; } catch (_e) {}
              resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: json });
            });
          });
          req.on('timeout', function () { req.destroy(new Error('Request timed out')); });
          req.on('error', reject);
          if (bodyStr !== null) req.write(bodyStr);
          req.end();
        } catch (err) { reject(err); }
      });
    }
    return fetch(fullUrl, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        return { ok: r.ok, status: r.status, data: d };
      });
    });
  }

  state.pendingChatWaiters = {};
  state.renderedChatReplies = {};
  state.pendingChatCards = {};

  function handleIncomingChatReply(chatMsg) {
    if (!chatMsg || !chatMsg.id) return;
    var card = state.pendingChatCards[chatMsg.id] || null;
    if (chatMsg.status === 'processing') {
      if (card) card.setStepText('در حال آماده‌سازی پاسخ…');
      safeAvatar('onExternalState', 'thinking', 'در حال آماده‌سازی پاسخ…');
      return;
    }
    if (chatMsg.status === 'replied' && chatMsg.reply) {
      if (state.renderedChatReplies[chatMsg.id]) return;
      state.renderedChatReplies[chatMsg.id] = true;
      if (card) {
        card.complete(chatMsg.reply, chatMsg.details || null, false, false, {
          toolSteps: chatMsg.toolSteps || null,
          beforeImage: chatMsg.beforeImage || null,
          afterImage: chatMsg.afterImage || null,
          canUndo: Boolean(chatMsg.canUndo)
        });
        delete state.pendingChatCards[chatMsg.id];
      } else {
        conversation.addMuseNote(chatMsg.reply);
      }
      safeAvatar('onExternalState', 'talking', chatMsg.reply.slice(0, 90));
      if (state.voiceModeOpen && prefs.voiceTts && voiceChat) {
        voiceChat.speakText(chatMsg.reply, prefs.voiceLang === 'auto' ? null : prefs.voiceLang, {
          onStart: function () {
            if (el.voiceModeStatusText) el.voiceModeStatusText.textContent = 'Muse در حال صحبت است…';
          },
          onEnd: function () {
            if (el.voiceModeStatusText) el.voiceModeStatusText.textContent = 'آمادهٔ شنیدن صدای شما…';
            safeAvatar('onIdle');
          }
        });
      }
      if (state.pendingChatWaiters[chatMsg.id]) {
        state.pendingChatWaiters[chatMsg.id](chatMsg);
        delete state.pendingChatWaiters[chatMsg.id];
      }
      composer.setBusy(false);
    } else if (chatMsg.status === 'failed') {
      if (state.renderedChatReplies[chatMsg.id]) return;
      state.renderedChatReplies[chatMsg.id] = true;
      var errText = chatMsg.error || 'پاسخ دستیار با خطا مواجه شد.';
      if (card) {
        card.complete(errText, null, true);
        delete state.pendingChatCards[chatMsg.id];
      } else {
        conversation.addMuseNote(errText, null, true);
      }
      safeAvatar('onError', 'خطا در پاسخ');
      if (state.pendingChatWaiters[chatMsg.id]) {
        state.pendingChatWaiters[chatMsg.id](chatMsg);
        delete state.pendingChatWaiters[chatMsg.id];
      }
      composer.setBusy(false);
    }
  }

  async function forwardFreeformChatToAgent(rawText, meta) {
    meta = meta || {};
    var trimmed = String(rawText || '').trim();
    var relayOnline = state.relayState === 'connected';
    var localOnline = Boolean(state.localWsConnected);

    // Quick local connection-only probe (allow "سلام خوبی؟" to flow to the AI!)
    if (/^(وصلی|وصل هستی|آنلاینی|وضعیت)\s*[؟?]*$/i.test(trimmed)) {
      if (localOnline || relayOnline) {
        conversation.addMuseNote('بله، متصل و آماده هستم (' + (localOnline ? 'لوکال + ' : '') + (relayOnline ? 'رله' : 'فقط لوکال') + ').');
      } else {
        conversation.addMuseNote('هنوز متصل نیستم.', null, false);
      }
      return;
    }

    var cfg = readLocalHomeConfig() || {};
    var token = cfg.panelToken || cfg.token || '';
    var deviceId = cfg.deviceId || 'default';
    var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
    var relayBase = String(cfg.relayUrl || 'https://musemotion-relay.vercel.app').replace(/\/+$/, '');

    if (!localOnline && !relayOnline) {
      safeAvatar('onDisconnected', 'offline');
      conversation.addMuseNote('Bridge محلی و رله هر دو آفلاین هستند؛ اتصال برقرار نشده است.', null, true, { retryText: trimmed });
      return;
    }
    if (!token) return;

    var idemKey = 'chat_idem_' + Date.now() + '_' + Math.random().toString(16).slice(2, 8);
    safeAvatar('onExternalState', 'thinking', 'در انتظار پاسخ…');
    var pendingCard = conversation.createMuseActivityCard('در حال فکر کردن…', { retryText: trimmed });
    composer.setBusy(true);

    try {
      var projSummary = await refreshProjectSummary();
      if (projSummary && projSummary.projectName && typeof conversation.setThread === 'function') {
        conversation.setThread(projSummary.projectName);
      }
      var selectedLayers = (projSummary && Array.isArray(projSummary.selectedLayers)) ? projSummary.selectedLayers : [];
      var targetBase = localOnline ? localBase : relayBase;
      var postUrl = localOnline ? (localBase + '/api/chat/messages') : (relayBase + '/api/chat');

      var attachedFrameMeta = null;
      var attachments = [];
      if (meta.hasFrame) {
        pendingCard.setStepText('در حال گرفتن فریم فعلی…');
        try {
          var fRes = await hostAdapter.executeCommand({ id: 'chat_frame_' + Date.now(), tool: 'capture_current_frame', arguments: {} });
          if (fRes && fRes.status === 'completed' && fRes.data) {
            attachedFrameMeta = { compName: fRes.data.compName || null, time: fRes.data.time || 0, width: fRes.data.width || null, height: fRes.data.height || null };
            if (fRes.data.tempFilePath) {
              try {
                var imgB64 = hostAdapter.readBinaryFileAsBase64(fRes.data.tempFilePath);
                if (imgB64 && imgB64.length < 2.6 * 1024 * 1024) {
                  attachments.push({
                    type: 'image',
                    mimeType: 'image/png',
                    base64: imgB64,
                    compName: attachedFrameMeta.compName,
                    time: attachedFrameMeta.time,
                    width: attachedFrameMeta.width,
                    height: attachedFrameMeta.height
                  });
                }
              } catch (_rb) {}
              try { hostAdapter.deleteTempFile(fRes.data.tempFilePath); } catch (_df) {}
            }
          }
        } catch (_fe) {}
        pendingCard.setStepText('در حال ارسال پیام…');
      }

      var res = await panelHttpJson(postUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token,
          'X-MuseMotion-Device': deviceId,
          'Idempotency-Key': idemKey
        },
        body: {
          text: trimmed,
          mode: meta.mode || state.chatMode || 'chat',
          voice: meta.isVoice ? { isVoice: true, durationSec: meta.durationSec || 0, engine: meta.engine || null } : null,
          attachments: attachments,
          idempotencyKey: idemKey,
          compContext: {
            project: projSummary || null,
            attachedFrame: attachedFrameMeta,
            aeVersion: hostMeta.aeVersion,
            platform: hostMeta.platform
          },
          selectedLayers: selectedLayers
        }
      });
      var data = res.data || {};
      if (!res.ok || !data.message) {
        safeAvatar('onError', 'خطا در ارسال پیام');
        pendingCard.complete('ارسال پیام به صف چت ناموفق بود (' + res.status + ').', null, true);
        composer.setBusy(false);
        return;
      }

      var msgId = data.message.id;
      state.pendingChatCards[msgId] = pendingCard;
      pendingCard.setStepText(data.agentListening ? 'منتظر پاسخ دستیار…' : 'در صف چت ثبت شد…');

      if (data.message.status === 'replied' && data.message.reply) {
        handleIncomingChatReply(data.message);
        return;
      }

      // Live wait resolved immediately by WS `chat_reply` push, with HTTP polling fallback
      await new Promise(function (resolve) {
        state.pendingChatWaiters[msgId] = resolve;
        var deadline = Date.now() + 90000;
        var pollTimer = setInterval(async function () {
          if (!state.pendingChatWaiters[msgId]) {
            clearInterval(pollTimer);
            return;
          }
          if (state.emergencyStopped || Date.now() >= deadline) {
            clearInterval(pollTimer);
            delete state.pendingChatWaiters[msgId];
            if (state.pendingChatCards[msgId]) {
              state.pendingChatCards[msgId].complete('زمان انتظار پاسخ تمام شد؛ اگر کلاینت MCP متصل شود پاسخ دوباره قابل دریافت است.', null, true);
              delete state.pendingChatCards[msgId];
            }
            resolve(null);
            return;
          }
          try {
            var pollUrl = localOnline
              ? (targetBase + '/api/chat/messages?id=' + encodeURIComponent(msgId))
              : (targetBase + '/api/chat?id=' + encodeURIComponent(msgId));
            var pr = await panelHttpJson(pollUrl, {
              headers: { 'Authorization': 'Bearer ' + token, 'X-MuseMotion-Device': deviceId }
            });
            if (pr.ok && pr.data && pr.data.message) {
              var m = pr.data.message;
              if (m.status === 'replied' || m.status === 'completed' || m.status === 'failed') {
                m.status = m.status === 'completed' ? 'replied' : m.status;
                handleIncomingChatReply(m);
                clearInterval(pollTimer);
              }
            }
          } catch (_e) {}
        }, 1800);
      });
    } catch (_err) {
      pendingCard.complete('خطای ارتباطی هنگام ارسال پیام رخ داد.', null, true);
      safeAvatar('onIdle');
    } finally {
      composer.setBusy(false);
    }
  }

  async function handleComposerSubmit(rawText, parsedCmd, meta) {
    meta = meta || {};
    var useFrame = Boolean(state.attachFramePending);
    if (useFrame) {
      state.attachFramePending = false;
      if (el.composerFrameBadge) el.composerFrameBadge.classList.add('hidden');
      if (el.btnAttachFrame) el.btnAttachFrame.classList.remove('is-active');
    }
    var userMeta = Object.assign({}, meta, { hasFrame: useFrame });
    conversation.addUserMessage(rawText, userMeta);

    if (state.emergencyStopped) {
      conversation.addMuseNote('توقف اضطراری فعال است؛ ابتدا «ادامه کار» را بزنید.', null, true);
      return;
    }

    if (!parsedCmd || parsedCmd.unknownIntent || useFrame) {
      await forwardFreeformChatToAgent(rawText, userMeta);
      return;
    }

    var cmdId = 'local_' + Date.now();
    var cmd = {
      id: cmdId,
      tool: parsedCmd.tool,
      arguments: parsedCmd.arguments || {}
    };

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
      if (cmd.tool === 'get_avatar_state') {
        var smState = avatar.stateMachine.getState();
        var domSnap = avatar.view ? avatar.view.getVisibleSnapshot() : {
          domState: el.shell ? el.shell.getAttribute('data-avatar-state') : smState.state,
          domPack: el.shell ? el.shell.getAttribute('data-avatar-pack') : 'default',
          domMessage: el.shell ? el.shell.getAttribute('data-avatar-message') : smState.message
        };
        return {
          id: cmd.id,
          status: 'completed',
          summary: 'وضعیت زندهٔ آواتار خوانده شد.',
          changed: 0,
          skipped: 0,
          warnings: [],
          details: [],
          data: {
            avatar: smState,
            visibleDom: domSnap,
            synchronized: domSnap.domState === smState.state,
            settings: avatar.settingsStore.getAll()
          }
        };
      }
      if (cmd.tool === 'set_avatar_state') {
        var r = avatar.eventBridge.handleExternalAvatarEvent({
          state: args.state, message: args.message, progress: args.progress, durationMs: args.durationMs, priority: args.priority, force: true
        });
        if (avatar.view) await avatar.view.renderState(avatar.stateMachine.getState());
        return {
          id: cmd.id,
          status: r.ok ? 'completed' : 'failed',
          summary: r.ok ? 'حالت آواتار به‌روز شد.' : ('حالت نامعتبر: ' + r.reason),
          changed: r.ok ? 1 : 0,
          skipped: 0,
          warnings: [],
          details: [],
          data: {
            avatar: r.state,
            visibleDom: avatar.view ? avatar.view.getVisibleSnapshot() : null
          }
        };
      }
      if (cmd.tool === 'set_avatar_message') {
        var mr = avatar.eventBridge.handleExternalAvatarEvent({ state: 'talking', message: args.message, durationMs: args.durationMs || 3500, force: true });
        if (avatar.view) await avatar.view.renderState(avatar.stateMachine.getState());
        return {
          id: cmd.id, status: 'completed', summary: 'پیام آواتار نمایش داده شد.', changed: 1, skipped: 0, warnings: [], details: [],
          data: { avatar: mr.state, visibleDom: avatar.view ? avatar.view.getVisibleSnapshot() : null }
        };
      }
      if (cmd.tool === 'play_avatar_reaction') {
        var rr = avatar.eventBridge.handleExternalAvatarEvent({ state: args.reaction, message: args.message, durationMs: args.durationMs || 2600, force: true });
        if (avatar.view) await avatar.view.renderState(avatar.stateMachine.getState());
        return {
          id: cmd.id, status: 'completed', summary: 'واکنش آواتار اجرا شد.', changed: 1, skipped: 0, warnings: [], details: [],
          data: { avatar: rr.state, visibleDom: avatar.view ? avatar.view.getVisibleSnapshot() : null }
        };
      }
      if (cmd.tool === 'set_avatar_pack') {
        avatar.settingsStore.update({ packId: args.packId });
        var lRes = avatar.assetLoader ? await avatar.assetLoader.loadPack(args.packId) : { ok: false, error: 'Asset loader unavailable.' };
        if (avatar.view) await avatar.view.renderState(avatar.stateMachine.getState());
        return {
          id: cmd.id,
          status: lRes.ok ? 'completed' : 'failed',
          summary: lRes.ok ? 'پک آواتار تغییر کرد.' : (lRes.error || 'پک پیدا نشد.'),
          changed: lRes.ok ? 1 : 0,
          skipped: 0,
          warnings: [],
          details: [],
          data: { packId: args.packId, visibleDom: avatar.view ? avatar.view.getVisibleSnapshot() : null }
        };
      }
      if (cmd.tool === 'show_plan_in_panel') {
        var stepsText = Array.isArray(args.steps) ? args.steps.map(function (s, idx) { return (idx + 1) + '. ' + s; }).join('\n') : '';
        conversation.addMuseNote('برنامهٔ پیشنهادی: ' + (args.title || '') + (stepsText ? '\n' + stepsText : ''));
        safeAvatar('onExternalState', 'thinking', args.title || 'در حال بررسی برنامه…');
        return { id: cmd.id, status: 'completed', summary: 'برنامه در پنل نمایش داده شد.', changed: 1, skipped: 0, warnings: [], details: [] };
      }
      if (cmd.tool === 'show_progress') {
        var pMsg = String(args.message || '') + (args.progress !== undefined ? ' (' + Math.round(Number(args.progress)) + '%)' : '');
        safeAvatar('onExternalState', args.state || 'working', pMsg);
        return { id: cmd.id, status: 'completed', summary: pMsg, changed: 1, skipped: 0, warnings: [], details: [] };
      }
      if (cmd.tool === 'request_user_approval') {
        var diffList = Array.isArray(args.changes) ? args.changes.join('\n• ') : '';
        var approved = await requestManualApproval(
          { id: cmd.id, tool: 'agent_plan_step', arguments: args },
          { summary: (args.title ? args.title + ': ' : '') + (args.summary || '') + (diffList ? '\n• ' + diffList : '') }
        );
        return { id: cmd.id, status: 'completed', summary: approved ? 'کاربر تأیید کرد.' : 'کاربر رد کرد.', changed: approved ? 1 : 0, skipped: approved ? 0 : 1, warnings: [], details: [], data: { approved: approved } };
      }
      if (cmd.tool === 'notify_user') {
        conversation.addMuseNote(String(args.message || ''), null, args.tone === 'error');
        return { id: cmd.id, status: 'completed', summary: 'پیام نمایش داده شد.', changed: 1, skipped: 0, warnings: [], details: [] };
      }
      return { id: cmd.id, status: 'failed', summary: 'ابزار آواتار ناشناخته است.', changed: 0, skipped: 0, warnings: [], details: [], error: { code: 'UNSUPPORTED_AVATAR_TOOL', message: 'Unknown tool' } };
    } catch (err) {
      return { id: cmd.id, status: 'failed', summary: err.message, changed: 0, skipped: 0, warnings: [], details: [], error: { code: 'AVATAR_ERROR', message: err.message } };
    }
  }

  // Expose live avatar command handler for automated verification & DOM inspection
  window.__MuseAvatarController = {
    handleAvatarToolCommand: handleAvatarToolCommand,
    getAvatarState: function () { return avatar.stateMachine.getState(); },
    getVisibleSnapshot: function () { return avatar.view ? avatar.view.getVisibleSnapshot() : null; }
  };

  var localCfg = readLocalHomeConfig() || {};
  var relayConnector = window.MuseMotionRelayConnector.create({
    relayUrl: localCfg.relayUrl || window.MuseMotionRelayConnector.DEFAULT_RELAY_URL,
    token: localCfg.relayToken || localCfg.token || '',
    deviceId: localCfg.deviceId || 'default',
    getAccessLevel: function () { return state.accessLevel; },
    getRequireBroadApproval: function () { return Boolean(prefs.requireBroadApproval); },
    getHostMeta: function () { return hostMeta; },
    isDelegatedToLocalBridge: function () { return state.localWsConnected && state.relayHandledByBridge; },
    isStoppedOrPaused: function () { return state.emergencyStopped || state.paused; },
    onExecuteAe: function (cmd) { return executeAeCommandWithUi(cmd); },
    onExecuteAvatar: handleAvatarToolCommand,
    onApprovalNeeded: function (cmd) { return requestManualApproval(cmd, null); },
    onRemoteControlSync: function (ctrl) {
      if (ctrl && ctrl.emergencyStopped && !state.emergencyStopped) {
        activateEmergencyStop('توقف اضطراری از طریق رله فعال شد.');
      }
    },
    onStatusChange: function (info) {
      var prev = state.relayState;
      state.relayState = info.state;
      updateConnectionUi();
      if (info.state === 'connected' && prev !== 'connected') {
        safeAvatar('onConnected');
      } else if (info.state === 'reconnecting' && prev !== 'reconnecting') {
        safeAvatar('onConnecting', true);
      } else if (info.state === 'offline') {
        safeAvatar('onDisconnected', info.error || 'offline');
      }
    },
    onLog: safeLog
  });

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
          state.companionConnected = Boolean(msg.companionConnected);
          state.reconnectAttempt = 0;
          if (msg.accessMode || msg.accessLevel) state.accessLevel = normalizeMode(msg.accessMode || msg.accessLevel);
          state.fullAccessExpiresAt = msg.fullAccessExpiresAt || null;
          if (Array.isArray(msg.allowedApps)) state.allowedApps = msg.allowedApps;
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

        if (msg.type === 'chat_reply' && msg.message) {
          handleIncomingChatReply(msg.message);
          return;
        }

        if (msg.type === 'state_update' || msg.type === 'control_state') {
          if (msg.accessMode || msg.accessLevel) state.accessLevel = normalizeMode(msg.accessMode || msg.accessLevel);
          if (msg.fullAccessExpiresAt !== undefined) state.fullAccessExpiresAt = msg.fullAccessExpiresAt;
          if (Array.isArray(msg.allowedApps)) state.allowedApps = msg.allowedApps;
          if (typeof msg.companionConnected === 'boolean') state.companionConnected = msg.companionConnected;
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

        if (msg.type === 'companion_event' && msg.event === 'user_interrupted') {
          state.paused = true;
          avatar.eventBridge.handleExternalAvatarEvent({ state: 'paused', message: msg.messageFa || 'کنترل به دست شما برگشت؛ مکث کردم.', force: true });
          conversation.addMuseNote(msg.messageFa || 'شما کنترل ماوس یا کیبورد را به دست گرفتید؛ Muse مکث کرد.');
          updateConnectionUi();
          return;
        }

        if (msg.type === 'companion_avatar_sync' && msg.state) {
          avatar.eventBridge.handleExternalAvatarEvent({ state: msg.state, message: msg.message || '', force: true });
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
        if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
        var delay = Math.min(3000 * Math.pow(2, Math.min(state.reconnectAttempt, 4)), 30000);
        state.reconnectAttempt += 1;
        state.reconnectTimer = setTimeout(connectLocalWsIfAvailable, delay);
      };
    } catch (_err) {}
  }

  function applyAccessModeChange(nextMode, sessionDurationMs) {
    var norm = normalizeMode(nextMode);
    if (norm === 'full_access' && !sessionDurationMs) {
      state.pendingFullAccessReturnMode = state.accessLevel;
      el.fullAccessDialog.classList.remove('hidden');
      return;
    }
    state.accessLevel = norm;
    prefs.accessLevel = norm;
    if (norm === 'full_access') {
      var dur = Number(sessionDurationMs || 1800000);
      state.fullAccessExpiresAt = new Date(Date.now() + dur).toISOString();
      conversation.addMuseNote('حالت دسترسی کامل فقط برای After Effects به‌مدت ' + Math.round(dur / 60000) + ' دقیقه فعال شد. هر زمان با دکمه توقف یا حرکت ماوس کنترل فوراً آزاد می‌شود.');
    } else {
      state.fullAccessExpiresAt = null;
    }
    savePrefs();
    sendWs({
      type: 'control',
      action: 'set_access_level',
      accessLevel: state.accessLevel,
      sessionDurationMs: sessionDurationMs
    });
    relayConnector.sendHeartbeat();
    updateConnectionUi();
  }

  function revokeFullAccess(note) {
    state.accessLevel = 'observe_only';
    state.fullAccessExpiresAt = null;
    prefs.accessLevel = 'observe_only';
    savePrefs();
    sendWs({ type: 'control', action: 'revoke_full_access', accessLevel: 'observe_only' });
    relayConnector.sendHeartbeat();
    updateConnectionUi();
    conversation.addMuseNote(note || 'دسترسی کامل لغو شد و به حالت «فقط مشاهده» برگشتیم.');
  }

  function activateEmergencyStop(customNote) {
    state.emergencyStopped = true;
    state.paused = true;
    if (state.accessLevel === 'full_access' || state.accessLevel === 'guided_computer_use') {
      state.accessLevel = 'observe_only';
      state.fullAccessExpiresAt = null;
    }
    safeAvatar('onEmergencyStop', true);
    sendWs({ type: 'control', action: 'emergency_stop' });
    updateConnectionUi();
    conversation.addMuseNote(customNote || 'توقف اضطراری فعال شد؛ عملیات متوقف شد و کنترل ماوس/کیبورد آزاد شد.');
  }

  function clearEmergencyStop() {
    state.emergencyStopped = false;
    state.paused = false;
    safeAvatar('onEmergencyStop', false);
    sendWs({ type: 'control', action: 'clear_emergency_stop' });
    updateConnectionUi();
  }

  function togglePauseResume() {
    if (state.emergencyStopped) return;
    if (state.paused) {
      state.paused = false;
      sendWs({ type: 'control', action: 'resume' });
      avatar.eventBridge.handleExternalAvatarEvent({ state: 'listening', message: 'کنار پروژه‌ات هستم', force: true });
    } else {
      state.paused = true;
      sendWs({ type: 'control', action: 'pause' });
      avatar.eventBridge.handleExternalAvatarEvent({ state: 'paused', message: 'مکث کردم؛ کنترل دست شماست.', force: true });
    }
    updateConnectionUi();
  }

  // Global Panel Hotkey for Emergency Stop: Ctrl+Shift+Escape or Cmd+Shift+Escape
  window.addEventListener('keydown', function (ev) {
    if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key === 'Escape') {
      ev.preventDefault();
      activateEmergencyStop('توقف اضطراری با کلید میانبر فعال شد.');
    }
  });

  // Bindings
  el.btnQuickStop.addEventListener('click', function () { activateEmergencyStop(); });
  el.btnPauseResume.addEventListener('click', togglePauseResume);
  el.btnRevokeFullAccess.addEventListener('click', function () { revokeFullAccess(); });
  el.inlineAccessMode.addEventListener('change', function () { applyAccessModeChange(el.inlineAccessMode.value); });
  el.accessLevelSelect.addEventListener('change', function () { applyAccessModeChange(el.accessLevelSelect.value); });

  el.btnConfirmFullAccess.addEventListener('click', function () {
    el.fullAccessDialog.classList.add('hidden');
    var durMs = Number(el.fullAccessDurationSelect.value || 1800000);
    applyAccessModeChange('full_access', durMs);
  });
  el.btnCancelFullAccess.addEventListener('click', function () {
    el.fullAccessDialog.classList.add('hidden');
    state.accessLevel = state.pendingFullAccessReturnMode || 'api_edit';
    updateConnectionUi();
  });

  el.btnOpenSettings.addEventListener('click', function () {
    updateConnectionUi();
    el.settingsBackdrop.classList.remove('hidden');
  });

  if (el.btnCopyDiagnostics) {
    el.btnCopyDiagnostics.addEventListener('click', function () {
      var cfg = readLocalHomeConfig() || {};
      var report = {
        relayUrl: String(cfg.relayUrl || 'https://musemotion-relay.vercel.app'),
        authConfigured: Boolean(cfg.panelToken || cfg.token),
        relayState: state.relayState,
        bridgeConnected: Boolean(state.localWsConnected),
        companionConnected: Boolean(state.companionConnected),
        accessMode: state.accessLevel,
        paused: Boolean(state.paused),
        emergencyStopped: Boolean(state.emergencyStopped),
        lastHeartbeatAt: el.settingsLastHeartbeat ? el.settingsLastHeartbeat.textContent : null,
        lastCommandAt: state.lastSuccessCommandAt || null,
        lastError: state.lastSafeError || null,
        aeVersion: hostMeta.aeVersion || null,
        platform: hostMeta.platform || null
      };
      var text = JSON.stringify(report, null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(function () {});
      }
      conversation.addMuseNote('گزارش عیب‌یابی بدون هیچ توکن یا مسیر محرمانه‌ای کپی شد.');
    });
  }

  function copyTextPlain(val) {
    var clean = String(val || '').trim();
    if (!clean) return false;
    if (typeof require === 'function' && process.platform === 'win32') {
      try {
        require('child_process').execFileSync('clip.exe', [], { input: Buffer.from(clean, 'utf16le') });
        return true;
      } catch (_e) {}
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(clean).catch(function () {});
      return true;
    }
    return false;
  }

  function readLocalHarnessPrompt(harnessId) {
    var id = harnessId || 'antigravity';
    try {
      if (typeof require === 'function') {
        var fs = require('fs');
        var path = require('path');
        var os = require('os');
        var promptsPath = path.join(os.homedir(), '.musemotion', 'local-connect-prompts.json');
        if (fs.existsSync(promptsPath)) {
          var parsed = JSON.parse(fs.readFileSync(promptsPath, 'utf8'));
          if (parsed && parsed.harnesses && parsed.harnesses[id] && parsed.harnesses[id].promptFa) {
            return parsed.harnesses[id].promptFa;
          }
        }
      }
    } catch (_e) {}

    if (id === 'claude_code') {
      return 'سرور لوکال MCP پروژهٔ MuseMotion for After Effects را با دستور `claude mcp add musemotion -- node "<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"` اضافه کن. هیچ توکنی را از `~/.musemotion/config.json` نخوان و چاپ نکن؛ سپس `get_bridge_status` و `get_project_info({})` را تست کن و نتیجه را به فارسی گزارش بده.';
    }
    if (id === 'codex') {
      return 'سرور لوکال MCP پروژهٔ MuseMotion for After Effects را با دستور `codex mcp add musemotion -- node "<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"` (یا در `~/.codex/config.toml`) اضافه کن. هیچ توکنی را از `~/.musemotion/config.json` نخوان و چاپ نکن؛ سپس `get_bridge_status` و `get_project_info({})` را تست کن و نتیجه را به فارسی گزارش بده.';
    }
    return 'سرور لوکال MCP پروژهٔ MuseMotion for After Effects را در `~/.gemini/antigravity/mcp_config.json` زیر `mcpServers.musemotion` با `command: "node"` و `args: ["<PATH_TO_MUSEMOTION>/mcp-server/src/cli.js"]` اضافه کن (بدون پاک کردن سرورهای قبلی). هیچ توکنی را از `~/.musemotion/config.json` نخوان و چاپ نکن؛ سپس `get_bridge_status`، منبع `musemotion://status` و `get_project_info({})` را تست کن و نتیجه را به فارسی گزارش بده.';
  }

  if (el.btnCopyLocalHarnessPrompt) {
    el.btnCopyLocalHarnessPrompt.addEventListener('click', function () {
      var id = el.localHarnessSelect ? el.localHarnessSelect.value : 'antigravity';
      var promptText = readLocalHarnessPrompt(id);
      copyTextPlain(promptText);
      el.btnCopyLocalHarnessPrompt.textContent = 'کپی شد ✓';
      if (el.localHarnessHint) {
        el.localHarnessHint.textContent = 'پرامپت اتصال لوکال بدون هیچ توکنی کپی شد؛ در هارنس خود Paste کنید.';
      }
      setTimeout(function () { el.btnCopyLocalHarnessPrompt.textContent = 'کپی پرامپت اتصال لوکال'; }, 2000);
    });
  }

  if (el.btnCopyOneTimeToken) {
    el.btnCopyOneTimeToken.addEventListener('click', function () {
      var val = el.tokenOneTimeValue ? String(el.tokenOneTimeValue.textContent || '').trim() : '';
      if (!val) return;
      if (typeof require === 'function' && process.platform === 'win32') {
        try {
          require('child_process').execFileSync('clip.exe', [], { input: val });
        } catch (_e) {}
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).catch(function () {});
      }
      el.btnCopyOneTimeToken.textContent = 'کپی شد ✓';
      setTimeout(function () { el.btnCopyOneTimeToken.textContent = 'کپی فقط توکن'; }, 2000);
    });
  }

  if (el.btnVerifyCopiedToken) {
    el.btnVerifyCopiedToken.addEventListener('click', async function () {
      var candidate = el.verifyCopiedTokenInput ? String(el.verifyCopiedTokenInput.value || '').trim() : '';
      if (!candidate) {
        if (el.verifyCopiedTokenResult) el.verifyCopiedTokenResult.textContent = 'لطفاً توکن کپی‌شده را وارد کنید.';
        return;
      }
      var cfg = readLocalHomeConfig() || {};
      var relayUrl = String(cfg.relayUrl || 'https://musemotion-relay.vercel.app').replace(/\/+$/, '');
      if (el.verifyCopiedTokenResult) el.verifyCopiedTokenResult.textContent = 'در حال بررسی…';
      try {
        var r1 = await panelHttpJson(relayUrl + '/api/status', {
          method: 'GET',
          headers: { 'Authorization': 'Bearer ' + candidate, 'X-MuseMotion-Device': cfg.deviceId || 'default' }
        });
        var r2 = await panelHttpJson(relayUrl + '/api/status', {
          method: 'GET',
          headers: { 'X-MuseMotion-Token': candidate, 'X-MuseMotion-Device': cfg.deviceId || 'default' }
        });
        if (el.verifyCopiedTokenInput) el.verifyCopiedTokenInput.value = '';
        if (r1.ok && r2.ok) {
          var tid = (r1.data && r1.data.auth && r1.data.auth.tokenId) || 'verified';
          state.lastTokenId = tid;
          updateConnectionUi();
          if (el.verifyCopiedTokenResult) el.verifyCopiedTokenResult.textContent = 'معتبر و آمادهٔ اتصال ✓ (Bearer: 200 | X-Token: 200 | ' + tid + ')';
        } else {
          if (el.verifyCopiedTokenResult) el.verifyCopiedTokenResult.textContent = 'نامعتبر یا منقضی‌شده ✗ (Bearer: ' + r1.status + ' | X-Token: ' + r2.status + ')';
        }
      } catch (_err) {
        if (el.verifyCopiedTokenInput) el.verifyCopiedTokenInput.value = '';
        if (el.verifyCopiedTokenResult) el.verifyCopiedTokenResult.textContent = 'خطا در اتصال به رله هنگام بررسی توکن.';
      }
    });
  }

  if (el.btnRotateAgentToken) {
    el.btnRotateAgentToken.addEventListener('click', async function () {
      var cfg = readLocalHomeConfig() || {};
      var relayUrl = String(cfg.relayUrl || 'https://musemotion-relay.vercel.app').replace(/\/+$/, '');
      var tok = cfg.ownerToken || cfg.panelToken || cfg.token || '';
      if (!tok) {
        conversation.addMuseNote('توکن مدیریتی پنل تنظیم نشده است.', null, true);
        return;
      }
      if (el.tokenOneTimeBox) el.tokenOneTimeBox.classList.add('hidden');
      if (el.tokenOneTimeValue) el.tokenOneTimeValue.textContent = '';
      el.btnRotateAgentToken.disabled = true;
      el.btnRotateAgentToken.textContent = 'در حال ثبت و تأیید در رله…';
      try {
        var r = await panelHttpJson(relayUrl + '/api/tokens', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + tok,
            'X-MuseMotion-Device': cfg.deviceId || 'default'
          },
          body: { action: 'rotate', label: 'External AI Agent' }
        });
        var d = r.data || {};
        if (!r.ok || !d.token || !d.verifiedActive) {
          conversation.addMuseNote('ثبت توکن در رله ناموفق بود (' + r.status + '): ' + ((d.error && d.error.message) || 'خطای سرور'), null, true);
          return;
        }
        // Atomic client verification: prove GET /api/status returns 200 with this exact token before showing it
        var verifyRes = await panelHttpJson(relayUrl + '/api/status', {
          method: 'GET',
          headers: {
            'Authorization': 'Bearer ' + d.token,
            'X-MuseMotion-Device': cfg.deviceId || 'default'
          }
        });
        if (!verifyRes.ok) {
          conversation.addMuseNote('توکن ساخته شد اما احراز هویت رله با خطا (' + verifyRes.status + ') مواجه شد؛ توکن نمایش داده نشد.', null, true);
          return;
        }
        state.lastTokenId = d.metadata && d.metadata.id ? d.metadata.id : (verifyRes.data && verifyRes.data.auth && verifyRes.data.auth.tokenId) || 'verified';
        state.relayVersion = (verifyRes.data && verifyRes.data.relayVersion) || '2.0.0';
        state.deploymentId = (verifyRes.data && verifyRes.data.deploymentId) || 'local';
        state.environment = (verifyRes.data && verifyRes.data.environment) || 'production';
        state.redisNamespace = (verifyRes.data && verifyRes.data.redisNamespace) || 'mm:';
        state.tokenCreatedAt = (d.metadata && d.metadata.createdAt) || new Date().toISOString();
        state.tokenVerifiedAt = new Date().toISOString();
        if (verifyRes.data && verifyRes.data.lastTokenLifecycle) {
          state.lastTokenLifecycle = (verifyRes.data.lastTokenLifecycle.reason || 'updated') + ' @ ' + (verifyRes.data.lastTokenLifecycle.ts || '');
        }
        updateConnectionUi();
        if (el.tokenOneTimeBox && el.tokenOneTimeValue) {
          el.tokenOneTimeValue.textContent = d.token;
          el.tokenOneTimeBox.classList.remove('hidden');
        }
      } catch (e) {
        conversation.addMuseNote('خطا در ارتباط با رله برای ساخت توکن: ' + (e && e.message ? e.message : 'network error'), null, true);
      } finally {
        el.btnRotateAgentToken.disabled = false;
        el.btnRotateAgentToken.textContent = 'ساخت / چرخش توکن ایجنت';
      }
    });
  }
  el.btnCloseSettings.addEventListener('click', function () { el.settingsBackdrop.classList.add('hidden'); });
  el.settingsBackdrop.addEventListener('click', function (ev) {
    if (ev.target === el.settingsBackdrop) el.settingsBackdrop.classList.add('hidden');
  });

  el.selThemeMode.value = prefs.theme || 'light';
  el.accessLevelSelect.value = state.accessLevel;
  el.inlineAccessMode.value = state.accessLevel;
  el.chkRequireBroadApproval.checked = Boolean(prefs.requireBroadApproval);
  el.chkDefaultDryRun.checked = Boolean(prefs.defaultDryRun);

  el.selThemeMode.addEventListener('change', function () {
    prefs.theme = el.selThemeMode.value;
    savePrefs();
    applyTheme(prefs.theme);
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

  state.fullAccessCountdownTimer = setInterval(updateFullAccessBanner, 1000);

  window.addEventListener('beforeunload', function () {
    if (state.fullAccessCountdownTimer) clearInterval(state.fullAccessCountdownTimer);
    relayConnector.stop('panel_closed');
  });

  // === Studio Modes, Slash Menu, Frame Attach, Theme & Voice Chat ===
  function formatVoiceSec(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var mm = String(Math.floor(s / 60)).padStart(2, '0');
    var ss = String(s % 60).padStart(2, '0');
    return mm + ':' + ss;
  }

  function updateWaveBars(container, level) {
    if (!container) return;
    var bars = container.children;
    for (var i = 0; i < bars.length; i++) {
      var centerDist = Math.abs(i - (bars.length - 1) / 2);
      var factor = Math.max(0.28, 1 - centerDist * 0.16);
      var jitter = 0.72 + Math.sin(Date.now() * 0.015 + i * 1.1) * 0.28;
      var h = Math.round(5 + level * 22 * factor * jitter);
      bars[i].style.height = Math.max(4, Math.min(28, h)) + 'px';
    }
  }

  function selectChatMode(modeId) {
    var def = composer.setMode(modeId);
    state.chatMode = def.id;
    prefs.chatMode = def.id;
    savePrefs();
    if (el.chatModesBar) {
      var chips = el.chatModesBar.querySelectorAll('.muse-mode-chip');
      for (var i = 0; i < chips.length; i++) {
        var active = chips[i].getAttribute('data-mode') === def.id;
        chips[i].classList.toggle('is-active', active);
        chips[i].setAttribute('aria-selected', active ? 'true' : 'false');
      }
    }
    safeAvatar('onExternalState', 'listening', def.avatarHint);
  }

  function toggleVoiceMode(open) {
    state.voiceModeOpen = Boolean(open);
    if (el.voiceModeCard) el.voiceModeCard.classList.toggle('hidden', !state.voiceModeOpen);
    if (el.btnVoiceMode) el.btnVoiceMode.classList.toggle('is-active', state.voiceModeOpen);
    if (!state.voiceModeOpen && voiceChat) {
      if (voiceChat.isRecording()) voiceChat.cancel();
      voiceChat.stopSpeaking();
    }
    if (state.voiceModeOpen && el.scrollArea) {
      el.scrollArea.scrollTop = 0;
    }
  }

  async function refreshVoiceSttStatus() {
    if (!el.diagVoiceSttStatus) return;
    var cfg = readLocalHomeConfig() || {};
    var token = cfg.panelToken || cfg.token || '';
    if (!token) {
      el.diagVoiceSttStatus.textContent = 'تنظیم نشده';
      return;
    }
    var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
    try {
      var r = await panelHttpJson(localBase + '/api/voice/status', {
        headers: { Authorization: 'Bearer ' + token }
      });
      if (r.ok && r.data) {
        if (r.data.engine === 'whisper_api') el.diagVoiceSttStatus.textContent = 'آماده (Whisper API)';
        else if (r.data.engine === 'whisper_local') el.diagVoiceSttStatus.textContent = 'آماده (Whisper محلی)';
        else el.diagVoiceSttStatus.textContent = 'فقط مرورگر (برای CEP، voice.stt را تنظیم کنید)';
      } else {
        el.diagVoiceSttStatus.textContent = 'در دسترس نیست';
      }
    } catch (_e) {
      el.diagVoiceSttStatus.textContent = 'Bridge محلی آفلاین';
    }
  }

  if (window.MuseUIVoiceChat) {
    voiceChat = window.MuseUIVoiceChat.create({
      getLang: function () { return prefs.voiceLang || 'fa-IR'; },
      getVadEnabled: function () { return prefs.voiceVad !== false; },
      transcribeAudio: async function (payload) {
        var cfg = readLocalHomeConfig() || {};
        var token = cfg.panelToken || cfg.token || '';
        var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
        var r = await panelHttpJson(localBase + '/api/voice/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: payload
        });
        return r.data || { ok: false, error: { message: 'پاسخ نامعتبر از Bridge' } };
      },
      synthesizeSpeech: async function (payload) {
        var cfg = readLocalHomeConfig() || {};
        var token = cfg.panelToken || cfg.token || '';
        var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
        var r = await panelHttpJson(localBase + '/api/voice/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: payload
        });
        return r.data || { ok: false };
      },
      onStateChange: function (vState) {
        var isRec = vState === 'recording';
        var isTr = vState === 'transcribing';
        if (el.shell) el.shell.classList.toggle('is-voice-recording', isRec);
        if (el.btnMicDictate) el.btnMicDictate.classList.toggle('is-recording', isRec);
        if (el.btnVoiceOrb) el.btnVoiceOrb.classList.toggle('is-recording', isRec);
        if (el.voiceRecBar) el.voiceRecBar.classList.toggle('hidden', !(isRec || isTr));
        if (el.voiceRecStatus) el.voiceRecStatus.textContent = isTr ? 'در حال تبدیل صدا…' : 'در حال شنیدن…';
        if (el.btnVoiceDone) el.btnVoiceDone.disabled = isTr;
        if (el.voiceModeStatusText) {
          el.voiceModeStatusText.textContent = isRec ? 'در حال شنیدن صدای شما…' : (isTr ? 'در حال تبدیل صدا به متن…' : 'آمادهٔ شنیدن صدای شما…');
        }
        if (isRec) safeAvatar('onExternalState', 'listening', 'در حال گوش دادن…');
        else if (isTr) safeAvatar('onExternalState', 'thinking', 'در حال تبدیل صدا به متن…');
      },
      onLevel: function (level) {
        updateWaveBars(el.voiceInlineWave, level);
        updateWaveBars(el.voiceModeWave, level);
      },
      onTimer: function (sec) {
        var t = formatVoiceSec(sec);
        if (el.voiceRecTimer) el.voiceRecTimer.textContent = t;
        if (el.voiceModeTimer) el.voiceModeTimer.textContent = t;
      },
      onInterim: function (txt) {
        composer.setInputValue(txt);
        if (el.voiceLiveTranscript) el.voiceLiveTranscript.textContent = txt;
      },
      onFinal: function (txt, vMeta) {
        if (el.voiceLiveTranscript) el.voiceLiveTranscript.textContent = txt;
        if (prefs.voiceAutoSend || state.voiceModeOpen) {
          composer.setInputValue('');
          composer.submitText(txt, vMeta);
        } else {
          composer.setInputValue(txt);
          el.composerInput.focus();
        }
      },
      onError: function (msg) {
        if (el.voiceLiveTranscript) el.voiceLiveTranscript.textContent = msg;
        conversation.addMuseNote(msg, null, true);
        safeAvatar('onIdle');
      }
    });
  }

  function toggleVoiceRecording() {
    if (!voiceChat) return;
    if (voiceChat.isRecording()) voiceChat.stopAndFinalize();
    else voiceChat.start();
  }

  if (el.chatModesBar) {
    el.chatModesBar.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-mode]');
      if (!btn) return;
      selectChatMode(btn.getAttribute('data-mode'));
    });
  }
  if (el.btnVoiceMode) el.btnVoiceMode.addEventListener('click', function () { toggleVoiceMode(!state.voiceModeOpen); });
  if (el.btnCloseVoiceMode) el.btnCloseVoiceMode.addEventListener('click', function () { toggleVoiceMode(false); });
  if (el.btnVoiceOrb) el.btnVoiceOrb.addEventListener('click', toggleVoiceRecording);
  if (el.btnMicDictate) el.btnMicDictate.addEventListener('click', toggleVoiceRecording);
  if (el.btnVoiceDone) el.btnVoiceDone.addEventListener('click', function () { if (voiceChat) voiceChat.stopAndFinalize(); });
  if (el.btnVoiceCancel) el.btnVoiceCancel.addEventListener('click', function () { if (voiceChat) voiceChat.cancel(); });
  if (el.btnSlashMenu) el.btnSlashMenu.addEventListener('click', function () { composer.toggleSlashMenu(); });
  if (el.btnAttachFrame) {
    el.btnAttachFrame.addEventListener('click', function () {
      state.attachFramePending = !state.attachFramePending;
      el.btnAttachFrame.classList.toggle('is-active', state.attachFramePending);
      if (el.composerFrameBadge) el.composerFrameBadge.classList.toggle('hidden', !state.attachFramePending);
    });
  }
  if (el.btnClearAttachFrame) {
    el.btnClearAttachFrame.addEventListener('click', function () {
      state.attachFramePending = false;
      if (el.btnAttachFrame) el.btnAttachFrame.classList.remove('is-active');
      if (el.composerFrameBadge) el.composerFrameBadge.classList.add('hidden');
    });
  }
  if (el.btnNewChat) {
    el.btnNewChat.addEventListener('click', function () {
      conversation.clear();
      if (voiceChat) voiceChat.stopSpeaking();
      safeAvatar('onExternalState', 'greeting', 'مکالمهٔ جدید آماده است!');
    });
  }
  if (el.btnQuickTheme) {
    el.btnQuickTheme.addEventListener('click', function () {
      var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      prefs.theme = cur === 'dark' ? 'light' : 'dark';
      savePrefs();
      applyTheme(prefs.theme);
      if (el.selThemeMode) el.selThemeMode.value = prefs.theme;
    });
  }
  if (el.selVoiceLang) {
    el.selVoiceLang.value = prefs.voiceLang || 'fa-IR';
    el.selVoiceLang.addEventListener('change', function () { prefs.voiceLang = el.selVoiceLang.value; savePrefs(); });
  }
  if (el.chkVoiceAutoSend) {
    el.chkVoiceAutoSend.checked = prefs.voiceAutoSend !== false;
    el.chkVoiceAutoSend.addEventListener('change', function () { prefs.voiceAutoSend = el.chkVoiceAutoSend.checked; savePrefs(); });
  }
  if (el.chkVoiceVad) {
    el.chkVoiceVad.checked = prefs.voiceVad !== false;
    el.chkVoiceVad.addEventListener('change', function () { prefs.voiceVad = el.chkVoiceVad.checked; savePrefs(); });
  }
  if (el.chkVoiceTts) {
    el.chkVoiceTts.checked = prefs.voiceTts !== false;
    el.chkVoiceTts.addEventListener('change', function () { prefs.voiceTts = el.chkVoiceTts.checked; savePrefs(); });
  }

  // === Preset & Effect-Chain Library Sheet ===
  async function loadAndRenderPresets() {
    if (!el.presetsList) return;
    while (el.presetsList.firstChild) el.presetsList.removeChild(el.presetsList.firstChild);
    var cfg = readLocalHomeConfig() || {};
    var token = cfg.panelToken || cfg.token || '';
    var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
    try {
      var r = await panelHttpJson(localBase + '/api/presets', { headers: { Authorization: 'Bearer ' + token } });
      var list = (r.ok && r.data && Array.isArray(r.data.presets)) ? r.data.presets : [];
      if (list.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'muse-status-line';
        empty.textContent = 'هنوز پریستی ذخیره نشده است.';
        el.presetsList.appendChild(empty);
        return;
      }
      for (var i = 0; i < list.length; i++) {
        (function (preset) {
          var card = document.createElement('div');
          card.className = 'muse-preset-card';
          var info = document.createElement('div');
          info.className = 'muse-preset-info';
          var nm = document.createElement('div');
          nm.className = 'muse-preset-name';
          nm.textContent = preset.name;
          var ds = document.createElement('div');
          ds.className = 'muse-preset-desc';
          ds.textContent = preset.description || (preset.steps.length + ' مرحله');
          info.appendChild(nm);
          info.appendChild(ds);
          var acts = document.createElement('div');
          acts.className = 'muse-preset-actions';
          var applyBtn = document.createElement('button');
          applyBtn.type = 'button';
          applyBtn.className = 'muse-btn muse-btn-primary muse-btn-sm';
          applyBtn.textContent = 'اعمال';
          applyBtn.addEventListener('click', async function () {
            el.presetsBackdrop.classList.add('hidden');
            for (var si = 0; si < preset.steps.length; si++) {
              var st = preset.steps[si];
              await executeAeCommandWithUi({ id: 'preset_' + Date.now() + '_' + si, tool: st.tool, arguments: st.arguments || {} }, 'اعمال پریست: ' + preset.name);
            }
          });
          acts.appendChild(applyBtn);
          if (!preset.builtin) {
            var delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'muse-btn muse-btn-quiet muse-btn-sm';
            delBtn.textContent = 'حذف';
            delBtn.addEventListener('click', async function () {
              await panelHttpJson(localBase + '/api/presets/' + encodeURIComponent(preset.id), {
                method: 'DELETE', headers: { Authorization: 'Bearer ' + token }
              });
              loadAndRenderPresets();
            });
            acts.appendChild(delBtn);
          }
          card.appendChild(info);
          card.appendChild(acts);
          el.presetsList.appendChild(card);
        })(list[i]);
      }
    } catch (_e) {
      var err = document.createElement('div');
      err.className = 'muse-status-line muse-error-text';
      err.textContent = 'Bridge محلی در دسترس نیست.';
      el.presetsList.appendChild(err);
    }
  }

  if (el.btnOpenPresets && el.presetsBackdrop) {
    el.btnOpenPresets.addEventListener('click', function () {
      el.presetsBackdrop.classList.remove('hidden');
      loadAndRenderPresets();
    });
  }
  if (el.btnClosePresets && el.presetsBackdrop) {
    el.btnClosePresets.addEventListener('click', function () { el.presetsBackdrop.classList.add('hidden'); });
    el.presetsBackdrop.addEventListener('click', function (ev) {
      if (ev.target === el.presetsBackdrop) el.presetsBackdrop.classList.add('hidden');
    });
  }
  if (el.btnSavePreset) {
    el.btnSavePreset.addEventListener('click', async function () {
      var name = el.presetNewName ? el.presetNewName.value.trim() : '';
      var font = el.presetNewFont ? el.presetNewFont.value.trim() : '';
      if (!name || !font) return;
      var cfg = readLocalHomeConfig() || {};
      var token = cfg.panelToken || cfg.token || '';
      var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
      await panelHttpJson(localBase + '/api/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: {
          name: name,
          category: 'type',
          description: 'فونت: ' + font,
          steps: [{ tool: 'set_font', arguments: { scope: 'selected_layers', font: font, dryRun: false } }]
        }
      });
      if (el.presetNewName) el.presetNewName.value = '';
      if (el.presetNewFont) el.presetNewFont.value = '';
      loadAndRenderPresets();
    });
  }

  // === Safe Auto-Update Check & One-Click Apply ===
  async function runUpdateCheck(silent) {
    if (!silent && el.diagUpdateStatus) el.diagUpdateStatus.textContent = 'در حال بررسی…';
    var cfg = readLocalHomeConfig() || {};
    var token = cfg.panelToken || cfg.token || '';
    if (!token) return;
    var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
    try {
      var r = await panelHttpJson(localBase + '/api/update/check', { headers: { Authorization: 'Bearer ' + token } });
      if (r.ok && r.data) {
        var d = r.data;
        if (d.updateAvailable) {
          var label = d.behindCount
            ? ('نسخهٔ جدید موجود است (' + d.behindCount + ' تغییر جدید)')
            : ('نسخهٔ جدید موجود است: ' + (d.latestVersion || d.latestCommit || ''));
          if (el.diagUpdateStatus) el.diagUpdateStatus.textContent = label;
          if (el.updateBanner && el.updateBannerText) {
            el.updateBannerText.textContent = label;
            el.updateBanner.classList.remove('hidden');
          }
        } else {
          if (el.diagUpdateStatus) {
            el.diagUpdateStatus.textContent = d.currentCommit
              ? ('به‌روز است (' + d.currentCommit + ')')
              : ('به‌روز است (' + (d.currentVersion || '0.1.0') + ')');
          }
          if (el.updateBanner) el.updateBanner.classList.add('hidden');
        }
      } else if (!silent && el.diagUpdateStatus) {
        el.diagUpdateStatus.textContent = 'خطا در بررسی';
      }
    } catch (_e) {
      if (!silent && el.diagUpdateStatus) el.diagUpdateStatus.textContent = 'آفلاین';
    }
  }

  async function runUpdateApply() {
    var cfg = readLocalHomeConfig() || {};
    var token = cfg.panelToken || cfg.token || '';
    if (!token) return;
    var localBase = ((cfg.tls && cfg.tls.enabled) ? 'https://' : 'http://') + (cfg.host || '127.0.0.1') + ':' + (cfg.port || 47890);
    if (el.btnApplyUpdate) { el.btnApplyUpdate.disabled = true; el.btnApplyUpdate.textContent = 'در حال آپدیت…'; }
    if (el.btnBannerApplyUpdate) { el.btnBannerApplyUpdate.disabled = true; el.btnBannerApplyUpdate.textContent = 'در حال آپدیت…'; }
    if (el.diagUpdateStatus) el.diagUpdateStatus.textContent = 'در حال دریافت و نصب نسخهٔ جدید…';
    try {
      var r = await panelHttpJson(localBase + '/api/update/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: {}
      });
      if (r.ok && r.data && r.data.ok) {
        if (el.diagUpdateStatus) el.diagUpdateStatus.textContent = r.data.summary || 'آپدیت انجام شد!';
        if (el.updateBanner) el.updateBanner.classList.add('hidden');
        conversation.addMuseNote((r.data.summary || 'نسخه جدید نصب شد.') + ' در حال بارگذاری مجدد پنل…');
        setTimeout(function () { window.location.reload(); }, 1600);
      } else {
        var msg = (r.data && r.data.message) ? r.data.message : 'به‌روزرسانی خودکار ناموفق بود.';
        if (el.diagUpdateStatus) el.diagUpdateStatus.textContent = msg;
        conversation.addMuseNote(msg, null, true);
      }
    } catch (_e) {
      if (el.diagUpdateStatus) el.diagUpdateStatus.textContent = 'خطا در ارتباط با Bridge برای آپدیت';
    } finally {
      if (el.btnApplyUpdate) { el.btnApplyUpdate.disabled = false; el.btnApplyUpdate.textContent = 'آپدیت و نصب خودکار'; }
      if (el.btnBannerApplyUpdate) { el.btnBannerApplyUpdate.disabled = false; el.btnBannerApplyUpdate.textContent = 'آپدیت خودکار'; }
    }
  }

  if (el.chkAutoUpdateCheck) {
    el.chkAutoUpdateCheck.checked = prefs.autoUpdateCheck !== false;
    el.chkAutoUpdateCheck.addEventListener('change', function () { prefs.autoUpdateCheck = el.chkAutoUpdateCheck.checked; savePrefs(); });
  }
  if (el.btnCheckUpdate) el.btnCheckUpdate.addEventListener('click', function () { runUpdateCheck(false); });
  if (el.btnApplyUpdate) el.btnApplyUpdate.addEventListener('click', runUpdateApply);
  if (el.btnBannerApplyUpdate) el.btnBannerApplyUpdate.addEventListener('click', runUpdateApply);

  el.btnOpenSettings.addEventListener('click', function () { refreshVoiceSttStatus(); });

  // Boot Sequence
  applyTheme(prefs.theme);
  selectChatMode(prefs.chatMode || 'chat');
  updateConnectionUi();
  safeAvatar('onPanelInit');
  conversation.restoreHistory();

  setTimeout(function () {
    refreshProjectSummary();
    refreshVoiceSttStatus();
    if (prefs.autoUpdateCheck !== false) runUpdateCheck(true);
    relayConnector.start();
    connectLocalWsIfAvailable();
  }, 120);
})();
