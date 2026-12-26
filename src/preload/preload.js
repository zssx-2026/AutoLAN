'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const ON_CHANNELS = [
  'adapters', 'probes', 'state', 'settings', 'settings:replaced', 'processes', 'logs', 'logs:clear',
  'toast', 'infinity', 'tun', 'info', 'update', 'navigate', 'win:state',
];

contextBridge.exposeInMainWorld('autolan', {
  init: () => invoke('ui:init'),
  settings: {
    get: () => invoke('settings:get'),
    set: (patch) => invoke('settings:set', patch),
    reset: () => invoke('settings:reset'),
  },
  win: {
    minimize: () => invoke('win:minimize'),
    maximize: () => invoke('win:maximize'),
    close: () => invoke('win:close'),
    isMaximized: () => invoke('win:isMaximized'),
  },
  adapters: { refresh: () => invoke('adapters:refresh') },
  probes: {
    now: () => invoke('probes:now'),
    speed: (guid) => invoke('probes:speed', guid),
  },
  switcher: {
    preferred: (guid) => invoke('switch:preferred', guid),
    restore: () => invoke('switch:restore'),
    reorder: (order) => invoke('switch:reorder', order),
  },
  rules: {
    save: (rules) => invoke('rules:save', rules),
    applyNow: () => invoke('rules:applyNow'),
  },
  procs: {
    list: () => invoke('procs:list'),
    bind: (payload) => invoke('procs:bind', payload),
    launch: (payload) => invoke('procs:launch', payload),
    icon: (p) => invoke('process:icon', p),
    unbindNote: (pid) => invoke('procs:unbindNote', pid),
  },
  dialog: {
    pickExe: () => invoke('dialog:pickExe'),
    saveLogs: () => invoke('dialog:saveLogs'),
  },
  logs: {
    openDir: () => invoke('log:openDir'),
    clear: () => invoke('log:clear'),
    pause: (v) => invoke('log:pause', v),
  },
  infinity: {
    login: (username, password) => invoke('infinity:login', { username, password }),
    login2fa: (ticket, code) => invoke('infinity:2fa', { ticket, code }),
    signup: (body) => invoke('infinity:signup', body),
    logout: () => invoke('infinity:logout'),
    verify: () => invoke('infinity:verify'),
  },
  tun: {
    start: () => invoke('tun:start'),
    stop: () => invoke('tun:stop'),
    status: () => invoke('tun:status'),
  },
  driver: {
    install: () => invoke('driver:install'),
    uninstall: () => invoke('driver:uninstall'),
  },
  update: { check: () => invoke('update:check') },
  app: {
    info: () => invoke('app:info'),
    quit: () => invoke('app:quit'),
    openExternal: (url) => invoke('app:openExternal', url),
    relaunchElevated: () => invoke('app:relaunchElevated'),
    elevatePersist: () => invoke('app:elevatePersist'),
    openPath: (p) => invoke('app:openPath', p),
  },
  on: (channel, cb) => {
    if (!ON_CHANNELS.includes(channel)) return () => {};
    const handler = (_e, data) => cb(data);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
