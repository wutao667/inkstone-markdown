const path = require('node:path');
const { build, Platform, Arch } = require('electron-builder');
// Resolve first: recent Electron versions download their binary lazily.
const electronPath = require('electron');
build({
  targets: Platform.WINDOWS.createTarget(process.argv.includes('--dir') ? ['dir'] : ['nsis', 'portable', 'zip'], Arch.x64),
  config: { electronDist: path.dirname(electronPath) }
}).catch(error => { console.error(error); process.exitCode = 1; });
