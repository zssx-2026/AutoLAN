'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const paths = require('./paths');
const { Store } = require('./store');
const { Logger } = require('./logger');
const helper = require('./helper');
const { AdapterService } = require('./adapters');
const { ProbeService } = require('./probes');
const { Switcher } = require('./switcher');
const { BindingService, matchPattern } = require('./bindings');
const { InfinityClient } = require('./infinity');
const { TunService } = require('./tun');
const { checkForUpdates } = require('./updater');

app.setName('Infinity AutoLAN');
try { app.setPath('userData', paths.userDataDir()); } catch (_) { /* ignore */ }

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

const store = new Store();
const logger = new Logger();
logger.configure(store.get().log);
helper.setLogger(logger);

const adapters = new AdapterService(logger);
const probes = new ProbeService(adapters, store, logger);
const switcher = new Switcher(store, adapters, probes, logger);
const bindings = new BindingService(store, adapters, probes, switcher, logger);
const infinity = new InfinityClient(store, logger);
const tun = new TunService(store, logger);

let win = null;
let tray = null;
let quitting = false;
let info = { version: app.getVersion(), packaged: app.isPackaged, elevated: false, platform: process.platform, userData: paths.userDataDir(), logs: paths.logDir(), nativeDir: paths.nativeDir(), driversDir: paths.driversDir(), skipElevationPrompt: process.argv.includes('--skip-elevation') || process.argv.includes('--no-elevate') };

/* ---------------- helpers ---------------- */
function send(channel, payload) {
  try { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); } catch (_) { /* ignore */ }
}

function relaunchElevated() {
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const baseArgs = app.isPackaged ? [] : [`"${app.getAppPath()}"`];
  const params = baseArgs.concat(['--elevated', '--minimized']).join(' ');
  logger.info('app', '正在请求管理员权限重启…');
  try {
    const child = spawn(paths.helperPath(), ['elevate', exe, params], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch (e) {
    logger.error('app', '请求提权失败: ' + e.message);
  }
  quitting = true;
  setTimeout(() => { try { app.quit(); } catch (_) { /* ignore */ } process.exit(0); }, 250);
  return { ok: true };
}

function startNativeChecks() {
  helper.run(['iselevated'], { timeoutMs: 5000 }).then((r) => {
    info.elevated = !!(r && r.elevated);
    if (!info.elevated) {
      logger.warn('app', '当前未以管理员身份运行：接口度量切换、驱动安装可能失败');
      if (store.get().general.alwaysElevated && !process.argv.includes('--no-elevate') && !process.argv.includes('--skip-elevation')) {
        relaunchElevated();
        return;
      }
    } else {
      logger.info('app', '已以管理员身份运行');
    }
    send('info', info);
    refreshTray();
  }).catch(() => { /* ignore */ });
}

/* ---------------- window ---------------- */
function createWindow() {
  const wcfg = store.get().ui.window || {};
  const bounds = { width: wcfg.width || 1220, height: wcfg.height || 800 };
  if (Number.isFinite(wcfg.x) && Number.isFinite(wcfg.y)) {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const wa = d.workArea;
      return wcfg.x >= wa.x - 50 && wcfg.y >= wa.y - 50 && wcfg.x < wa.x + wa.width - 100 && wcfg.y < wa.y + wa.height - 100;
    });
    if (visible) { bounds.x = wcfg.x; bounds.y = wcfg.y; }
  }
  win = new BrowserWindow({
    ...bounds,
    minWidth: 1020,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#070b15',
    title: 'Infinity AutoLAN',
    icon: paths.iconPath(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    if (wcfg.maximized) win.maximize();
    if (!process.argv.includes('--minimized') && !store.get().general.startMinimized) win.show();
    refreshTray();
  });
  win.on('maximize', () => send('win:state', { maximized: true }));
  win.on('unmaximize', () => send('win:state', { maximized: false }));
  let saveTimer = null;
  const saveBounds = () => {
    if (!win || win.isDestroyed()) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!win || win.isDestroyed() || win.isMinimized()) return;
      const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
      store.set({ ui: { window: { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() } } });
    }, 400);
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('maximize', saveBounds);
  win.on('unmaximize', saveBounds);
  win.on('close', (e) => {
    if (!quitting && store.get().general.closeToTray) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { win = null; });
}

