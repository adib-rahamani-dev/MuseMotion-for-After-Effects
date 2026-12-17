'use strict';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const { MuseMotionBridge } = require('../local-bridge/src/bridge-server');
const { MuseMotionMcpServer } = require('../mcp-server/src/server');
const { createMockAeContext, MockCepWsClient, VALID_PNG_BYTES } = require('./helpers/mock-ae-host');

describe('MuseMotion Acceptance Suite (Bridge + WS Panel + ExtendScript ES3 + MCP)', () => {
  let tmpDir;
  let bridge;
  let baseUrl;
  let wsUrl;
  let aeHost;
  let panel;
  const TEST_TOKEN = 'mm_tok_test_acceptance_1234567890abcdef';

  async function api(reqPath, { method = 'GET', body, headers = {}, token = TEST_TOKEN } = {}) {
    const res = await fetch(`${baseUrl}${reqPath}`, {
      method,
      headers: {
        ...(token ? { 'X-MuseMotion-Token': token } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, data: json };
  }

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'musemotion-test-'));
    aeHost = createMockAeContext(path.join(tmpDir, 'ae-temp'));
    bridge = new MuseMotionBridge({
      host: '127.0.0.1',
      port: 0,
      token: TEST_TOKEN,
      accessLevel: 'safe_edit',
      disableFileLogging: true,
      silent: true,
      frameTempDir: path.join(tmpDir, 'bridge-frames'),
      allowedPaths: [tmpDir],
      privateConfigPath: path.join(tmpDir, 'private-config.json')
    });
    const info = await bridge.start();
    baseUrl = `${info.protocol}://${info.host}:${info.port}`;
    wsUrl = `ws://${info.host}:${info.port}/ws/panel`;
    panel = new MockCepWsClient(wsUrl, { token: TEST_TOKEN, aeHost });
  });

  afterEach(async () => {
    if (panel) panel.close();
    if (bridge) await bridge.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('1. Connects CEP panel to Bridge and rejects invalid WS token', async () => {
    const welcome = await panel.connect();
    assert.equal(welcome.type, 'welcome');
    assert.equal(welcome.accessLevel, 'api_edit');

    const status = await api('/api/status');
    assert.equal(status.status, 200);
    assert.equal(status.data.panel.connected, true);
    assert.equal(status.data.panel.aeVersion, '24.5.0');

    // Invalid token over WS should close with error
    const badPanel = new MockCepWsClient(wsUrl, { token: 'wrong_token', aeHost });
    await assert.rejects(() => badPanel.connect());
    badPanel.close();
  });

  it('2. Handles disconnect and automatic reconnect seamlessly', async () => {
    await panel.connect();
    const disconnectedPromise = new Promise((r) => panel.once('disconnected', r));
    panel.close();
    await disconnectedPromise;
    await new Promise((r) => setTimeout(r, 20));

    let status = await api('/api/status');
    assert.equal(status.data.panel.connected, false);

    panel = new MockCepWsClient(wsUrl, { token: TEST_TOKEN, aeHost });
    await panel.connect();
    status = await api('/api/status');
    assert.equal(status.data.panel.connected, true);
  });

  it('3. Reads project info and lists compositions', async () => {
    await panel.connect();

    const projRes = await api('/api/commands?wait=true', {
      method: 'POST',
      body: { tool: 'get_project_info', arguments: {} }
    });
    assert.equal(projRes.status, 200);
    assert.equal(projRes.data.command.status, 'completed');
    assert.equal(projRes.data.command.result.data.compositionsCount, 2);

    const compsRes = await api('/api/commands?wait=true', {
      method: 'POST',
      body: { tool: 'list_compositions', arguments: {} }
    });
    assert.equal(compsRes.data.command.status, 'completed');
    assert.equal(compsRes.data.command.result.data.compositions.length, 2);
    assert.equal(compsRes.data.command.result.data.compositions[0].name, 'Main Comp');
  });

  it('4. Changes font only on selected layers (skips locked selected layer)', async () => {
    await panel.connect();

    const res = await api('/api/commands?wait=true', {
      method: 'POST',
      body: {
        tool: 'set_font',
        arguments: {
          scope: 'selected_layers',
          font: 'Vazirmatn-Bold',
          dryRun: false
        }
      }
    });
    assert.equal(res.status, 200);
    const result = res.data.command.result;
    // Headline (selected, unlocked) -> changed; Locked Legal (selected, locked) -> skipped; Subtitle (not selected) -> untouched
    assert.equal(result.changed, 1);
    assert.equal(result.skipped, 1);

    const mainComp = aeHost.app.project.item(1);
    const outroComp = aeHost.app.project.item(2);
    assert.equal(mainComp.layer(1).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'Vazirmatn-Bold');
    assert.equal(mainComp.layer(2).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'Roboto-Regular');
    assert.equal(mainComp.layer(3).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'ArialMT');
    assert.equal(outroComp.layer(1).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'Roboto-Bold');
  });

  it('5. Changes font across all compositions after approval while preserving locked layers', async () => {
    await panel.connect();

    const queued = await api('/api/commands', {
      method: 'POST',
      body: {
        tool: 'set_font',
        arguments: {
          scope: 'all_compositions',
          font: 'Vazirmatn-Bold',
          dryRun: false
        }
      }
    });
    assert.equal(queued.status, 202);
    assert.equal(queued.data.command.approvalState, 'pending');
    // Server generates cryptographically unpredictable 128-bit command ID
    assert.match(queued.data.command.id, /^cmd_[a-f0-9]{32}$/);

    // Approve in CEP panel bound to exact payloadHash
    panel.sendJson({
      type: 'approval_decision',
      id: queued.data.command.id,
      payloadHash: queued.data.command.payloadHash,
      approved: true
    });

    let settled = null;
    for (let i = 0; i < 30; i++) {
      const check = await api(`/api/commands/${queued.data.command.id}`);
      if (check.data.command.status === 'completed') {
        settled = check.data.command;
        break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(settled);
    const result = settled.result;
    assert.equal(result.status, 'completed');
    assert.equal(result.changed, 3); // Headline, Subtitle, CTA Title
    assert.equal(result.skipped, 1); // Locked Legal
    assert.ok(result.warnings[0].includes('locked'));
  });

  it('6. Dry Run previews changes without mutating After Effects project', async () => {
    await panel.connect();

    const res = await api('/api/commands?wait=true', {
      method: 'POST',
      body: {
        tool: 'set_font',
        arguments: {
          scope: 'all_compositions',
          font: 'Vazirmatn-Bold',
          dryRun: true
        }
      }
    });
    assert.equal(res.status, 200);
    const result = res.data.command.result;
    assert.equal(result.dryRun, true);
    assert.equal(result.changed, 0);
    assert.equal(result.plannedChanges, 3);
    assert.equal(result.skipped, 1);
    assert.equal(aeHost.undoStack.length, 0);

    // Original fonts untouched
    const mainComp = aeHost.app.project.item(1);
    assert.equal(mainComp.layer(1).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'ArialMT');
  });

  it('7. Wraps batch changes in a single Undo Group so one Undo reverts everything', async () => {
    await panel.connect();

    const queued = await api('/api/commands', {
      method: 'POST',
      body: {
        tool: 'set_font',
        arguments: { scope: 'all_compositions', font: 'Vazirmatn-Bold', dryRun: false }
      }
    });
    panel.sendJson({
      type: 'approval_decision',
      id: queued.data.command.id,
      payloadHash: queued.data.command.payloadHash,
      approved: true
    });
    for (let i = 0; i < 30; i++) {
      const check = await api(`/api/commands/${queued.data.command.id}`);
      if (check.data.command.status === 'completed') break;
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.equal(aeHost.undoStack.length, 1);
    assert.equal(aeHost.undoStack[0].closed, true);

    const undone = aeHost.app.undoLastGroup();
    assert.equal(undone, true);

    const mainComp = aeHost.app.project.item(1);
    const outroComp = aeHost.app.project.item(2);
    assert.equal(mainComp.layer(1).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'ArialMT');
    assert.equal(mainComp.layer(2).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'Roboto-Regular');
    assert.equal(outroComp.layer(1).property('ADBE Text Properties').property('ADBE Text Document').value.font, 'Roboto-Bold');
  });

  it('8. Reports locked layers cleanly without aborting remaining targets', async () => {
    await panel.connect();
    const res = await api('/api/commands?wait=true', {
      method: 'POST',
      body: {
        tool: 'set_layer_opacity',
        arguments: { scope: 'active_composition', opacity: 50 }
      }
    });
    const result = res.data.command.result;
    assert.equal(result.changed, 2);
    assert.equal(result.skipped, 1);
    assert.equal(aeHost.app.project.item(1).layer(3).property('ADBE Transform Group').property('ADBE Opacity').value, 100);
  });

  it('9. Rejects unauthenticated, arbitrary script, non-allowlisted, and unauthorized access-level requests', async () => {
    const noAuth = await api('/api/status', { token: '' });
    assert.equal(noAuth.status, 401);

    const arbScript = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'get_project_info', evalScript: 'alert(1)' }
    });
    assert.equal(arbScript.status, 403);
    assert.equal(arbScript.data.error.code, 'ARBITRARY_SCRIPT_FORBIDDEN');

    const badTool = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'delete_everything', arguments: {} }
    });
    assert.equal(badTool.status, 400);
    assert.equal(badTool.data.error.code, 'UNSUPPORTED_TOOL');

    // safe_edit blocks full_control tools like save_project
    const deniedSave = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'save_project', arguments: {} }
    });
    assert.equal(deniedSave.status, 403);
    assert.equal(deniedSave.data.error.code, 'ACCESS_LEVEL_DENIED');

    // Switch to read_only and verify mutation blocked
    await api('/api/control/access-level', {
      method: 'POST',
      body: { accessLevel: 'read_only' }
    });
    const deniedEdit = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'set_font', arguments: { font: 'Vazirmatn-Bold' } }
    });
    assert.equal(deniedEdit.status, 403);
    assert.equal(deniedEdit.data.error.code, 'ACCESS_LEVEL_DENIED');
  });

  it('10. Emergency Stop cancels pending commands and blocks new ones until cleared', async () => {
    // Pause first so queued command remains pending
    await api('/api/control/pause', { method: 'POST' });

    const queued = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'get_project_info', arguments: {} }
    });
    assert.equal(queued.status, 202);
    assert.equal(queued.data.command.status, 'pending');

    const stopRes = await api('/api/control/emergency-stop', { method: 'POST' });
    assert.equal(stopRes.status, 200);
    assert.equal(stopRes.data.cancelledCount, 1);

    const afterCmd = await api(`/api/commands/${queued.data.command.id}`);
    assert.equal(afterCmd.data.command.status, 'cancelled');

    const blocked = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'get_project_info', arguments: {} }
    });
    assert.equal(blocked.status, 423);
    assert.equal(blocked.data.error.code, 'EMERGENCY_STOP_ACTIVE');

    await api('/api/control/clear-emergency-stop', { method: 'POST' });
    const allowed = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'get_project_info', arguments: {} }
    });
    assert.equal(allowed.status, 202);
  });

  it('11. Captures current frame PNG, serves via Bridge + MCP image block, and deletes temp file', async () => {
    await panel.connect();

    const mcp = new MuseMotionMcpServer({ bridgeUrl: baseUrl, token: TEST_TOKEN });
    const mcpReply = await mcp.handleJsonRpc({
      jsonrpc: '2.0',
      id: 42,
      method: 'tools/call',
      params: { name: 'capture_current_frame', arguments: {} }
    });

    assert.equal(mcpReply.result.isError, false);
    assert.equal(mcpReply.result.content.length, 2);
    assert.equal(mcpReply.result.content[1].type, 'image');
    assert.equal(mcpReply.result.content[1].mimeType, 'image/png');
    assert.equal(mcpReply.result.content[1].data, VALID_PNG_BYTES.toString('base64'));

    // Verify temp PNG on Bridge was cleaned up after delivery
    const framesDir = path.join(tmpDir, 'bridge-frames');
    assert.deepEqual(fs.readdirSync(framesDir), []);
  });

  it('12. Prevents duplicate execution via idempotencyKey and detects payload conflicts', async () => {
    await panel.connect();

    const first = await api('/api/commands?wait=true', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'create-shape-once' },
      body: { tool: 'create_shape_layer', arguments: { name: 'Orange Card' } }
    });
    assert.equal(first.status, 200);
    assert.equal(first.data.deduplicated, false);

    const second = await api('/api/commands?wait=true', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'create-shape-once' },
      body: { tool: 'create_shape_layer', arguments: { name: 'Orange Card' } }
    });
    assert.equal(second.status, 200);
    assert.equal(second.data.deduplicated, true);
    assert.equal(second.data.command.id, first.data.command.id);
    // Only 1 layer was added (from 3 original layers to 4, not 5)
    assert.equal(aeHost.app.project.item(1).numLayers, 4);

    // Same idempotencyKey with different payload -> 409 Conflict
    const conflict = await api('/api/commands', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'create-shape-once' },
      body: { tool: 'create_shape_layer', arguments: { name: 'Different Layer' } }
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.error.code, 'IDEMPOTENCY_CONFLICT');
  });

  it('13. Enforces manual approval gate for sensitive operations in CEP panel', async () => {
    await panel.connect();
    await api('/api/control/access-level', {
      method: 'POST',
      body: { accessLevel: 'full_control' }
    });

    const savePath = path.join(tmpDir, 'SavedOutput.aep');
    const approvalPromise = new Promise((resolve) => panel.once('approval_required', resolve));

    const queued = await api('/api/commands', {
      method: 'POST',
      body: { tool: 'save_project', arguments: { path: savePath } }
    });
    assert.equal(queued.status, 202);
    assert.equal(queued.data.command.approvalState, 'pending');

    const requestedCmd = await approvalPromise;
    assert.equal(requestedCmd.id, queued.data.command.id);

    // User approves in CEP panel
    panel.sendJson({ type: 'approval_decision', id: requestedCmd.id, approved: true });

    // Poll briefly until completed
    let finalCmd = null;
    for (let i = 0; i < 20; i++) {
      const check = await api(`/api/commands/${requestedCmd.id}`);
      if (check.data.command.status === 'completed') {
        finalCmd = check.data.command;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(finalCmd);
    assert.equal(finalCmd.status, 'completed');
    assert.ok(fs.existsSync(savePath));
  });
});
