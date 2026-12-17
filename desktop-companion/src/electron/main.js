'use strict';

const path = require('node:path');
const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, screen, nativeImage } = require('electron');
const { DesktopCompanionServer } = require('../companion-server');

const EMERGENCY_STOP_SHORTCUT = process.env.MUSEMOTION_EMERGENCY_SHORTCUT || 'CommandOrControl+Shift+Escape';

let overlayWindow = null;
let tray = null;
let companionServer = null;

function createTrayIcon() {
  // Minimal warm orange 16x16 SVG icon data URL for tray/menu bar
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="6" fill="#F97316"/><circle cx="8" cy="8" r="2.5" fill="#FAF7F1"/></svg>';
  return nativeImage.createFromDataURL('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'));
}

function createOverlayWindow() {
  const primary = screen.getPrimaryDisplay();
  const { x, y, width, height } = primary.bounds;

  overlayWindow = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    focusable: false,
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Click-through by default; overlay.js temporarily enables pointer events ONLY when hovering safety controls
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));
}

function rebuildTrayMenu() {
  if (!tray || !companionServer) return;
  const eng = companionServer.engine;
  const mode = eng.policy.accessMode;
  const stopped = eng.guard.emergencyStopped;
  const paused = eng.guard.paused;

  const menu = Menu.buildFromTemplate([
    { label: `MuseMotion Companion · حالت: ${mode}`, enabled: false },
    { label: stopped ? 'وضعیت: توقف اضطراری فعال' : (paused ? 'وضعیت: مکث موقت' : 'وضعیت: فعال'), enabled: false },
    { type: 'separator' },
    {
      label: `توقف اضطراری (${EMERGENCY_STOP_SHORTCUT})`,
      click: () => eng.guard.triggerEmergencyStop('Triggered from system tray.')
    },
    {
      label: paused ? 'ادامه کار (Resume)' : 'مکث (Pause)',
      enabled: !stopped,
      click: () => {
        if (paused) eng.guard.resume();
        else eng.guard.pause('Paused from system tray.');
        rebuildTrayMenu();
      }
    },
    {
      label: 'لغو دسترسی کامل (بازگشت به فقط مشاهده)',
      click: () => {
        eng.policy.setAccessMode('observe_only');
        eng._emitOverlay({ accessMode: 'observe_only', fullAccessExpiresAt: null, narrationFa: 'دسترسی کامل لغو شد.' });
        rebuildTrayMenu();
      }
    },
    { type: 'separator' },
    { label: 'خروج از Companion', click: () => app.quit() }
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(`MuseMotion (${mode})`);
}

app.whenReady().then(async () => {
  companionServer = new DesktopCompanionServer({
    host: '127.0.0.1',
    port: Number(process.env.MUSEMOTION_COMPANION_PORT || 47891),
    token: process.env.MUSEMOTION_COMPANION_TOKEN || process.env.MUSEMOTION_TOKEN || ''
  });
  await companionServer.start();

  createOverlayWindow();
  tray = new Tray(createTrayIcon());
  rebuildTrayMenu();

  companionServer.engine.on('overlay', (state) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('muse:overlay-state', state);
    }
    rebuildTrayMenu();
  });

  // Configurable global Emergency Stop shortcut
  globalShortcut.register(EMERGENCY_STOP_SHORTCUT, () => {
    if (companionServer) {
      companionServer.engine.guard.triggerEmergencyStop('Global Emergency Stop shortcut pressed.');
    }
  });

  ipcMain.on('muse:set-ignore-mouse', (_ev, ignore) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setIgnoreMouseEvents(Boolean(ignore), { forward: true });
    }
  });

  ipcMain.on('muse:control-action', async (_ev, action) => {
    if (!companionServer) return;
    const eng = companionServer.engine;
    if (action === 'emergency_stop') {
      await eng.guard.triggerEmergencyStop('Overlay Emergency Stop button pressed.');
    } else if (action === 'pause') {
      eng.guard.pause('Overlay Pause button pressed.');
    } else if (action === 'resume') {
      eng.guard.resume();
    } else if (action === 'revoke_full_access') {
      eng.policy.setAccessMode('observe_only');
      eng._emitOverlay({ accessMode: 'observe_only', fullAccessExpiresAt: null, narrationFa: 'دسترسی کامل لغو شد.' });
    }
    rebuildTrayMenu();
  });
});

app.on('will-quit', async () => {
  globalShortcut.unregisterAll();
  if (companionServer) await companionServer.stop();
});
