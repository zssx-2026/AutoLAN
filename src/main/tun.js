'use strict';
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const paths = require('./paths');
const helper = require('./helper');

class TunService extends EventEmitter {
  constructor(store, logger) {
    super();
    this.store = store;
    this.logger = logger;
    this.child = null;
    this.state = { running: false, adapterName: '', ifIndex: 0, pipe: '', error: '' };
  }

  snapshot() {
    const s = this.store.get();
    return {
      ...this.state,
      adapterName: s.tun.adapterName,
      ip: s.tun.ip,
      prefix: s.tun.prefix,
      enabled: !!s.tun.enabled,
      hasWintun: fs.existsSync(paths.wintunPath()),
      hasWindivert: fs.existsSync(path.join(paths.windivertDir(), 'InfinityAutoLANDriver.dll')),
    };
  }

  emitState(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('state', this.snapshot());
  }

  async start() {
    if (this.child) return { ok: true, ...this.state };
    const s = this.store.get();
    const wintun = paths.wintunPath();
    if (!fs.existsSync(wintun)) {
      this.emitState({ error: '未找到 InfinityAutoLANAdapter.dll，请安装“Infinity AutoLAN 网络适配器”组件' });
      this.logger.error('tun', '启动失败：wintun.dll 不存在');
      return { ok: false, error: 'wintun-missing' };
    }
    this.logger.info('tun', `创建 TUN 适配器 "${s.tun.adapterName}" (${s.tun.ip}/${s.tun.prefix})`);
    const child = spawn(paths.helperPath(), ['adapter-host', s.tun.adapterName, s.tun.ip, String(s.tun.prefix), wintun], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.child = child;
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          const j = JSON.parse(line);
          if (j.ok) {
            this.emitState({ running: true, adapterName: s.tun.adapterName, ifIndex: j.ifIndex || 0, error: '' });
            this.logger.success('tun', `TUN 适配器就绪: ${s.tun.adapterName} (ifIndex ${j.ifIndex || '?'})`);
          }
          if (j.pipe) {
            this.emitState({ pipe: j.pipe });
          }
          if (j.ok === false) {
            this.emitState({ running: false, error: j.error || 'create-failed' });
            this.logger.error('tun', `TUN 适配器创建失败: ${j.error || 'unknown'}`);
          }
        } catch (_) { /* ignore */ }
      }
    });
    child.stderr.on('data', () => { /* ignore */ });
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      this.emitState({ running: false, pipe: '' });
      this.logger.info('tun', `TUN 适配器已停止 (code ${code})`);
    });
    const ok = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 6000);
      const check = setInterval(() => {
        if (this.state.running) { clearTimeout(t); clearInterval(check); resolve(true); }
        if (!this.child) { clearTimeout(t); clearInterval(check); resolve(false); }
      }, 100);
    });
    return { ok, ...this.state };
  }

  async stop() {
    if (!this.child) {
      this.emitState({ running: false });
      return { ok: true };
    }
    const child = this.child;
    this.logger.info('tun', '正在停止 TUN 适配器…');
    try {
      if (this.state.pipe) {
        await new Promise((resolve) => {
          const net = require('net');
          const c = net.connect(this.state.pipe, () => { c.write('quit\n'); });
          c.on('data', () => { c.end(); resolve(); });
          c.on('error', () => resolve());
          setTimeout(() => { try { c.destroy(); } catch (_) { /* ignore */ } resolve(); }, 1500);
        });
      }
    } catch (_) { /* ignore */ }
    try { child.kill(); } catch (_) { /* ignore */ }
    this.child = null;
    this.emitState({ running: false, pipe: '' });
    return { ok: true };
  }
}

module.exports = { TunService };