function showWindow(page) {
  if (!win) createWindow();
  if (page) store.set({ ui: { page } });
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (page) send('navigate', page);
}

/* ---------------- tray ---------------- */
function trayIcon() {
  let img = nativeImage.createFromPath(paths.iconPath());
  if (img.isEmpty()) {
    img = nativeImage.createEmpty();
  } else {
    img = img.resize({ width: 16, height: 16 });
  }
  return img;
}

function refreshTray() {
  try {
    if (!tray) {
      tray = new Tray(trayIcon());
      tray.on('click', () => showWindow());
      tray.on('double-click', () => showWindow());
    }
    const s = store.get();
    const pref = switcher.preferredGuid ? adapters.get(switcher.preferredGuid) : null;
    const st = pref ? probes.getStats(pref.guid) : null;
    const tip = pref
      ? `Infinity AutoLAN — 优先: ${pref.name}${st && st.rtt != null ? ' · ' + st.rtt.toFixed(0) + 'ms' : ''}`
      : 'Infinity AutoLAN — 自动选择';
    tray.setToolTip(tip.slice(0, 120));
    const cands = adapters.candidates(s);
    const submenu = cands.map((a) => ({
      label: `${a.name}${switcher.preferredGuid === a.guid ? '  ✓' : ''}`,
      click: () => { switcher.applyPreferred(a.guid, 'tray').then(() => refreshTray()); },
    }));
    if (!submenu.length) submenu.push({ label: '（无可用适配器）', enabled: false });
    const menu = Menu.buildFromTemplate([
      { label: '打开 Infinity AutoLAN', click: () => showWindow() },
      { type: 'separator' },
      { label: '自动优先切换', type: 'checkbox', checked: !!s.auto.enabled && !!s.auto.global, click: (item) => updateSettings({ auto: { enabled: item.checked, global: item.checked } }) },
      { label: '优先网络', submenu },
      { label: '恢复系统默认路由度量', click: () => switcher.restore('tray').then(() => refreshTray()) },
      { type: 'separator' },
      { label: '退出', click: () => quitApp() },
    ]);
    tray.setContextMenu(menu);
  } catch (e) {
    logger.debug('tray', 'tray error: ' + e.message);
  }
}

function quitApp() {
  quitting = true;
  try { store.saveNow(); } catch (_) { /* ignore */ }
  if (store.get().general.restoreOnExit) {
    switcher.restore('exit').finally(() => { app.quit(); });
  } else {
    app.quit();
  }
}

/* ---------------- settings side effects ---------------- */
function updateSettings(patch) {
  const prev = store.get();
  const next = store.set(patch);
  if (patch.log) logger.configure({ ...next.log });
  if (patch.general && ('startWithWindows' in patch.general)) applyAutostart();
  if (patch.rules || patch.tun || patch.auto) pushTunPolicy();
  if (patch.switcher || patch.auto) refreshTray();
  send('settings', next);
  return next;
}

function applyAutostart() {
  try {
    const enabled = !!store.get().general.startWithWindows;
    if (process.platform !== 'win32') return;
    if (!app.isPackaged) return;
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
      args: ['--minimized'],
    });
  } catch (_) { /* ignore */ }
}

