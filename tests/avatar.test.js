'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');

const { createAvatarSettings } = require('../cep-panel/js/avatar/avatar-settings');
const { createAvatarAssetLoader, ALLOWED_STATES } = require('../cep-panel/js/avatar/avatar-assets');
const { createAvatarStateMachine, STATE_PRIORITY } = require('../cep-panel/js/avatar/avatar-state-machine');
const { createAvatarSpeechBubble } = require('../cep-panel/js/avatar/avatar-speech-bubble');
const { createAvatarEventBridge } = require('../cep-panel/js/avatar/avatar-event-bridge');
const { MuseMotionBridge } = require('../local-bridge/src/bridge-server');
const { MockCepWsClient } = require('./helpers/mock-ae-host');

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

describe('MuseMotion Living Avatar System', () => {
  const DEFAULT_PACK_DIR = path.resolve(__dirname, '../cep-panel/assets/avatar/default');

  it('Default manifest defines all 27 states and real Chow Chow MP4/PNG files exist', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(DEFAULT_PACK_DIR, 'manifest.json'), 'utf8'));
    assert.equal(manifest.id, 'default');
    assert.equal(ALLOWED_STATES.length, 27);
    for (const st of ALLOWED_STATES) {
      assert.ok(manifest.states[st], `Missing state "${st}" in manifest.json`);
    }
    for (const realState of ['idle', 'thinking', 'working', 'loading', 'love', 'surprised', 'sad', 'sleepy']) {
      assert.ok(fs.existsSync(path.join(DEFAULT_PACK_DIR, `${realState}.mp4`)));
      assert.ok(fs.existsSync(path.join(DEFAULT_PACK_DIR, `${realState}.png`)));
    }
  });

  it('Resolves missing state files cleanly via manifest fallback chain and handles corrupt manifests', async () => {
    const loader = createAvatarAssetLoader({
      baseAssetPath: DEFAULT_PACK_DIR,
      storage: createMemoryStorage(),
      readManifestFn: async () => JSON.parse(fs.readFileSync(path.join(DEFAULT_PACK_DIR, 'manifest.json'), 'utf8')),
      fileExistsFn: async (p) => {
        const fname = path.basename(p);
        return fs.existsSync(path.join(DEFAULT_PACK_DIR, fname));
      }
    });

    const loadRes = await loader.loadPack('default');
    assert.equal(loadRes.ok, true);

    // greeting.png does not exist -> falls back to love.mp4
    const greetingAsset = await loader.resolveStateAsset('greeting');
    assert.equal(greetingAsset.isFallback, true);
    assert.equal(greetingAsset.resolvedFromState, 'love');
    assert.equal(greetingAsset.isVideo, true);

    // Corrupt manifest falls back gracefully to SVG without throwing
    const badLoader = createAvatarAssetLoader({
      baseAssetPath: DEFAULT_PACK_DIR,
      storage: createMemoryStorage(),
      readManifestFn: async () => { throw new Error('Unexpected token'); },
      fileExistsFn: async () => false
    });
    const badRes = await badLoader.loadPack('corrupt');
    assert.equal(badRes.ok, false);
    const fallbackAsset = await badLoader.resolveStateAsset('working');
    assert.equal(fallbackAsset.resolvedFromState, 'svg_fallback');
    assert.ok(fallbackAsset.url.startsWith('data:image/svg+xml'));
  });

  it('Supports all 27 states, priority overrides, Emergency Stop, and auto-revert', async () => {
    const sm = createAvatarStateMachine({ idleTimeoutMs: 0 });
    const bridge = createAvatarEventBridge(sm);

    for (const st of ALLOWED_STATES) {
      const r = sm.dispatch({ state: st, force: true });
      assert.equal(r.accepted, true);
      assert.equal(sm.getState().state, st);
    }

    // Connect -> listening baseline, Dry Run -> thinking -> talking
    bridge.onConnected();
    assert.equal(sm.getState().state, 'success');
    bridge.onCommandReceived({ tool: 'set_font', arguments: { dryRun: true } });
    assert.equal(sm.getState().state, 'thinking');
    bridge.onCommandFinished({ tool: 'set_font' }, { status: 'completed', dryRun: true, plannedChanges: 12 });
    assert.equal(sm.getState().state, 'talking');

    // Working with progress %
    bridge.onCommandProgress(42, 'در حال تغییر فونت‌ها…');
    assert.equal(sm.getState().state, 'working');
    assert.equal(sm.getState().progress, 42);

    // Approval locks lower priorities
    bridge.onApprovalRequired({ tool: 'save_project' }, 1);
    assert.equal(sm.getState().state, 'waiting_approval');
    const blocked = sm.dispatch({ state: 'happy' });
    assert.equal(blocked.accepted, false);
    assert.equal(blocked.reason, 'blocked_by_approval');
    bridge.onApprovalCleared();

    // Emergency stop has highest priority (110)
    bridge.onEmergencyStop(true);
    assert.equal(sm.getState().state, 'emergency_stopped');
    assert.equal(sm.getState().priority, STATE_PRIORITY.emergency_stopped);
    const blockedByStop = sm.dispatch({ state: 'excited' });
    assert.equal(blockedByStop.accepted, false);
    bridge.onEmergencyStop(false);
    assert.equal(sm.getState().state, 'listening');

    // Temporary state auto-reverts to baseline
    sm.dispatch({ state: 'happy', durationMs: 40, force: true });
    assert.equal(sm.getState().state, 'happy');
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(sm.getState().state, 'listening');

    sm.destroy();
  });

  it('Maps command outcomes to excited, confused, sad, and sleepy accurately', () => {
    const sm = createAvatarStateMachine({ idleTimeoutMs: 0 });
    const bridge = createAvatarEventBridge(sm);

    bridge.onDisconnected('closed');
    assert.equal(sm.getState().state, 'sleepy');

    bridge.onCommandFinished({ tool: 'set_font' }, { status: 'completed', changed: 10, skipped: 0 });
    assert.equal(sm.getState().state, 'excited');

    bridge.onCommandFinished({ tool: 'set_font' }, { status: 'completed', changed: 5, skipped: 2, warnings: ['2 locked'] });
    assert.equal(sm.getState().state, 'confused');

    bridge.onCommandFinished({ tool: 'set_font' }, { status: 'failed', error: { code: 'NO_ACTIVE_COMP', message: 'No comp' } });
    assert.equal(sm.getState().state, 'sad');

    sm.destroy();
  });

  it('Persists user settings and handles technical-only vs personality speech bubble', () => {
    const storage = createMemoryStorage();
    const settings1 = createAvatarSettings(storage);
    assert.equal(settings1.getAll().enabled, true);
    assert.equal(settings1.getAll().soundEnabled, false);

    settings1.update({
      enabled: false,
      size: 'large',
      reducedMotion: true,
      animationsEnabled: false,
      personalityMessages: false
    });

    // Reload from same storage simulates reopening After Effects
    const settings2 = createAvatarSettings(storage);
    assert.equal(settings2.getAll().enabled, false);
    assert.equal(settings2.getAll().size, 'large');
    assert.equal(settings2.getAll().reducedMotion, true);
    assert.equal(settings2.getAll().animationsEnabled, false);
    assert.equal(settings2.getAll().personalityMessages, false);

    const bubble = createAvatarSpeechBubble();
    const techView = bubble.render(
      { state: 'working', message: 'دست نزن به چیزی!', technicalMessage: 'در حال اجرا: set_font', progress: 50 },
      settings2.getAll()
    );
    assert.equal(techView.visible, false); // Because enabled=false

    settings2.update({ enabled: true });
    const techVisible = bubble.render(
      { state: 'working', message: 'دست نزن به چیزی!', technicalMessage: 'در حال اجرا: set_font', progress: 50 },
      settings2.getAll()
    );
    assert.equal(techVisible.visible, true);
    assert.equal(techVisible.message, 'در حال اجرا: set_font (50٪)');
  });

  it('Handles 200 rapid state transitions cleanly without error or timer leaks', () => {
    const sm = createAvatarStateMachine({ idleTimeoutMs: 0 });
    for (let i = 0; i < 200; i++) {
      const st = ALLOWED_STATES[i % ALLOWED_STATES.length];
      sm.dispatch({ state: st, durationMs: 500, progress: i % 101, force: true });
    }
    assert.ok(ALLOWED_STATES.includes(sm.getState().state));
    sm.destroy();
  });

  it('Bridge routes Avatar API tools as avatar_command without touching AE and validates allowlist', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-avatar-bridge-'));
    const TOKEN = 'mm_tok_avatar_test_123456';
    const bridge = new MuseMotionBridge({
      host: '127.0.0.1',
      port: 0,
      token: TOKEN,
      accessLevel: 'read_only',
      disableFileLogging: true,
      silent: true,
      frameTempDir: path.join(tmpDir, 'frames'),
      allowedPaths: [tmpDir],
      privateConfigPath: path.join(tmpDir, 'cfg.json')
    });

    const info = await bridge.start();
    const baseUrl = `${info.protocol}://${info.host}:${info.port}`;
    const wsUrl = `ws://${info.host}:${info.port}/ws/panel`;
    const panel = new MockCepWsClient(wsUrl, { token: TOKEN });

    panel.on('message', (msg) => {
      if (msg.type === 'avatar_command') {
        panel.sendJson({ type: 'command_ack', id: msg.command.id });
        panel.sendJson({
          type: 'command_result',
          id: msg.command.id,
          result: {
            id: msg.command.id,
            status: 'completed',
            summary: `Avatar tool ${msg.command.tool} applied.`,
            changed: 1,
            skipped: 0,
            warnings: [],
            details: [],
            data: { state: msg.command.arguments.state || 'idle' }
          }
        });
      }
    });

    try {
      await panel.connect();

      // Rejects unknown avatar state
      const invalidRes = await fetch(`${baseUrl}/api/commands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MuseMotion-Token': TOKEN },
        body: JSON.stringify({ tool: 'set_avatar_state', arguments: { state: 'evil_state' } })
      });
      assert.equal(invalidRes.status, 400);

      // Valid avatar command succeeds even in read_only mode
      const okRes = await fetch(`${baseUrl}/api/commands?wait=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MuseMotion-Token': TOKEN },
        body: JSON.stringify({
          tool: 'set_avatar_state',
          arguments: { state: 'working', message: 'در حال اجرا...', progress: 75 }
        })
      });
      assert.equal(okRes.status, 200);
      const okJson = await okRes.json();
      assert.equal(okJson.command.status, 'completed');
      assert.equal(okJson.command.result.data.state, 'working');
    } finally {
      panel.close();
      await bridge.stop();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Exports all 6 Avatar globals onto window even when CEP --enable-nodejs defines module', () => {
    const avatarDir = path.resolve(__dirname, '../cep-panel/js/avatar');
    const files = [
      'avatar-settings.js',
      'avatar-assets.js',
      'avatar-state-machine.js',
      'avatar-speech-bubble.js',
      'avatar-event-bridge.js',
      'avatar-view.js'
    ];
    const sandbox = {
      window: null,
      module: { exports: {} },
      exports: {},
      setTimeout,
      clearTimeout
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);

    for (const f of files) {
      const code = fs.readFileSync(path.join(avatarDir, f), 'utf8');
      vm.runInContext(code, sandbox);
    }

    assert.equal(typeof sandbox.MuseMotionAvatarSettings.create, 'function');
    assert.equal(typeof sandbox.MuseMotionAvatarAssets.create, 'function');
    assert.equal(typeof sandbox.MuseMotionAvatarStateMachine.create, 'function');
    assert.equal(typeof sandbox.MuseMotionAvatarSpeechBubble.create, 'function');
    assert.equal(typeof sandbox.MuseMotionAvatarEventBridge.create, 'function');
    assert.equal(typeof sandbox.MuseMotionAvatarView.create, 'function');

    const sm = sandbox.MuseMotionAvatarStateMachine.create({ idleTimeoutMs: 0 });
    assert.equal(sm.dispatch({ state: 'present', force: true }).accepted, true);
    assert.equal(sm.getState().state, 'idle');
    assert.equal(sm.dispatch({ state: 'waiting_approval' }).accepted, true);
    assert.equal(sm.getState().state, 'waiting_approval');
    assert.equal(sm.dispatch({ state: 'error', force: true }).accepted, true);
    assert.equal(sm.getState().state, 'error');
    assert.equal(sm.dispatch({ state: 'offline', force: true }).accepted, true);
    assert.equal(sm.getState().state, 'offline');
    sm.destroy();
  });
});
