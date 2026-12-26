'use strict';
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const paths = require('./paths');

function defaults() {
  return {
    version: 1,
    general: {
      theme: 'dark',
      accent: '#5b8cff',
      animations: true,
      startWithWindows: false,
      startMinimized: false,
      closeToTray: true,
      restoreOnExit: false,
      alwaysElevated: false,
      language: 'zh-CN',
    },
    probe: {
      enabled: true,
      intervalMs: 2500,
      timeoutMs: 1200,
      useGateway: true,
      speedTestUrl: 'https://speed.cloudflare.com/__down?bytes=15000000',
      targets: [
        { id: 'google', name: 'Google', host: 'google.com', port: 443, category: 'foreign', enabled: true },
        { id: 'youtube', name: 'YouTube', host: 'youtube.com', port: 443, category: 'foreign', enabled: true },
        { id: 'aliyun', name: '阿里云', host: 'aliyun.com', port: 443, category: 'domestic', enabled: true },
        { id: 'netease', name: '网易 163', host: '163.com', port: 443, category: 'domestic', enabled: true },
        { id: 'bilibili', name: '哔哩哔哩', host: 'bilibili.com', port: 443, category: 'domestic', enabled: true },
      ],
    },
    auto: {
      enabled: true,
      global: true,
      perProcess: true,
      improvementMs: 25,
      improvementPct: 15,
      stability: 3,
      cooldownSec: 20,
      exclude: [],
      preferredAdapter: null,
      preferredName: '',
      enforceIntervalSec: 12,
      smartVpn: true,
      priorityOrder: [],
    },
    switcher: {
      preferredMetric: 1,
      otherMetric: 4000,
      manageIpv6: false,
    },
    rules: [],
    bind: {
      watchIntervalMs: 1500,
      autoApplyRules: true,
      autoBindAll: true,
      includeChildren: true,
    },
    tun: {
      enabled: false,
      adapterName: 'Infinity AutoLAN',
      ip: '10.77.0.1',
      prefix: 24,
      mtu: 1500,
      mode: 'rule',
      excludeLan: true,
      dns: '',
    },
    log: {
      level: 'info',
      file: true,
      maxFileMb: 8,
      maxFiles: 6,
      uiBuffer: 4000,
    },
    infinity: {
      baseUrl: 'https://37p7lt87mdv4yo5s604.traesite.cn',
      username: '',
      displayName: '',
      session: '',
      autoVerify: true,
    },
    ui: {
      window: { width: 1220, height: 800, x: null, y: null, maximized: false },
      page: 'dashboard',
      chartPoints: 60,
    },
    update: {
      checkOnStart: true,
      manifestUrls: [
        'https://gitee.com/zssx2026/autolan/raw/main/latest.json',
        'https://raw.githubusercontent.com/zssx-2026/AutoLAN/main/latest.json',
      ],
    },
  };
}

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

function deepMerge(base, patch) {
  if (!isObj(base) || !isObj(patch)) return patch === undefined ? base : patch;
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k of Object.keys(patch)) {
    if (isObj(base[k]) && isObj(patch[k])) out[k] = deepMerge(base[k], patch[k]);
    else out[k] = patch[k];
  }
  return out;
}

class Store extends EventEmitter {
  constructor() {
    super();
    this.dir = paths.ensureDir(paths.userDataDir());
    this.file = path.join(this.dir, 'settings.json');
    this.stateFile = path.join(this.dir, 'state.json');
    this.data = defaults();
    this.state = {};
    this._saveTimer = null;
    this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      this.data = deepMerge(defaults(), parsed);
    } catch (_) {
      this.data = defaults();
    }
    try {
      this.state = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) || {};
    } catch (_) {
      this.state = {};
    }
  }

  get() { return this.data; }

  set(patch) {
    this.data = deepMerge(this.data, patch);
    this.scheduleSave();
    this.emit('changed', this.data);
    return this.data;
  }

  replace(next) {
    const d = defaults();
    this.data = deepMerge(d, next || {});
    this.scheduleSave();
    this.emit('changed', this.data);
    return this.data;
  }

  scheduleSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.saveNow();
    }, 250);
  }

  saveNow() {
    try {
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (e) { /* ignore */ }
  }

  getState() { return this.state; }

  patchState(patch) {
    this.state = { ...this.state, ...patch };
    try {
      const tmp = this.stateFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, this.stateFile);
    } catch (_) { /* ignore */ }
    return this.state;
  }
}

module.exports = { Store, defaults, deepMerge };
