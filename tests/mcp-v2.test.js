'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

const { TOOL_CATALOG, validateCommandRequest } = require('../shared/tool-catalog');
const { sanitizeJsonSchemaForMcp } = require('../shared/mcp-definitions');
const { MuseMotionMcpServer } = require('../mcp-server/src/server');
const { spawn } = require('node:child_process');
const { MuseMotionBridge } = require('../local-bridge/src/bridge-server');
const { buildLocalHarnessSpecs } = require('../shared/local-harnesses');

function httpPost(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const u = new URL(url);
    const req = http.request(u, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...headers
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode, headers: res.headers, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        } catch (_e) {
          resolve({ statusCode: res.statusCode, headers: res.headers, data: null });
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

describe('MuseMotion MCP v2 Full Workstation & Regression Suite', () => {
  it('All tools in TOOL_CATALOG have valid sanitized MCP JSON Schemas and annotations', () => {
    const server = new MuseMotionMcpServer({ token: 'test-token', bridgeUrl: 'http://127.0.0.1:47890' });
    const mcpTools = server.getMcpTools();
    assert.ok(mcpTools.length >= 150, `Expected >=150 tools, got ${mcpTools.length}`);

    const validStdTypes = new Set(['object', 'string', 'number', 'integer', 'boolean', 'array']);
    for (const tool of mcpTools) {
      assert.ok(tool.name && tool.description, `Tool ${tool.name} missing name/description`);
      assert.ok(tool.annotations && typeof tool.annotations.readOnlyHint === 'boolean', `Tool ${tool.name} missing annotations`);
      const s = sanitizeJsonSchemaForMcp(tool.inputSchema);
      assert.equal(s.type, 'object', `Tool ${tool.name} inputSchema must be object`);
      if (s.properties) {
        for (const [k, prop] of Object.entries(s.properties)) {
          if (prop.type) {
            assert.ok(validStdTypes.has(prop.type), `Tool ${tool.name}.${k} has non-standard type ${prop.type}`);
          }
        }
      }
    }
  });

  it('MCP stdio server exposes initialize, tools/list, resources/list, resources/templates/list, prompts/list, and prompts/get', async () => {
    const server = new MuseMotionMcpServer({ token: 'test-token', bridgeUrl: 'http://127.0.0.1:47890' });

    const init = await server.handleJsonRpc({
      jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' }
    });
    assert.equal(init.result.protocolVersion, '2025-03-26');
    assert.ok(init.result.capabilities.tools);
    assert.ok(init.result.capabilities.resources);
    assert.ok(init.result.capabilities.prompts);

    const resList = await server.handleJsonRpc({ jsonrpc: '2.0', id: 2, method: 'resources/list' });
    assert.ok(resList.result.resources.some((r) => r.uri === 'musemotion://project'));
    assert.ok(resList.result.resources.some((r) => r.uri === 'musemotion://frame/current'));

    const tmplList = await server.handleJsonRpc({ jsonrpc: '2.0', id: 3, method: 'resources/templates/list' });
    assert.ok(tmplList.result.resourceTemplates.some((t) => t.uriTemplate === 'musemotion://comp/{id}/layers'));

    const promptList = await server.handleJsonRpc({ jsonrpc: '2.0', id: 4, method: 'prompts/list' });
    assert.ok(promptList.result.prompts.some((p) => p.name === 'add_logical_zooms'));

    const promptGet = await server.handleJsonRpc({
      jsonrpc: '2.0', id: 5, method: 'prompts/get', params: { name: 'add_logical_zooms', arguments: { zoomPercent: '120' } }
    });
    assert.ok(promptGet.result.messages[0].content.text.includes('120'));
  });

  it('Streamable HTTP /mcp enforces 401 without token, exposes identical tool set, and returns viewable images on capture_frames', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-mcp-v2-'));
    const bridge = new MuseMotionBridge({
      host: '127.0.0.1',
      port: 0,
      token: 'agent-secret-token',
      silent: true,
      disableFileLogging: true,
      allowedPaths: [tmpDir],
      privateConfigPath: path.join(tmpDir, 'private-config.json')
    });

    try {
      const addr = await bridge.start();
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      // 1. Unauthenticated /mcp must return 401
      const unauth = await httpPost(`${baseUrl}/mcp`, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
      assert.equal(unauth.statusCode, 401);

      // 2. Authenticated Streamable HTTP /mcp returns identical tools to stdio
      const httpToolsRes = await httpPost(
        `${baseUrl}/mcp`,
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        { Authorization: 'Bearer agent-secret-token' }
      );
      assert.equal(httpToolsRes.statusCode, 200);
      const stdioServer = new MuseMotionMcpServer({ token: 'agent-secret-token', bridgeUrl: baseUrl });
      assert.equal(httpToolsRes.data.result.tools.length, stdioServer.getMcpTools().length);

      // 3. Test capture_frames returns actual MCP image blocks via inProcessTransport
      const fakePngBase64 = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
      const visionServer = new MuseMotionMcpServer({
        inProcessTransport: async () => ({
          statusCode: 200,
          data: {
            ok: true,
            command: {
              id: 'cmd_vis',
              status: 'completed',
              result: {
                status: 'completed',
                data: {
                  compName: 'Main',
                  frames: [
                    { time: 0.5, width: 640, height: 360, mimeType: 'image/png', imageBase64: fakePngBase64 },
                    { time: 1.5, width: 640, height: 360, mimeType: 'image/png', imageBase64: fakePngBase64 },
                    { time: 2.5, width: 640, height: 360, mimeType: 'image/png', imageBase64: fakePngBase64 }
                  ]
                }
              }
            }
          }
        })
      });
      const capRes = await visionServer.handleJsonRpc({
        jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'capture_frames', arguments: { timestamps: [0.5, 1.5, 2.5] } }
      });
      const images = capRes.result.content.filter((c) => c.type === 'image');
      assert.equal(images.length, 3);
      assert.equal(images[0].data, fakePngBase64);
      assert.equal(images[0].mimeType, 'image/png');
    } finally {
      await bridge.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('ExtendScript apply_easy_ease works on Position (2D/3D spatial), separated dimensions, Scale, Rotation, and Opacity', () => {
    const bundlePath = path.join(__dirname, '..', 'cep-panel', 'jsx', 'musemotion.bundle.jsx');
    const bundleCode = fs.readFileSync(bundlePath, 'utf8');

    const easeCalls = [];
    function makeMockProp(name, vt, numKeys, opts = {}) {
      return {
        name,
        propertyValueType: vt,
        numKeys,
        isSeparationLeader: Boolean(opts.isSeparationLeader),
        dimensionsSeparated: Boolean(opts.dimensionsSeparated),
        parentProperty: opts.parentProperty || null,
        setInterpolationTypeAtKey: (k, inT, outT) => { easeCalls.push({ name, kind: 'interp', k, inT, outT }); },
        setTemporalEaseAtKey: (k, inArr, outArr) => {
          // Enforce real AE constraint: spatial properties MUST receive length-1 array!
          if ((vt === 6414 || vt === 6413) && inArr.length !== 1) {
            throw new Error(`After Effects error: invalid ease array length ${inArr.length} for spatial property ${name}`);
          }
          if (vt === 6415 && inArr.length !== 2) {
            throw new Error(`After Effects error: expected 2 ease elements for 2D property ${name}`);
          }
          easeCalls.push({ name, kind: 'ease', k, len: inArr.length });
        }
      };
    }

    const posProp = makeMockProp('Position', 6413, 2); // ThreeD_SPATIAL
    const scaleProp = makeMockProp('Scale', 6415, 2); // TwoD
    const rotProp = makeMockProp('Rotation', 6417, 2); // OneD
    const opProp = makeMockProp('Opacity', 6417, 2); // OneD

    const sepX = makeMockProp('X Position', 6417, 2);
    const sepY = makeMockProp('Y Position', 6417, 2);
    const sepGroup = {
      property: (n) => (n === 'X Position' ? sepX : n === 'Y Position' ? sepY : null)
    };
    const sepPos = makeMockProp('Position', 6413, 0, { isSeparationLeader: true, dimensionsSeparated: true, parentProperty: sepGroup });

    let activePropMap = { Position: posProp, Scale: scaleProp, Rotation: rotProp, Opacity: opProp };
    const mockLayer = {
      index: 1,
      name: 'Hero',
      locked: false,
      property: (n) => {
        if (n === 'ADBE Transform Group' || n === 'Transform') {
          return { property: (p) => activePropMap[p] || null };
        }
        return null;
      }
    };
    const mockComp = {
      id: 10,
      name: 'Main',
      numLayers: 1,
      selectedLayers: [mockLayer],
      layer: () => mockLayer
    };

    const sandbox = {
      CompItem: function () {},
      TextLayer: function () {},
      CameraLayer: function () {},
      LightLayer: function () {},
      FolderItem: function () {},
      FootageItem: function () {},
      SolidSource: function () {},
      KeyframeEase: function (speed, influence) { this.speed = speed; this.influence = influence; },
      KeyframeInterpolationType: { BEZIER: 6612, HOLD: 6613, LINEAR: 6614 },
      PropertyValueType: {
        ThreeD_SPATIAL: 6413,
        TwoD_SPATIAL: 6414,
        TwoD: 6415,
        ThreeD: 6416,
        OneD: 6417,
        COLOR: 6418
      },
      app: {
        project: { activeItem: mockComp, numItems: 1, item: () => mockComp },
        beginUndoGroup: () => {},
        endUndoGroup: () => {}
      },
      $: { sleep: () => {} }
    };
    Object.setPrototypeOf(mockComp, sandbox.CompItem.prototype);

    vm.createContext(sandbox);
    vm.runInContext(bundleCode, sandbox);

    for (const propName of ['Position', 'Scale', 'Rotation', 'Opacity']) {
      const out = JSON.parse(sandbox.MM_Dispatcher.execute(JSON.stringify({
        id: 'ee_' + propName,
        tool: 'apply_easy_ease',
        arguments: { propertyPath: 'Transform.' + propName, layerIndex: 1 }
      })));
      assert.equal(out.status, 'completed', `${propName} Easy Ease failed: ${JSON.stringify(out)}`);
    }

    // Also test separated Position dimensions
    activePropMap.Position = sepPos;
    const sepOut = JSON.parse(sandbox.MM_Dispatcher.execute(JSON.stringify({
      id: 'ee_sep',
      tool: 'apply_easy_ease',
      arguments: { propertyPath: 'Transform.Position', layerIndex: 1 }
    })));
    assert.equal(sepOut.status, 'completed');
    assert.equal(sepOut.changed, 4);
  });

  it('Destructive tools require approval unless dryRun is true', () => {
    const cfg = { allowedPaths: [os.tmpdir()], currentAccessMode: 'api_edit' };
    for (const tool of ['delete_layer', 'replace_font_everywhere']) {
      const reqLive = validateCommandRequest({ tool, arguments: tool === 'delete_layer' ? { layerIndex: 1 } : { font: 'Vazirmatn-Bold' } }, cfg);
      assert.equal(reqLive.ok, true);
      assert.equal(reqLive.requiresApproval, true, `${tool} should require approval`);

      const reqDry = validateCommandRequest({ tool, arguments: tool === 'delete_layer' ? { layerIndex: 1, dryRun: true } : { font: 'Vazirmatn-Bold', dryRun: true } }, cfg);
      assert.equal(reqDry.ok, true);
      assert.equal(reqDry.requiresApproval, false, `${tool} dryRun should not require approval`);
    }
  });

  it('Local AI harness specs (Antigravity, Claude Code, Codex) are secret-free and stdio cli.js connects using tokens.remote_agent', async () => {
    const specs = buildLocalHarnessSpecs(path.resolve(__dirname, '..'));
    assert.ok(specs.harnesses.antigravity.promptFa.includes('mcp_config.json'));
    assert.ok(specs.harnesses.claude_code.promptFa.includes('claude mcp add musemotion'));
    assert.ok(specs.harnesses.codex.promptFa.includes('codex mcp add musemotion'));
    for (const h of Object.values(specs.harnesses)) {
      assert.equal(/mm_(agt|own|pnl|brd|cmp|oat|ort)_/.test(h.promptFa), false, `${h.id} prompt must not contain tokens`);
      assert.equal(/mm_(agt|own|pnl|brd|cmp|oat|ort)_/.test(h.snippet), false, `${h.id} snippet must not contain tokens`);
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-stdio-'));
    const cfgPath = path.join(tmpDir, 'config.json');
    const ownerTok = 'mm_own_test_owner_0123456789abcdef';
    const agentTok = 'mm_agt_test_agent_0123456789abcdef';
    const bridge = new MuseMotionBridge({
      host: '127.0.0.1',
      port: 0,
      tokens: { owner: ownerTok, remote_agent: agentTok },
      silent: true,
      disableFileLogging: true,
      allowedPaths: [tmpDir],
      privateConfigPath: cfgPath
    });

    try {
      const addr = await bridge.start();
      fs.writeFileSync(cfgPath, JSON.stringify({
        host: '127.0.0.1',
        port: addr.port,
        deviceId: 'default',
        token: ownerTok,
        tokens: { owner: ownerTok, remote_agent: agentTok }
      }), 'utf8');

      // Spawn mcp-server/src/cli.js with NO token in env — must auto-read tokens.remote_agent
      const child = spawn(process.execPath, [path.resolve(__dirname, '..', 'mcp-server', 'src', 'cli.js')], {
        env: { ...process.env, MUSEMOTION_CONFIG: cfgPath, MUSEMOTION_TOKEN: '', MUSEMOTION_AGENT_TOKEN: '' },
        stdio: ['pipe', 'pipe', 'pipe']
      });

      const replies = await new Promise((resolve, reject) => {
        const out = [];
        let buf = '';
        const timer = setTimeout(() => reject(new Error('stdio MCP timed out')), 8000);
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
          buf += chunk;
          let idx;
          while ((idx = buf.indexOf('\n')) !== -1) {
            const line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (!line) continue;
            out.push(JSON.parse(line));
            if (out.length === 3) {
              clearTimeout(timer);
              resolve(out);
            }
          }
        });
        child.on('error', reject);
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) + '\n');
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_bridge_status', arguments: {} } }) + '\n');
      });
      child.kill();

      assert.equal(replies[0].result.serverInfo.name, 'musemotion-after-effects');
      assert.equal(replies[1].result.tools.length, 177);
      assert.equal(replies[2].result.isError, false);
      const statusJson = JSON.parse(replies[2].result.content[0].text);
      assert.equal(statusJson.ok, true);

      // Verify GET /api/commands?id= returns 404 for missing command instead of whole list
      const missingRes = await fetch(`http://127.0.0.1:${addr.port}/api/commands?id=cmd_nonexistent`, {
        headers: { Authorization: `Bearer ${agentTok}` }
      });
      assert.equal(missingRes.status, 404);
    } finally {
      await bridge.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
