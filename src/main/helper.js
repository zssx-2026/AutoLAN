'use strict';
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const paths = require('./paths');

let logger = null;
function setLogger(l) { logger = l; }

function runRaw(args, opts = {}) {
  return new Promise((resolve, reject) => {
    const exe = paths.helperPath();
    if (!fs.existsSync(exe)) {
      reject(new Error('helper not found: ' + exe));
      return;
    }
    const child = spawn(exe, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, AUTOLAN_CFG_DIR: paths.bindingCfgDir() },
    });
    let out = '';
    let err = '';
    let finished = false;
    const timeout = opts.timeoutMs || 15000;
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        try { child.kill(); } catch (_) { /* ignore */ }
        reject(new Error(`helper timeout (${args[0]})`));
      }
    }, timeout);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

function parseJsonLine(out) {
  if (!out) return null;
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try { return JSON.parse(lines[i]); } catch (_) { /* keep looking */ }
  }
  return null;
}

async function run(args, opts = {}) {
  try {
    const r = await runRaw(args, opts);
    const json = parseJsonLine(r.out);
    if (opts.raw) return { ...r, json };
    if (json) return { ...json, _code: r.code };
    return { ok: r.code === 0, _code: r.code, _raw: r.out, _err: r.err };
  } catch (e) {
    if (logger) logger.warn('helper', `helper ${args[0]} failed: ${e.message}`);
    return { ok: false, error: e.message };
  }
}

const helper = {
  setLogger,
  run,
  runRaw,
  parseJsonLine,
  adapters: () => run(['adapters'], { timeoutMs: 8000 }),
  metric: (ifIndex, metric, auto, v6) => run(['metric', String(ifIndex), String(metric), auto ? '1' : '0', v6 ? 'v6' : 'v4'], { timeoutMs: 8000 }),
  best: (ip = '1.1.1.1') => run(['best', ip], { timeoutMs: 5000 }),
  procs: () => run(['procs'], { timeoutMs: 8000 }),
  inject: (pid, dllDir, ip, ifIndex, ipv6) => run(['inject', String(pid), dllDir, ip || '0.0.0.0', String(ifIndex || 0), ipv6 || '-'], { timeoutMs: 12000 }),
  launch: (dllDir, ip, ifIndex, ipv6, exe, args = []) => run(['launch', dllDir, ip || '0.0.0.0', String(ifIndex || 0), ipv6 || '-', '--', exe, ...args], { timeoutMs: 15000 }),
  dpapiProtect: async (text) => {
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    const r = await run(['dpapi-protect', b64], { timeoutMs: 6000 });
    return r.ok ? r.data : '';
  },
  dpapiUnprotect: async (data) => {
    if (!data) return '';
    const r = await run(['dpapi-unprotect', data], { timeoutMs: 6000 });
    if (!r.ok || !r.data) return '';
    try { return Buffer.from(r.data, 'base64').toString('utf8'); } catch (_) { return ''; }
  },
  adapterHost: (name, ip, prefix, wintunPath) => run(['adapter-host', name, ip, String(prefix), wintunPath], { timeoutMs: 9000 }),
  adapterRemove: (name, wintunPath) => run(['adapter-remove', name, wintunPath], { timeoutMs: 8000 }),
  driverInstall: (windivertDir) => run(['driver-install', path.join(windivertDir, 'InfinityAutoLANDriver.dll')], { timeoutMs: 15000 }),
  driverUninstall: () => run(['driver-uninstall'], { timeoutMs: 12000 }),
};

module.exports = helper;
