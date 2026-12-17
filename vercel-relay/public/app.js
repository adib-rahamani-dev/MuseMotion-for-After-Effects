(function () {
  'use strict';

  var tokenEl = document.getElementById('tokenInput');
  var deviceEl = document.getElementById('deviceInput');
  var toolEl = document.getElementById('toolSelect');
  var argsEl = document.getElementById('argsInput');
  var outputEl = document.getElementById('outputPre');
  var badgeEl = document.getElementById('bridgeBadge');
  var badgeTextEl = document.getElementById('bridgeBadgeText');
  var noticeEl = document.getElementById('noticeText');

  // Security: clear any legacy token that older builds may have stored in localStorage
  try { localStorage.removeItem('mm_cloud_token'); } catch (_e) {}

  function randomNonce() {
    var bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }

  async function api(path, opts) {
    opts = opts || {};
    var token = tokenEl.value.trim();
    if (!token) {
      throw new Error('لطفاً ابتدا توکن احراز هویت را وارد کنید.');
    }
    var headers = {
      'Accept': 'application/json',
      'X-MuseMotion-Token': token,
      'X-MuseMotion-Device': (deviceEl.value.trim() || 'default'),
      'X-MuseMotion-Client': 'relay-web-console'
    };
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    var res = await fetch(path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'omit',
      cache: 'no-store'
    });
    var data = await res.json();
    return { status: res.status, data: data };
  }

  function renderOutput(obj, notice) {
    outputEl.textContent = JSON.stringify(obj, null, 2);
    noticeEl.textContent = notice || '';
  }

  async function refreshStatus() {
    try {
      var st = await api('/api/status');
      if (st.status === 200 && st.data.bridgeOnline) {
        badgeEl.className = 'status-pill on';
        badgeTextEl.textContent = 'متصل (' + (st.data.control ? st.data.control.accessMode : 'active') + ')';
      } else {
        badgeEl.className = 'status-pill off';
        badgeTextEl.textContent = st.status === 200 ? 'آفلاین' : 'خطای احراز هویت (' + st.status + ')';
      }
      var cmds = await api('/api/commands?limit=15');
      renderOutput({ status: st.data, commands: cmds.data }, 'به‌روزرسانی انجام شد');
    } catch (err) {
      renderOutput({ error: err.message }, 'خطا');
    }
  }

  async function sendCommand() {
    var parsedArgs = {};
    try {
      parsedArgs = JSON.parse(argsEl.value || '{}');
    } catch (_e) {
      renderOutput({ error: 'فرمت JSON آرگومان‌ها نامعتبر است.' }, 'خطای ورودی');
      return;
    }
    try {
      var resp = await api('/api/commands', {
        method: 'POST',
        body: {
          tool: toolEl.value,
          arguments: parsedArgs,
          nonce: randomNonce()
        }
      });
      renderOutput(resp.data, 'کد پاسخ: ' + resp.status);
    } catch (err) {
      renderOutput({ error: err.message }, 'خطا');
    }
  }

  async function triggerStop() {
    try {
      var resp = await api('/api/control', {
        method: 'POST',
        body: { action: 'emergency_stop' }
      });
      renderOutput(resp.data, 'توقف اضطراری ارسال شد');
    } catch (err) {
      renderOutput({ error: err.message }, 'خطا');
    }
  }

  document.getElementById('btnCheckStatus').addEventListener('click', refreshStatus);
  document.getElementById('btnSendCommand').addEventListener('click', sendCommand);
  document.getElementById('btnEmergencyStop').addEventListener('click', triggerStop);
  document.getElementById('btnClearSession').addEventListener('click', function () {
    tokenEl.value = '';
    badgeEl.className = 'status-pill off';
    badgeTextEl.textContent = 'توکن پاک شد';
    renderOutput({ ok: true, cleared: true }, 'توکن از حافظه پاک شد');
  });
})();
