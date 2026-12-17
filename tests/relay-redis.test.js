'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const healthHandler = require('../vercel-relay/api/health');
const statusHandler = require('../vercel-relay/api/status');
const commandsHandler = require('../vercel-relay/api/commands');
const approvalsHandler = require('../vercel-relay/api/approvals');
const controlHandler = require('../vercel-relay/api/control');
const auditHandler = require('../vercel-relay/api/audit');
const pollHandler = require('../vercel-relay/api/relay/poll');
const resultHandler = require('../vercel-relay/api/relay/result');
const heartbeatHandler = require('../vercel-relay/api/relay/heartbeat');
const offlineHandler = require('../vercel-relay/api/relay/offline');

const HAS_LIVE_REDIS = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);

function createMockReqRes({ method = 'GET', url = '/api/status', headers = {}, body = null, remoteAddress = '127.0.0.1' } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = {};
  for (const [k, v] of Object.entries(headers)) {
    req.headers[k.toLowerCase()] = v;
  }
  req.socket = { remoteAddress };
  if (body !== null && typeof body === 'object') {
    req.body = body;
    if (!req.headers['content-type']) req.headers['content-type'] = 'application/json';
  } else if (typeof body === 'string') {
    req.body = body;
  }

  let statusCode = 200;
  const resHeaders = {};
  let rawBody = '';

  const res = {
    headersSent: false,
    setHeader(k, v) { resHeaders[k.toLowerCase()] = v; },
    getHeader(k) { return resHeaders[k.toLowerCase()]; },
    writeHead(code, hdrs = {}) {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) resHeaders[k.toLowerCase()] = v;
    },
    end(chunk = '') {
      rawBody += String(chunk || '');
      res.headersSent = true;
    },
    get statusCode() { return statusCode; },
    set statusCode(v) { statusCode = v; }
  };

  return {
    req,
    res,
    getResult() {
      let json = null;
      try { json = JSON.parse(rawBody); } catch (_e) {}
      return { status: statusCode, headers: resHeaders, text: rawBody, json };
    }
  };
}

async function invoke(handler, opts) {
  const { req, res, getResult } = createMockReqRes(opts);
  await handler(req, res);
  return getResult();
}

