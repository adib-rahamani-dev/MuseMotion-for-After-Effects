'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');

const { MuseMotionBridge } = require('../local-bridge/src/bridge-server');
const { MuseMotionMcpServer } = require('../mcp-server/src/server');

function connectPanelWs(port, token) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: '/ws/panel',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13'
      }
    });
    req.on('error', reject);
    req.on('upgrade', (_res, sock) => {
      const received = [];
      let buf = Buffer.alloc(0);

      function sendJson(obj) {
        const payload = Buffer.from(JSON.stringify(obj), 'utf8');
        const mask = crypto.randomBytes(4);
        let hdr;
        if (payload.length < 126) {
          hdr = Buffer.alloc(6);
          hdr[0] = 0x81;
          hdr[1] = 0x80 | payload.length;
          mask.copy(hdr, 2);
        } else {
          hdr = Buffer.alloc(8);
          hdr[0] = 0x81;
          hdr[1] = 0x80 | 126;
          hdr.writeUInt16BE(payload.length, 2);
          mask.copy(hdr, 4);
        }
        const masked = Buffer.alloc(payload.length);
        for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
        sock.write(Buffer.concat([hdr, masked]));
      }

      sock.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
          let len = buf[1] & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            off = 4;
          }
          if (buf.length < off + len) return;
          const text = buf.subarray(off, off + len).toString('utf8');
          buf = buf.subarray(off + len);
          try { received.push(JSON.parse(text)); } catch (_e) {}
        }
      });

      sendJson({ type: 'auth', token });
      setTimeout(() => resolve({ sock, received, sendJson, close: () => sock.destroy() }), 80);
    });
    req.end();
  });
}

