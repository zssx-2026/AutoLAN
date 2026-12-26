'use strict';
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

const ROOT = path.join(__dirname, '..', '..');

function userDataDir() {
  if (process.env.AUTOLAN_DATA_DIR) return process.env.AUTOLAN_DATA_DIR;
  const base = process.env.APPDATA || path.join(require('os').homedir(), 'AppData', 'Roaming');
  return path.join(base, 'Infinity', 'AutoLAN');
}

function nativeDir() {
  const candidates = [
    process.env.AUTOLAN_NATIVE_DIR,
    process.resourcesPath ? path.join(process.resourcesPath, 'native') : null,
    path.join(ROOT, 'resources', 'native'),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(path.join(c, 'autolan-helper.exe'))) return c;
    } catch (_) { /* ignore */ }
  }
  return candidates[candidates.length - 1];
}

function driversDir() {
  const candidates = [
    process.env.AUTOLAN_DRIVERS_DIR,
    process.resourcesPath ? path.join(process.resourcesPath, 'drivers') : null,
    path.join(ROOT, 'resources', 'drivers'),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(path.join(c, 'InfinityAutoLANAdapter.dll'))) return c;
    } catch (_) { /* ignore */ }
  }
  return candidates[candidates.length - 1];
}

function iconPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'icon.ico') : null,
    path.join(ROOT, 'resources', 'icon.ico'),
  ].filter(Boolean);
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch (_) { /* ignore */ }
  }
  return candidates[candidates.length - 1];
}

function ensureDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { /* ignore */ }
  return dir;
}

function logDir() {
  return ensureDir(path.join(userDataDir(), 'logs'));
}

function bindingCfgDir() {
  if (process.env.AUTOLAN_CFG_DIR) return ensureDir(process.env.AUTOLAN_CFG_DIR);
  const programData = process.env.ProgramData || 'C:\\ProgramData';
  return ensureDir(path.join(programData, 'Infinity', 'AutoLAN', 'bindings'));
}

module.exports = {
  ROOT,
  userDataDir,
  nativeDir,
  driversDir,
  iconPath,
  logDir,
  bindingCfgDir,
  ensureDir,
  helperPath: () => path.join(nativeDir(), 'autolan-helper.exe'),
  hookDir: () => nativeDir(),
  wintunPath: () => path.join(driversDir(), 'InfinityAutoLANAdapter.dll'),
  windivertDir: () => driversDir(),
};