describe('MuseMotion Cloud Relay Security & Atomic Upstash Redis Queue', () => {
  const OWNER_TOKEN = 'mm_own_relay_test_991100aa';
  const AGENT_TOKEN = 'mm_agt_relay_test_991100bb';
  const RO_TOKEN = 'mm_ro_relay_test_991100cc';
  const BRIDGE_TOKEN = 'mm_brg_relay_test_991100dd';
  const PANEL_TOKEN = 'mm_pnl_relay_test_991100ee';
  const REVOKABLE_TOKEN = 'mm_agt_relay_revoke_991100ff';

  const savedEnv = {};
  const ENV_KEYS = [
    'MUSEMOTION_OWNER_TOKEN',
    'MUSEMOTION_AGENT_TOKEN',
    'MUSEMOTION_AGENT_READONLY_TOKEN',
    'MUSEMOTION_BRIDGE_TOKEN',
    'MUSEMOTION_PANEL_TOKEN',
    'MUSEMOTION_IDENTITIES_JSON',
    'MUSEMOTION_ALLOWED_ORIGINS',
    'MUSEMOTION_TOKEN',
    'MUSEMOTION_APPROVAL_SECRET'
  ];

  before(() => {
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  });

  after(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('Fails closed (503) on /api/status and /api/commands when credentials or Redis are unconfigured', async () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      for (const k of ENV_KEYS) delete process.env[k];
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;

      const health = await invoke(healthHandler, { url: '/api/health' });
      assert.equal(health.status, 200);
      assert.equal(health.json.ok, true);
      assert.equal(health.json.service, 'musemotion-vercel-relay');
      // Health must NOT expose project metadata or secret flags
      assert.equal(health.json.project, undefined);

      const st = await invoke(statusHandler, { url: '/api/status' });
      assert.equal(st.status, 503);
      assert.equal(st.json.error.code, 'AUTH_NOT_CONFIGURED');

      const cmds = await invoke(commandsHandler, { url: '/api/commands' });
      assert.equal(cmds.status, 503);
    } finally {
      if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevTok !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
    }
  });

  it('Verifies full live Redis queue, auth, RBAC, CORS/CSRF, atomic Lua claims, zero 404s under concurrent heartbeats, approval binding, replay, Emergency Stop & revocation', { skip: !HAS_LIVE_REDIS }, async () => {
    process.env.MUSEMOTION_OWNER_TOKEN = OWNER_TOKEN;
    process.env.MUSEMOTION_AGENT_TOKEN = AGENT_TOKEN;
    process.env.MUSEMOTION_AGENT_READONLY_TOKEN = RO_TOKEN;
    process.env.MUSEMOTION_BRIDGE_TOKEN = BRIDGE_TOKEN;
    process.env.MUSEMOTION_PANEL_TOKEN = PANEL_TOKEN;
    process.env.MUSEMOTION_IDENTITIES_JSON = JSON.stringify([
      { id: 'revokable-agent', role: 'remote_agent', token: REVOKABLE_TOKEN }
    ]);
    process.env.MUSEMOTION_ALLOWED_ORIGINS = 'https://musemotion-relay.vercel.app';
    process.env.MUSEMOTION_APPROVAL_SECRET = 'relay-test-hmac-secret-0123456789';

    const deviceId = 'yalda-test-' + Date.now();
    const h = (tok, extra = {}) => ({
      'X-MuseMotion-Token': tok,
      'X-MuseMotion-Device': deviceId,
      ...extra
    });

    // 1. Anonymous requests fail with generic 401 + strict security headers
    const anonStatus = await invoke(statusHandler, { url: '/api/status' });
    assert.equal(anonStatus.status, 401);
    assert.equal(anonStatus.headers['cache-control'], 'no-store, max-age=0');
    assert.equal(anonStatus.headers['x-content-type-options'], 'nosniff');
    assert.equal(anonStatus.headers['x-frame-options'], 'DENY');

    const anonCmds = await invoke(commandsHandler, { url: '/api/commands' });
    assert.equal(anonCmds.status, 401);

    // 2. Query-string token is rejected with 400
    const queryTok = await invoke(statusHandler, {
      url: `/api/status?token=${OWNER_TOKEN}`,
      headers: h(OWNER_TOKEN)
    });
    assert.equal(queryTok.status, 400);
    assert.equal(queryTok.json.error.code, 'SECRET_IN_QUERY_FORBIDDEN');

    // 3. Disallowed Origin rejected with 403 (CORS/CSRF)
    const badOrigin = await invoke(statusHandler, {
      url: '/api/status',
      headers: h(OWNER_TOKEN, { Origin: 'https://evil-site.example' })
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.json.error.code, 'ORIGIN_NOT_ALLOWED');

    // 4. Non-JSON Content-Type rejected on POST (CSRF guard)
    const badCt = await invoke(commandsHandler, {
      method: 'POST',
      url: '/api/commands',
      headers: h(AGENT_TOKEN, { 'Content-Type': 'text/plain' }),
      body: '{"tool":"get_project_info","arguments":{}}'
    });
    assert.equal(badCt.status, 415);

    // 5. Set access mode to api_edit via owner; verify remote_agent cannot call /api/control
    const agentCtrl = await invoke(controlHandler, {
      method: 'POST',
      url: '/api/control',
      headers: h(AGENT_TOKEN),
      body: { action: 'set_access_mode', accessMode: 'full_access', confirmFullAccess: true }
    });
    assert.equal(agentCtrl.status, 403);

    const ownerMode = await invoke(controlHandler, {
      method: 'POST',
      url: '/api/control',
      headers: h(OWNER_TOKEN),
      body: { action: 'set_access_mode', accessMode: 'api_edit' }
    });
    assert.equal(ownerMode.status, 200);

    // 6. Read-only token can inspect, CANNOT edit
    const roRead = await invoke(commandsHandler, {
      method: 'POST',
      url: '/api/commands',
      headers: h(RO_TOKEN),
      body: { tool: 'get_project_info', arguments: {} }
    });
    assert.equal(roRead.status, 202);

    const roEdit = await invoke(commandsHandler, {
      method: 'POST',
      url: '/api/commands',
      headers: h(RO_TOKEN),
      body: { tool: 'set_font', arguments: { scope: 'selected_layers', font: 'Vazirmatn-Bold' } }
    });
    assert.equal(roEdit.status, 403);
    assert.equal(roEdit.json.error.code, 'INSUFFICIENT_SCOPE');

    // 7. Concurrent creates + concurrent bridge heartbeats -> ZERO 404s!
    const createdIds = [];
    const concurrentOps = [];
    for (let i = 0; i < 8; i++) {
      concurrentOps.push(
        invoke(commandsHandler, {
          method: 'POST',
          url: '/api/commands',
          headers: h(AGENT_TOKEN),
          body: { tool: 'get_project_info', arguments: {}, nonce: `conc-nonce-${deviceId}-${i}` }
        }).then((r) => {
          assert.equal(r.status, 202);
          createdIds.push(r.json.command.id);
        })
      );
      concurrentOps.push(
        invoke(heartbeatHandler, {
          method: 'POST',
          url: '/api/relay/heartbeat',
          headers: h(BRIDGE_TOKEN),
          body: {
            bridgeVersion: '1.0.0',
            accessMode: 'api_edit',
            aeConnected: true,
            project: { appVersion: '25.6.4', projectName: 'Test.aep', activeCompName: '3_yalda_rough_cut_hq' }
          }
        }).then((r) => assert.equal(r.status, 200))
      );
    }
    await Promise.all(concurrentOps);

    // Every single created command MUST exist immediately (zero intermittent 404s!)
    for (const id of createdIds) {
      const getRes = await invoke(commandsHandler, {
        url: `/api/commands?id=${encodeURIComponent(id)}`,
        headers: h(AGENT_TOKEN)
      });
      assert.equal(getRes.status, 200, `Command ${id} returned 404!`);
      assert.equal(getRes.json.command.id, id);
    }

    // 8. Concurrent bridge pollers claim each command STRICTLY ONCE (atomic Lua script!)
    const pollResults = await Promise.all(
      Array.from({ length: 12 }, () =>
        invoke(pollHandler, {
          method: 'POST',
          url: '/api/relay/poll',
          headers: h(BRIDGE_TOKEN),
          body: { max: 2 }
        })
      )
    );
    const claimedIds = [];
    for (const pr of pollResults) {
      assert.equal(pr.status, 200);
      for (const c of pr.json.commands) claimedIds.push(c.id);
    }
    const uniqueClaimed = new Set(claimedIds);
    assert.equal(claimedIds.length, uniqueClaimed.size, 'Duplicate command claim detected across concurrent pollers!');
    assert.ok(uniqueClaimed.size >= 8);

    // 9. Complete one claimed command; verify terminal overwrite is blocked (409)
    const sampleId = createdIds[0];
    const fin1 = await invoke(resultHandler, {
      method: 'POST',
      url: '/api/relay/result',
      headers: h(BRIDGE_TOKEN),
      body: { id: sampleId, status: 'completed', result: { status: 'completed', summary: 'Done' } }
    });
    assert.equal(fin1.status, 200);

    const finReplay = await invoke(resultHandler, {
      method: 'POST',
      url: '/api/relay/result',
      headers: h(BRIDGE_TOKEN),
      body: { id: sampleId, status: 'failed', result: { status: 'failed', summary: 'Tampered' } }
    });
    assert.equal(finReplay.status, 409);

    // 10. Parameter-bound approval + nonce replay + idempotency conflict
    const delNonce = `del-nonce-${deviceId}`;
    const delIdem = `del-idem-${deviceId}`;
    const delCmd = await invoke(commandsHandler, {
      method: 'POST',
      url: '/api/commands',
      headers: h(AGENT_TOKEN),
      body: { tool: 'delete_layer', arguments: { layerIndex: 5 }, nonce: delNonce, idempotencyKey: delIdem }
    });
    assert.equal(delCmd.status, 202);
    assert.equal(delCmd.json.command.status, 'pending');
    assert.equal(delCmd.json.command.approvalState, 'pending');
    const delId = delCmd.json.command.id;
    const delHash = delCmd.json.command.payloadHash;

    // Nonce replay -> 409
    const delReplay = await invoke(commandsHandler, {
      method: 'POST',
      url: '/api/commands',
      headers: h(AGENT_TOKEN),
      body: { tool: 'delete_layer', arguments: { layerIndex: 5 }, nonce: delNonce }
    });
    assert.equal(delReplay.status, 409);

    // Idempotency same payload -> 200 deduplicated; different payload -> 409 conflict
    const idemSame = await invoke(commandsHandler, {
      method: 'POST',
      url: '/api/commands',
      headers: h(AGENT_TOKEN),
      body: { tool: 'delete_layer', arguments: { layerIndex: 5 }, idempotencyKey: delIdem }
    });
    assert.equal(idemSame.status, 200);
    assert.equal(idemSame.json.deduplicated, true);

    const idemConflict = await invoke(commandsHandler, {
      method: 'POST',
      url: '/api/commands',
      headers: h(AGENT_TOKEN),
      body: { tool: 'delete_layer', arguments: { layerIndex: 9 }, idempotencyKey: delIdem }
    });
    assert.equal(idemConflict.status, 409);

    // Agent cannot approve its own destructive command -> 403
    const agentApprove = await invoke(approvalsHandler, {
      method: 'POST',
      url: '/api/approvals',
      headers: h(AGENT_TOKEN),
      body: { id: delId, action: 'approve', payloadHash: delHash }
    });
    assert.equal(agentApprove.status, 403);

    // Panel approves with WRONG payloadHash -> 409
    const badHashApprove = await invoke(approvalsHandler, {
      method: 'POST',
      url: '/api/approvals',
      headers: h(PANEL_TOKEN),
      body: { id: delId, action: 'approve', payloadHash: 'f'.repeat(64) }
    });
    assert.equal(badHashApprove.status, 409);

    // Panel approves with EXACT payloadHash -> 200 + approvalState='approved'!
    const okApprove = await invoke(approvalsHandler, {
      method: 'POST',
      url: '/api/approvals',
      headers: h(PANEL_TOKEN),
      body: { id: delId, action: 'approve', payloadHash: delHash }
    });
    assert.equal(okApprove.status, 200);
    assert.equal(okApprove.json.command.approvalState, 'approved');

    // Re-approving rejected (409)
    const reApprove = await invoke(approvalsHandler, {
      method: 'POST',
      url: '/api/approvals',
      headers: h(PANEL_TOKEN),
      body: { id: delId, action: 'approve', payloadHash: delHash }
    });
    assert.equal(reApprove.status, 409);

    // 11. Emergency Stop cancels pending/queued commands & downgrades access mode
    const estop = await invoke(controlHandler, {
      method: 'POST',
      url: '/api/control',
      headers: h(OWNER_TOKEN),
      body: { action: 'emergency_stop' }
    });
    assert.equal(estop.status, 200);
    assert.equal(estop.json.control.emergencyStopped, true);
    assert.equal(estop.json.control.accessMode, 'observe_only');
    assert.ok(estop.json.cancelledCount >= 1);

    // 12. Token revocation immediately blocks revoked token
    const beforeRevoke = await invoke(statusHandler, { url: '/api/status', headers: h(REVOKABLE_TOKEN) });
    assert.equal(beforeRevoke.status, 200);

    const revokeRes = await invoke(controlHandler, {
      method: 'POST',
      url: '/api/control',
      headers: h(OWNER_TOKEN),
      body: { action: 'revoke_token', token: REVOKABLE_TOKEN }
    });
    assert.equal(revokeRes.status, 200);

    const afterRevoke = await invoke(statusHandler, { url: '/api/status', headers: h(REVOKABLE_TOKEN) });
    assert.equal(afterRevoke.status, 401);

    // 13. Bridge offline marks connected=false cleanly
    const offRes = await invoke(offlineHandler, { method: 'POST', url: '/api/relay/offline', headers: h(BRIDGE_TOKEN), body: {} });
    assert.equal(offRes.status, 200);
    const postOffStatus = await invoke(statusHandler, { url: '/api/status', headers: h(OWNER_TOKEN) });
    assert.equal(postOffStatus.status, 200);
    assert.equal(postOffStatus.json.bridgeOnline, false);

    // 14. Audit log available to owner, redacted of all raw secrets, denied to remote_agent
    const agentAudit = await invoke(auditHandler, { url: '/api/audit', headers: h(AGENT_TOKEN) });
    assert.equal(agentAudit.status, 403);

    const ownerAudit = await invoke(auditHandler, { url: '/api/audit?limit=50', headers: h(OWNER_TOKEN) });
    assert.equal(ownerAudit.status, 200);
    assert.ok(ownerAudit.json.entries.length > 0);
    const auditBlob = JSON.stringify(ownerAudit.json.entries);
    assert.ok(!auditBlob.includes(OWNER_TOKEN));
    assert.ok(!auditBlob.includes(AGENT_TOKEN));
    assert.ok(!auditBlob.includes(REVOKABLE_TOKEN));
  });
});