describe('MuseMotion Bidirectional Panel Chat & MCP Inbox Suite', () => {
  it('Enforces auth, deduplicates with idempotencyKey, reads musemotion://chat/inbox, and pushes send_chat_reply live over WS', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-chat-'));
    const ownerTok = 'mm_own_chat_owner_0123456789abcdef';
    const agentTok = 'mm_agt_chat_agent_0123456789abcdef';
    const panelTok = 'mm_pnl_chat_panel_0123456789abcdef';

    const bridge = new MuseMotionBridge({
      host: '127.0.0.1',
      port: 0,
      tokens: { owner: ownerTok, remote_agent: agentTok, panel: panelTok },
      silent: true,
      disableFileLogging: true,
      allowedPaths: [tmpDir],
      privateConfigPath: path.join(tmpDir, 'config.json')
    });

    let wsClient = null;
    try {
      const info = await bridge.start();
      const baseUrl = `http://127.0.0.1:${info.port}`;

      // 1. Unauthenticated chat requests must return 401
      const unauthPost = await fetch(`${baseUrl}/api/chat/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'سلام خوبی؟' })
      });
      assert.equal(unauthPost.status, 401);

      const unauthGet = await fetch(`${baseUrl}/api/chat/messages?status=pending`);
      assert.equal(unauthGet.status, 401);

      // 2. Connect mock CEP panel WebSocket
      wsClient = await connectPanelWs(info.port, panelTok);
      assert.ok(wsClient.received.some((m) => m.type === 'welcome'));

      // 3. Panel posts user message "سلام خوبی؟" with idempotencyKey
      const payload = {
        text: 'سلام خوبی؟',
        idempotencyKey: 'idem_hello_1',
        compContext: { activeCompName: 'Main', width: 1920, height: 1080 },
        selectedLayers: [{ index: 1, name: 'Title' }]
      };
      const r1 = await fetch(`${baseUrl}/api/chat/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${panelTok}` },
        body: JSON.stringify(payload)
      });
      assert.equal(r1.status, 202);
      const j1 = await r1.json();
      assert.equal(j1.message.status, 'pending');
      assert.equal(j1.message.text, 'سلام خوبی؟');

      // Duplicate idempotencyKey returns 200 deduplicated with same ID
      const rDup = await fetch(`${baseUrl}/api/chat/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${panelTok}` },
        body: JSON.stringify(payload)
      });
      assert.equal(rDup.status, 200);
      const jDup = await rDup.json();
      assert.equal(jDup.deduplicated, true);
      assert.equal(jDup.message.id, j1.message.id);

      // 4. MCP client reads musemotion://chat/inbox and calls get_pending_chat_messages(markProcessing: true)
      const mcp = new MuseMotionMcpServer({ bridgeUrl: baseUrl, token: agentTok });
      const inboxRes = await mcp.handleJsonRpc({
        jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'musemotion://chat/inbox' }
      });
      const inboxData = JSON.parse(inboxRes.result.contents[0].text);
      assert.equal(inboxData.count, 1);
      assert.equal(inboxData.messages[0].text, 'سلام خوبی؟');

      const pendingCall = await mcp.handleJsonRpc({
        jsonrpc: '2.0', id: 2, method: 'tools/call',
        params: { name: 'get_pending_chat_messages', arguments: { markProcessing: true } }
      });
      const pendingData = JSON.parse(pendingCall.result.content[0].text);
      assert.equal(pendingData.messages[0].status, 'processing');

      // 5. MCP client sends live reply using send_chat_reply
      const replyCall = await mcp.handleJsonRpc({
        jsonrpc: '2.0', id: 3, method: 'tools/call',
        params: {
          name: 'send_chat_reply',
          arguments: { replyToId: j1.message.id, text: 'سلام! عالی‌ام، الان کنار کامپ Main هستم. چه تغییری می‌خواهی؟', status: 'replied' }
        }
      });
      assert.equal(replyCall.result.isError, false);
      const replyData = JSON.parse(replyCall.result.content[0].text);
      assert.equal(replyData.deliveredLive, true);
      assert.equal(replyData.message.status, 'replied');

      // Wait briefly for WS frame delivery and verify panel received chat_reply live
      await new Promise((r) => setTimeout(r, 100));
      const wsReply = wsClient.received.find((m) => m.type === 'chat_reply' && m.message && m.message.status === 'replied');
      assert.ok(wsReply, 'Panel WebSocket must receive live chat_reply push');
      assert.equal(wsReply.message.id, j1.message.id);
      assert.ok(wsReply.message.reply.includes('عالی‌ام'));

      // 6. Test reply while panel is disconnected still persists for fetch & warns PANEL_DISCONNECTED
      wsClient.close();
      wsClient = null;
      const waitCloseEnd = Date.now() + 1000;
      while (bridge.panelMeta.connected && Date.now() < waitCloseEnd) {
        await new Promise((r) => setTimeout(r, 20));
      }
      assert.equal(bridge.panelMeta.connected, false);

      const r2 = await fetch(`${baseUrl}/api/chat/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${panelTok}` },
        body: JSON.stringify({ text: 'تست قطع پنل' })
      });
      const j2 = await r2.json();
      const repOffline = await fetch(`${baseUrl}/api/chat/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${agentTok}` },
        body: JSON.stringify({ replyToId: j2.message.id, text: 'ذخیره شد برای دریافت بعدی.' })
      });
      const repOfflineJson = await repOffline.json();
      assert.equal(repOfflineJson.deliveredLive, false);
      assert.equal(repOfflineJson.warning, 'PANEL_DISCONNECTED');

      const fetchLater = await fetch(`${baseUrl}/api/chat/messages?id=${encodeURIComponent(j2.message.id)}`, {
        headers: { Authorization: `Bearer ${panelTok}` }
      });
      const laterJson = await fetchLater.json();
      assert.equal(laterJson.message.status, 'replied');
      assert.equal(laterJson.message.reply, 'ذخیره شد برای دریافت بعدی.');
    } finally {
      if (wsClient) wsClient.close();
      await bridge.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Triggers optional LLM fallback when no MCP client listens and never exposes apiKey in /api/status', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-llm-fb-'));
    const panelTok = 'mm_pnl_fb_panel_0123456789abcdef';
    const bridge = new MuseMotionBridge({
      host: '127.0.0.1',
      port: 0,
      tokens: { panel: panelTok },
      silent: true,
      disableFileLogging: true,
      allowedPaths: [tmpDir],
      privateConfigPath: path.join(tmpDir, 'config.json'),
      llmFallback: {
        enabled: true,
        baseUrl: 'https://api.example.com/v1',
        model: 'demo-model',
        apiKey: 'sk-super-secret-do-not-expose',
        delayMs: 30
      },
      llmRequestFn: async (_cfg, msg) => `پاسخ خودکار به: ${msg.text}`
    });

    try {
      const info = await bridge.start();
      const baseUrl = `http://127.0.0.1:${info.port}`;

      const statusRes = await fetch(`${baseUrl}/api/status`, {
        headers: { Authorization: `Bearer ${panelTok}` }
      });
      const statusText = await statusRes.text();
      assert.equal(statusText.includes('sk-super-secret'), false, 'API key must NEVER appear in /api/status');
      const statusJson = JSON.parse(statusText);
      assert.equal(statusJson.llmFallback.enabled, true);

      const postRes = await fetch(`${baseUrl}/api/chat/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${panelTok}` },
        body: JSON.stringify({ text: 'سلام خوبی؟' })
      });
      const postJson = await postRes.json();

      await new Promise((r) => setTimeout(r, 150));
      const checkRes = await fetch(`${baseUrl}/api/chat/messages?id=${encodeURIComponent(postJson.message.id)}`, {
        headers: { Authorization: `Bearer ${panelTok}` }
      });
      const checkJson = await checkRes.json();
      assert.equal(checkJson.message.status, 'replied');
      assert.equal(checkJson.message.replyBy, 'llm_fallback');
      assert.ok(checkJson.message.reply.includes('سلام خوبی؟'));
    } finally {
      await bridge.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Enforces auth on /api/voice/status and /api/voice/transcribe, transcribes audio safely, and passes mode/voice chat metadata', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-voice-'));
    const panelTok = 'mm_pnl_voice_panel_0123456789abcdef';
    const agentTok = 'mm_agt_voice_agent_0123456789abcdef';
    const bridge = new MuseMotionBridge({
      host: '127.0.0.1',
      port: 0,
      tokens: { panel: panelTok, remote_agent: agentTok },
      silent: true,
      disableFileLogging: true,
      allowedPaths: [tmpDir],
      privateConfigPath: path.join(tmpDir, 'config.json'),
      voice: { stt: { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-voice-secret-hidden' } },
      voiceTranscribeFn: async ({ language }) => ({ text: 'فونت کل پروژه را عوض کن', engine: 'custom', language })
    });

    try {
      const info = await bridge.start();
      const baseUrl = `http://127.0.0.1:${info.port}`;

      // Unauthenticated voice endpoints must return 401
      const u1 = await fetch(`${baseUrl}/api/voice/status`);
      assert.equal(u1.status, 401);
      const u2 = await fetch(`${baseUrl}/api/voice/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audioBase64: Buffer.from('demo').toString('base64') })
      });
      assert.equal(u2.status, 401);

      // Authenticated status never exposes apiKey
      const stRes = await fetch(`${baseUrl}/api/voice/status`, {
        headers: { Authorization: `Bearer ${panelTok}` }
      });
      assert.equal(stRes.status, 200);
      const stTxt = await stRes.text();
      assert.equal(stTxt.includes('sk-voice-secret'), false);
      const stJson = JSON.parse(stTxt);
      assert.equal(stJson.ready, true);

      // Transcribe returns transcript
      const trRes = await fetch(`${baseUrl}/api/voice/transcribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${panelTok}` },
        body: JSON.stringify({
          audioBase64: Buffer.from('RIFFdemo').toString('base64'),
          mimeType: 'audio/wav',
          language: 'fa-IR'
        })
      });
      assert.equal(trRes.status, 200);
      const trJson = await trRes.json();
      assert.equal(trJson.ok, true);
      assert.equal(trJson.text, 'فونت کل پروژه را عوض کن');

      // Mode & voice metadata flow into chat queue and MCP inbox
      const msgRes = await fetch(`${baseUrl}/api/chat/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${panelTok}` },
        body: JSON.stringify({
          text: trJson.text,
          mode: 'plugins',
          voice: { isVoice: true, durationSec: 4, engine: 'custom' }
        })
      });
      assert.equal(msgRes.status, 202);
      const msgJson = await msgRes.json();
      assert.equal(msgJson.message.mode, 'plugins');
      assert.equal(msgJson.message.voice.isVoice, true);
      assert.equal(msgJson.message.voice.durationSec, 4);
    } finally {
      await bridge.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
