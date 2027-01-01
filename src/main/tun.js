'use strict';
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const paths = require('./paths');

class TunService extends EventEmitter {
  constructor(store, logger) {
    super();
    this.store = store;
    this.logger = logger;
    this.child = null;
    this.state = { running: false, adapterName: '', ifIndex: 0, ip: '', error: '', stats: null };
    this.lastPolicy = '';
    this.startedAt = 0;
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
      engine: true,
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
    const windivert = path.join(paths.windivertDir(), 'InfinityAutoLANDriver.dll');
    if (!fs.existsSync(wintun)) {
      const err = '未找到 InfinityAutoLANAdapter.dll，请安装“Infinity AutoLAN 网络适配器”组件';
      this.emitState({ error: err });
      this.logger.error('tun', err);
      return { ok: false, error: err };
    }
    if (!fs.existsSync(windivert)) {
      const err = '未找到 InfinityAutoLANDriver.dll，请安装“Infinity AutoLAN 网络驱动”组件';
      this.emitState({ error: err });
      this.logger.error('tun', err);
      return { ok: false, error: err };
    }
    this.logger.info('tun', `启动 TUN 转发引擎 "${s.tun.adapterName}" (${s.tun.ip}/${s.tun.prefix})`);
    const child = spawn(paths.helperPath(), ['tun-engine', s.tun.adapterName, wintun, windivert, s.tun.ip, String(s.tun.prefix)], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;
    this.startedAt = Date.now();
    this.lastPolicy = '';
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
            this.emitState({ running: true, adapterName: s.tun.adapterName, ifIndex: j.ifIndex || 0, ip: j.ip || s.tun.ip, error: '' });
            this.logger.success('tun', `TUN 转发引擎就绪: ${s.tun.adapterName} (ifIndex ${j.ifIndex || '?'})，NAT 端口 ${40000}-${60000}`);
          } else if (j.ok === false) {
            const msg = j.error === 'windivert-open' ? 'WinDivert 打开失败（需要管理员权限）' : (j.error || 'unknown');
            this.emitState({ running: false, error: msg });
            this.logger.error('tun', `TUN 转发引擎启动失败: ${msg}`, JSON.stringify(j));
          }
          if (j.stats) {
            this.state = { ...this.state, stats: j.stats };
            this.emit('state', this.snapshot());
          }
        } catch (_) { /* ignore */ }
      }
    });
    child.stderr.on('data', () => { /* ignore */ });
    child.stdin.on('error', () => { /* ignore */ });
    child.on('exit', (code) => {
      if (this.child === child) this.child = null;
      this.emitState({ running: false, stats: null });
      this.logger.info('tun', `TUN 转发引擎已停止 (code ${code})`);
    });
    const ok = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 6000);
      const check = setInterval(() => {
        if (this.state.running) { clearTimeout(t); clearInterval(check); resolve(true); }
        if (!this.child) { clearTimeout(t); clearInterval(check); resolve(false); }
      }, 100);
    });
    if (!ok && this.child) {
      try { this.child.kill(); } catch (_) { /* ignore */ }
      this.child = null;
      this.emitState({ running: false });
    }
    return { ok, ...this.state };
  }

  pushPolicy(lines) {
    if (!this.child || !this.child.stdin || !this.state.running) return false;
    const text = (Array.isArray(lines) ? lines : []).join('\n') + '\n';
    if (text === this.lastPolicy) return true;
    this.lastPolicy = text;
    try {
      this.child.stdin.write(text);
      return true;
    } catch (_) { return false; }
  }

  async stop() {
    if (!this.child) {
      this.emitState({ running: false });
      return { ok: true };
    }
    const child = this.child;
    this.logger.info('tun', '正在停止 TUN 转发引擎…');
    try { child.stdin.write('quit\n'); } catch (_) { /* ignore */ }
    await new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      child.once('exit', fin);
      setTimeout(() => { try { child.kill(); } catch (_) { /* ignore */ } fin(); }, 1500);
    });
    this.child = null;
    this.emitState({ running: false, stats: null });
    return { ok: true };
  }
}

module.exports = { TunService };
