'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const { validateSafePath, constantTimeTokenMatch } = require('../local-bridge/src/security');
const { redactValue, redactString } = require('../local-bridge/src/logger');
const { TOOL_CATALOG, validateCommandRequest } = require('../local-bridge/src/tools/catalog');
const { loadConfig } = require('../local-bridge/src/config');
const { MuseMotionMcpServer } = require('../mcp-server/src/server');
const { createMockAeContext } = require('./helpers/mock-ae-host');
const { getCepExtensionTargetDir, cleanupPreviousVersions } = require('../scripts/install-cep');
const { runAutoSetup } = require('../scripts/setup');
const { hasGitRepo } = require('../scripts/update');
const { protectDistDirectory } = require('../scripts/protect');

describe('MuseMotion Security & Unit Verification', () => {
  it('Catalog contains all 183 allowlisted AE + Audio + Plugin + Avatar + Computer Use tools and MCP exposes 187 tools total', () => {
    assert.equal(Object.keys(TOOL_CATALOG).length, 183);
    const mcp = new MuseMotionMcpServer({ bridgeUrl: 'http://127.0.0.1:47890', token: 'mm_agt_abc' });
    assert.equal(mcp.getMcpTools().length, 187);
  });

  it('Redacts tokens and secrets from logs', () => {
    const raw = 'Authorization Bearer my_secret_token and mm_tok_0123456789abcdef0123456789abcdef';
    const redacted = redactString(raw);
    assert.ok(!redacted.includes('my_secret_token'));
    assert.ok(!redacted.includes('0123456789abcdef'));

    const obj = redactValue({
      token: 'mm_tok_secret',
      headers: { Authorization: 'Bearer xyz', 'X-MuseMotion-Token': 'abc' },
      frameBase64: 'AAAA',
      safeField: 'hello'
    });
    assert.equal(obj.token, '[REDACTED]');
    assert.equal(obj.headers.Authorization, '[REDACTED]');
    assert.equal(obj.headers['X-MuseMotion-Token'], '[REDACTED]');
    assert.equal(obj.frameBase64, '[REDACTED]');
    assert.equal(obj.safeField, 'hello');
  });

  it('Blocks path traversal, UNC paths, and system directories', () => {
    const allowed = [path.join(os.tmpdir(), 'mm-safe')];
    assert.equal(validateSafePath('\\\\evil-server\\share\\out.mov', allowed).ok, false);
    assert.equal(validateSafePath('C:\\Windows\\System32\\bad.aep', allowed).ok, false);
    assert.equal(validateSafePath('/etc/passwd', allowed).ok, false);
    assert.equal(validateSafePath(path.join(os.tmpdir(), 'mm-safe', '..', 'outside.mov'), allowed).ok, false);

    const good = validateSafePath(path.join(os.tmpdir(), 'mm-safe', 'render.mov'), allowed);
    assert.equal(good.ok, true);
  });

  it('Refuses unencrypted non-loopback HTTP binding', () => {
    assert.throws(() => loadConfig({ host: '0.0.0.0', tls: { enabled: false } }), /Security block/);
  });

  it('Uses constant-time token comparison accurately', () => {
    assert.equal(constantTimeTokenMatch('mm_tok_12345', 'mm_tok_12345'), true);
    assert.equal(constantTimeTokenMatch('mm_tok_12345', 'mm_tok_12346'), false);
    assert.equal(constantTimeTokenMatch('short', 'mm_tok_12345'), false);
    assert.equal(constantTimeTokenMatch('', 'mm_tok_12345'), false);
  });

  it('Validates strict schemas and rejects unknown arguments', () => {
    const cfg = { allowedPaths: [os.tmpdir()] };
    const badArg = validateCommandRequest({
      tool: 'set_font',
      arguments: { font: 'Vazirmatn-Bold', unknownInjected: true }
    }, cfg);
    assert.equal(badArg.ok, false);
    assert.equal(badArg.code, 'VALIDATION_ERROR');
  });

  it('Executes effects, keyframes, and easy ease cleanly in ES3 ExtendScript', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-es3-'));
    try {
      const ae = createMockAeContext(tmp);
      let res = ae.execute({
        id: 'c1',
        tool: 'add_effect',
        arguments: { layerIndex: 1, effectName: 'ADBE Gaussian Blur 2' }
      });
      assert.equal(res.status, 'completed');
      assert.equal(res.changed, 1);

      res = ae.execute({
        id: 'c2',
        tool: 'add_keyframe',
        arguments: { layerIndex: 1, propertyPath: 'Transform.Position', time: 0, value: [100, 200] }
      });
      assert.equal(res.status, 'completed');

      res = ae.execute({
        id: 'c3',
        tool: 'apply_easy_ease',
        arguments: { layerIndex: 1, propertyPath: 'Transform.Position', influence: 50 }
      });
      assert.equal(res.status, 'completed');
      assert.equal(res.changed, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Resolves cross-platform CEP extension target directories accurately', () => {
    const winDir = getCepExtensionTargetDir('win32', { APPDATA: 'C:\\Users\\Demo\\AppData\\Roaming' });
    assert.ok(winDir.includes('Adobe') && winDir.endsWith('MuseMotion'));

    const macDir = getCepExtensionTargetDir('darwin', {}, '/Users/demo');
    assert.equal(macDir, path.join('/Users/demo', 'Library', 'Application Support', 'Adobe', 'CEP', 'extensions', 'MuseMotion'));
  });

  it('Automated setup generates separated least-privilege tokens and MCP uses remote_agent token', () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-setup-'));
    try {
      const result = runAutoSetup({
        dryRun: false,
        skipCepInstall: true,
        skipUpdate: true,
        startBridge: false,
        homeDir: tmpHome
      });
      assert.equal(result.tokenGenerated, true);
      assert.ok(fs.existsSync(result.configPath));
      assert.ok(fs.existsSync(result.mcpOutPath));

      const cfg = JSON.parse(fs.readFileSync(result.configPath, 'utf8'));
      const mcpCfg = JSON.parse(fs.readFileSync(result.mcpOutPath, 'utf8'));
      assert.ok(cfg.token.startsWith('mm_own_'));
      assert.ok(cfg.tokens.remote_agent.startsWith('mm_agt_'));
      assert.ok(cfg.tokens.panel.startsWith('mm_pnl_'));
      assert.ok(cfg.tokens.desktop_companion.startsWith('mm_cmp_'));
      assert.notEqual(cfg.tokens.remote_agent, cfg.token);
      assert.equal(mcpCfg.mcpServers['musemotion-after-effects'].env.MUSEMOTION_TOKEN, cfg.tokens.remote_agent);

      // Re-running setup preserves existing token (idempotent setup)
      const second = runAutoSetup({
        dryRun: false,
        skipCepInstall: true,
        skipUpdate: true,
        startBridge: false,
        homeDir: tmpHome
      });
      assert.equal(second.tokenGenerated, false);
      assert.equal(typeof hasGitRepo(), 'boolean');
    } finally {
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('Discovers installed 3rd-party plugins, inspects parameters, and applies effect chains', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-plugins-'));
    try {
      const ae = createMockAeContext(tmp);
      const listRes = ae.execute({ id: 'p1', tool: 'list_installed_effects', arguments: { search: 'glow' } });
      assert.equal(listRes.status, 'completed');
      assert.equal(listRes.data.effects.length, 2);

      const probeRes = ae.execute({ id: 'p2', tool: 'inspect_effect_parameters', arguments: { probeEffectName: 'ADBE Gaussian Blur 2' } });
      assert.equal(probeRes.status, 'completed');
      assert.equal(probeRes.data.parameters.length, 1);
      assert.equal(probeRes.data.parameters[0].name, 'Blurriness');

      const chainRes = ae.execute({
        id: 'p3',
        tool: 'apply_effect_chain',
        arguments: {
          layerIndex: 1,
          effects: [{ effectName: 'ADBE Gaussian Blur 2', properties: { Blurriness: 18 } }]
        }
      });
      assert.equal(chainRes.status, 'completed');
      assert.equal(chainRes.changed, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Protects dist build by stripping .debug/.map, enforcing CSP, and removing legacy installs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-protect-'));
    try {
      // Test legacy version cleanup
      const fakeAppData = path.join(tmp, 'AppData');
      const legacyDir = path.join(fakeAppData, 'Adobe', 'CEP', 'extensions', 'MuseMotion-old');
      fs.mkdirSync(legacyDir, { recursive: true });
      const removed = cleanupPreviousVersions({
        dryRun: false,
        platform: 'win32',
        env: { APPDATA: fakeAppData, 'ProgramFiles(x86)': path.join(tmp, 'PF86') },
        homeDir: tmp
      });
      assert.equal(removed.length, 1);
      assert.equal(fs.existsSync(legacyDir), false);

      // Fail-closed: rejects HTML without CSP meta tag
      const badDist = path.join(tmp, 'dist-bad');
      fs.mkdirSync(badDist, { recursive: true });
      fs.writeFileSync(path.join(badDist, 'index.html'), '<html><body></body></html>');
      assert.throws(() => protectDistDirectory(badDist), /Content-Security-Policy/);

      // Test dist protection removes .debug + .map and minifies musemotion.bundle.jsx when CSP is present
      const fakeDist = path.join(tmp, 'dist-cep');
      fs.mkdirSync(path.join(fakeDist, 'jsx'), { recursive: true });
      fs.writeFileSync(path.join(fakeDist, '.debug'), '<xml/>');
      fs.writeFileSync(path.join(fakeDist, 'bundle.js.map'), '{}');
      fs.writeFileSync(
        path.join(fakeDist, 'index.html'),
        '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\';"></head><body></body></html>'
      );
      fs.writeFileSync(path.join(fakeDist, 'jsx', 'musemotion.bundle.jsx'), '/* secret */ function MuseMotion_Ping(){ return "ok"; }');
      protectDistDirectory(fakeDist);
      assert.equal(fs.existsSync(path.join(fakeDist, '.debug')), false);
      assert.equal(fs.existsSync(path.join(fakeDist, 'bundle.js.map')), false);
      const minified = fs.readFileSync(path.join(fakeDist, 'jsx', 'musemotion.bundle.jsx'), 'utf8');
      assert.ok(!minified.includes('/* secret */'));
      assert.ok(minified.includes('MuseMotion_Ping'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('Accepts empty {}, omitted, or null arguments for no-argument tools', () => {
    const cfg = { allowedPaths: [os.tmpdir()] };
    for (const tool of ['get_project_info', 'get_avatar_state', 'list_compositions', 'list_project_assets']) {
      assert.equal(validateCommandRequest({ tool, arguments: {} }, cfg).ok, true, `${tool} with {}`);
      assert.equal(validateCommandRequest({ tool }, cfg).ok, true, `${tool} with omitted arguments`);
      assert.equal(validateCommandRequest({ tool, arguments: null }, cfg).ok, true, `${tool} with null arguments`);
    }
  });

  it('Protects dist/cep-panel without breaking JS syntax (regression for regex minification bug)', () => {
    const vm = require('node:vm');
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-dist-syntax-'));
    try {
      const srcCep = path.resolve(__dirname, '../cep-panel');
      fs.cpSync(srcCep, tmpOut, { recursive: true });
      protectDistDirectory(tmpOut);
      const walk = (d) => {
        for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, ent.name);
          if (ent.isDirectory()) walk(full);
          else if (ent.name.endsWith('.js')) {
            const code = fs.readFileSync(full, 'utf8');
            new vm.Script(code, { filename: full });
          }
        }
      };
      walk(tmpOut);
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  });
});