/* ---------------- IPC ---------------- */
function registerIpc() {
  ipcMain.handle('ui:init', async () => {
    await adapters.refresh();
    return {
      settings: store.get(),
      state: switcher.snapshot(),
      info,
      infinity: infinity.snapshot(),
      tun: tun.snapshot(),
      logs: logger.history(),
      procs: bindings.networkProcesses(),
    };
  });

  ipcMain.handle('settings:get', () => store.get());
  ipcMain.handle('settings:set', (_e, patch) => updateSettings(patch || {}));
  ipcMain.handle('settings:reset', () => {
    const d = require('./store').defaults();
    store.replace(d);
    logger.configure(store.get().log);
    send('settings', store.get());
    send('settings:replaced', store.get());
    return store.get();
  });

  ipcMain.handle('win:minimize', () => { if (win) win.minimize(); });
  ipcMain.handle('win:maximize', () => { if (win) { if (win.isMaximized()) win.unmaximize(); else win.maximize(); } });
  ipcMain.handle('win:close', () => { if (win) win.close(); });
  ipcMain.handle('win:isMaximized', () => (win ? win.isMaximized() : false));

  ipcMain.handle('adapters:refresh', async () => { await adapters.refresh(); return adapters.adapters; });
  ipcMain.handle('probes:now', async () => probes.probeNow());
  ipcMain.handle('probes:speed', async (_e, guid) => {
    const a = adapters.get(guid);
    if (!a) return { ok: false, error: 'adapter not found' };
    logger.info('speed', `开始测速: ${a.name} (${a.ipv4[0] ? a.ipv4[0].a : '?'})`);
    const r = await probes.speedTest(a);
    if (r.ok) logger.success('speed', `${a.name} 测速完成: ${r.mbps.toFixed(1)} Mbps`);
    else logger.warn('speed', `${a.name} 测速失败: ${r.error}`);
    return r;
  });

  ipcMain.handle('switch:preferred', async (_e, guid) => { const r = await switcher.applyPreferred(guid, 'manual'); refreshTray(); return r; });
  ipcMain.handle('switch:restore', async () => { const r = await switcher.restore('manual'); refreshTray(); return r; });
  ipcMain.handle('switch:reorder', async (_e, order) => { const r = await switcher.reorder(order); refreshTray(); return r; });

  ipcMain.handle('rules:save', (_e, rules) => {
    updateSettings({ rules: Array.isArray(rules) ? rules : [] });
    logger.info('rule', `已保存 ${(rules || []).length} 条规则`);
    const applied = bindings.applyRulesNow();
    if (applied) logger.info('rule', `立即应用规则，正在绑定 ${applied} 个进程`);
    return store.get().rules;
  });
  ipcMain.handle('rules:applyNow', () => ({ applied: bindings.applyRulesNow() }));

  ipcMain.handle('procs:list', () => bindings.networkProcesses());
  ipcMain.handle('procs:bind', async (_e, { pid, guid, name, path: p }) => bindings.bindProcess(pid, guid, { method: 'manual', name, path: p, force: true }));
  ipcMain.handle('procs:unbindNote', (_e, pid) => { bindings.applied.delete(pid); send('processes', bindings.networkProcesses()); return { ok: true }; });
  ipcMain.handle('procs:launch', async (_e, payload) => bindings.launchProcess(payload || {}));

  ipcMain.handle('dialog:pickExe', async () => {
    const r = await dialog.showOpenDialog(win, { title: '选择要绑定网络的程序', properties: ['openFile'], filters: [{ name: '程序', extensions: ['exe', 'com', 'bat', 'cmd', 'lnk'] }, { name: '所有文件', extensions: ['*'] }] });
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('dialog:saveLogs', async () => {
    const r = await dialog.showSaveDialog(win, { title: '导出日志', defaultPath: path.join(paths.userDataDir(), `autolan-logs-${Date.now()}.log`), filters: [{ name: '日志文件', extensions: ['log', 'txt'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    const ok = logger.exportTo(r.filePath);
    return { ok, path: r.filePath };
  });
  ipcMain.handle('log:openDir', async () => { await shell.openPath(paths.logDir()); });
  ipcMain.handle('log:clear', () => { logger.clearView(); return { ok: true }; });
  ipcMain.handle('log:pause', (_e, v) => { logger.setPaused(!!v); return { ok: true }; });
  ipcMain.handle('app:openExternal', async (_e, url) => { if (/^https?:\/\//i.test(url)) await shell.openExternal(url); });

  ipcMain.handle('process:icon', async (_e, p) => {
    try {
      const img = await app.getFileIcon(p, { size: 'normal' });
      return img && !img.isEmpty() ? img.toDataURL() : '';
    } catch (_) { return ''; }
  });

  ipcMain.handle('infinity:login', (_e, { username, password }) => infinity.login(username, password));
  ipcMain.handle('infinity:2fa', (_e, { ticket, code }) => infinity.login2fa(ticket, code));
  ipcMain.handle('infinity:signup', (_e, body) => infinity.signup(body));
  ipcMain.handle('infinity:logout', () => infinity.logout());
  ipcMain.handle('infinity:verify', () => infinity.verify());

  ipcMain.handle('tun:start', () => tun.start());
  ipcMain.handle('tun:stop', () => tun.stop());
  ipcMain.handle('tun:status', () => tun.snapshot());

  ipcMain.handle('driver:install', async () => {
    const r = await helper.driverInstall(paths.windivertDir());
    if (r && r.ok) logger.success('driver', 'Infinity AutoLAN 网络驱动 (WinDivert) 安装成功');
    else logger.error('driver', '网络驱动安装失败', JSON.stringify(r || {}));
    return r;
  });
  ipcMain.handle('driver:uninstall', async () => {
    const r = await helper.driverUninstall();
    logger.info('driver', '网络驱动已卸载');
    return r;
  });

  ipcMain.handle('update:check', async () => {
    const r = await checkForUpdates(store, logger, app.getVersion());
    if (r.ok && r.hasUpdate) logger.success('update', `发现新版本 ${r.latest} (当前 ${r.current})`);
    return r;
  });

  ipcMain.handle('app:info', () => info);
  ipcMain.handle('app:quit', () => quitApp());
  ipcMain.handle('app:relaunchElevated', () => relaunchElevated());
  ipcMain.handle('app:elevatePersist', () => {
    store.set({ general: { alwaysElevated: true } });
    logger.info('app', '已设置始终以管理员身份运行');
    return relaunchElevated();
  });
  ipcMain.handle('app:openPath', async (_e, p) => { if (p) await shell.openPath(p); return { ok: true }; });
}

/* ---------------- TUN policy ---------------- */
let tunPolicyTimer = null;
function pushTunPolicy() {
  if (!tun.state.running) return;
  if (tunPolicyTimer) return;
  tunPolicyTimer = setTimeout(() => {
    tunPolicyTimer = null;
    if (!tun.state.running) return;
    const s = store.get();
    const lines = [];
    const cands = adapters.candidates(s);
    let def = null;
    const best = probes.getBestSmart(cands);
    if (best) def = best.adapter;
    if (!def && switcher.preferredGuid) {
      const p = adapters.get(switcher.preferredGuid);
      if (p && cands.some((a) => a.guid === p.guid)) def = p;
    }
    if (!def) def = cands[0] || null;
    if (def) {
      const ip = adapters.primaryIpv4(def);
      if (ip) lines.push(`default ${ip} ${def.ifIndex}`);
    }
    lines.push('clearpids');
    const tunName = s.tun.adapterName;
    const rules = (s.rules || []).filter((r) => r.enabled !== false);
    for (const b of bindings.applied.values()) {
      if (!b || !b.pid) continue;
      const a = adapters.get(b.adapterGuid);
      if (!a || a.name !== tunName) continue;
      let target = null;
      for (const rule of rules) {
        if (rule.pattern && matchPattern({ name: b.name || '', path: b.path || '' }, rule.pattern)) {
          if (rule.adapterGuid && rule.adapterGuid !== 'auto' && rule.adapterGuid !== b.adapterGuid) {
            const t = adapters.get(rule.adapterGuid);
            if (t && t.connected) target = t;
          }
          break;
        }
      }
      if (target) {
        const ip = adapters.primaryIpv4(target);
        if (ip) lines.push(`pid ${b.pid} ${ip} ${target.ifIndex}`);
      }
    }
    tun.pushPolicy(lines);
  }, 400);
}

/* ---------------- events ---------------- */
function wireEvents() {
  adapters.on('changed', (list) => {
    send('adapters', list);
    refreshTray();
    if (!switcher.preferredGuid) refreshTray();
    pushTunPolicy();
  });
  probes.on('update', (summary) => {
    send('probes', summary);
    switcher.onProbes();
    pushTunPolicy();
  });
  switcher.on('changed', (ev) => {
    send('state', switcher.snapshot());
    send('settings', store.get());
    refreshTray();
    pushTunPolicy();
    if (ev && ev.guid && ev.reason && ev.reason !== 'manual') {
      const a = adapters.get(ev.guid);
      if (a) send('toast', { type: 'success', title: ev.reason === 'auto' ? '自动切换完成' : '网络优先级已更新', text: `优先网络 → ${a.name}` });
    }
  });
  bindings.on('changed', () => { send('processes', bindings.networkProcesses()); pushTunPolicy(); });
  logger.on('logs', (batch) => send('logs', batch));
  logger.on('clear', () => send('logs:clear'));
  store.on('changed', () => { /* settings broadcast handled by updateSettings */ });
  infinity.on('state', (st) => send('infinity', st));
  tun.on('state', (st) => { send('tun', st); if (st && st.running) pushTunPolicy(); });
}

/* ---------------- startup ---------------- */
async function bootstrapServices() {
  logger.info('app', `Infinity AutoLAN ${app.getVersion()} 启动`, `packaged=${app.isPackaged} elevated=${info.elevated}`);
  startNativeChecks();
  adapters.start(1000);
  probes.start();
  infinity.restoreSession().catch(() => { /* ignore */ });

  // process polling
  (async () => {
    const loop = async () => {
      try {
        const r = await helper.procs();
        if (r && Array.isArray(r.procs)) bindings.refreshProcs(r.procs);
      } catch (_) { /* ignore */ }
      const ms = Math.max(700, Number(store.get().bind.watchIntervalMs) || 1500);
      setTimeout(loop, ms);
    };
    loop();
  })();

  // enforce metrics periodically
  setInterval(() => switcher.enforce().catch(() => { /* ignore */ }), 5000);

  // resume last preferred adapter
  const s = store.get();
  const savedPref = store.state.preferredGuid;
  if (savedPref && s.auto.enabled && s.auto.global) {
    adapters.refresh().then(() => {
      const a = adapters.get(savedPref);
      if (a && a.connected) {
        logger.info('switch', `恢复上次优先网络: ${a.name}`);
        switcher.applyPreferred(savedPref, 'restore-session').catch(() => { /* ignore */ });
      }
    });
  }

  if (s.tun.enabled) tun.start().catch(() => { /* ignore */ });
  if (s.update.checkOnStart) {
    setTimeout(() => { checkForUpdates(store, logger, app.getVersion()).then((r) => send('update', r)).catch(() => { /* ignore */ }); }, 4000);
  }
}

app.on('second-instance', () => { showWindow(); });

app.whenReady().then(() => {
  createWindow();
  registerIpc();
  wireEvents();
  applyAutostart();
  bootstrapServices();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (!store.get().general.closeToTray) app.quit();
  }
});

app.on('before-quit', () => { quitting = true; });

app.on('activate', () => { if (!win) createWindow(); });

process.on('uncaughtException', (e) => {
  try { logger.error('app', '未捕获异常: ' + (e && e.message ? e.message : String(e)), e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : ''); } catch (_) { /* ignore */ }
});
process.on('unhandledRejection', (e) => {
  try { logger.warn('app', '未处理的 Promise 拒绝: ' + (e && e.message ? e.message : String(e))); } catch (_) { /* ignore */ }
});
