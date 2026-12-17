'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('MuseOverlayApi', {
  onState: (cb) => {
    if (typeof cb === 'function') {
      ipcRenderer.on('muse:overlay-state', (_ev, state) => cb(state));
    }
  },
  setIgnoreMouse: (ignore) => {
    ipcRenderer.send('muse:set-ignore-mouse', Boolean(ignore));
  },
  sendControl: (action) => {
    if (['emergency_stop', 'pause', 'resume', 'revoke_full_access'].includes(action)) {
      ipcRenderer.send('muse:control-action', action);
    }
  }
});
