'use strict';

const { MockDesktopDriver } = require('./mock-driver');
const { LinuxX11Driver } = require('./linux-driver');
const { Win32DesktopDriver } = require('./win32-driver');
const { DarwinDesktopDriver } = require('./darwin-driver');

function createDesktopDriver(mode = 'auto', options = {}) {
  if (mode === 'mock') return new MockDesktopDriver(options);
  const plat = mode === 'auto' ? process.platform : mode;
  if (plat === 'win32') return new Win32DesktopDriver(options);
  if (plat === 'darwin') return new DarwinDesktopDriver(options);
  if (plat === 'linux') return new LinuxX11Driver(options);
  return new MockDesktopDriver(options);
}

module.exports = {
  createDesktopDriver,
  MockDesktopDriver,
  LinuxX11Driver,
  Win32DesktopDriver,
  DarwinDesktopDriver
};
