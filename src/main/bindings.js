'use strict';
const { EventEmitter } = require('events');
const helper = require('./helper');
const paths = require('./paths');

const SYSTEM_NAMES = new Set([
  'system', 'registry', 'memory compression', 'idle', 'smss.exe', 'csrss.exe', 'wininit.exe',
  'services.exe', 'lsass.exe', 'winlogon.exe', 'fontdrvhost.exe', 'dwm.exe', 'svchost.exe',
  'audiodg.exe', 'conhost.exe', 'sihost.exe', 'taskhostw.exe', 'ctfmon.exe', 'runtimebroker.exe',
  'searchhost.exe', 'searchindexer.exe', 'startmenuexperiencehost.exe', 'shellexperiencehost.exe',
  'securityhealthservice.exe', 'msmpeng.exe', 'spoolsv.exe', 'wudfhost.exe', 'dllhost.exe',
  'backgroundtaskhost.exe', 'applicationframehost.exe', 'textinputhost.exe', 'lockapp.exe',
]);

function globToRegex(glob) {
  let out = '^';
  for (const ch of glob) {
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  out += '$';
  return new RegExp(out, 'i');
}

function matchPattern(proc, pattern) {
  if (!pattern) return false;
  const pat = String(pattern).trim();
  if (!pat) return false;
  const isPath = pat.includes('\\') || pat.includes('/');
  const target = isPath ? (proc.path || '') : (proc.name || '');
  if (!target) return false;
  return globToRegex(pat.replace(/\//g, '\\')).test(target);
}

class BindingService extends EventEmitter {
  constructor(store, adapters, probes, switcher, logger) {
    super();
    this.store = store;
    this.adapters = adapters;
    this.probes = probes;
    this.switcher = switcher;
    this.logger = logger;
    this.applied = new Map();   // pid -> binding
    this.failed = new Map();    // pid -> ts
    this.procs = new Map();     // pid -> proc
    this.pending = new Set();
    this.lastEmit = 0;
    this.emitTimer = null;
  }

  isSelf(proc) {
    if (proc.p === process.pid) return true;
    if (proc.p === process.ppid) return true;
    const name = (proc.name || '').toLowerCase();
    if (name === 'autolan.exe' || name === 'autolan-helper.exe' || name === 'electron.exe') return true;
    return false;
  }

  refreshProcs(list) {
    const next = new Map();
    const seen = new Set();
    for (const p of list) {
      seen.add(p.p);
      next.set(p.p, p);
      if (!this.procs.has(p.p)) this.onNewProcess(p);
    }
    for (const pid of this.applied.keys()) {
      if (!seen.has(pid)) {
        const b = this.applied.get(pid);
        this.applied.delete(pid);
        this.failed.delete(pid);
        this.logger.debug('bind', `进程已退出: ${b.name || ''} (PID ${pid})`);
      }
    }
    this.procs = next;
    this.scheduleEmit();
  }

  onProcessSeenDirect(proc) {
    if (!this.procs.has(proc.p)) this.procs.set(proc.p, proc);
  }

  onNewProcess(proc) {
    const s = this.store.get();
    if (this.isSelf(proc)) return;
    const name = (proc.name || '').toLowerCase();
    if (SYSTEM_NAMES.has(name)) return;
    if (!proc.p || proc.p < 100) return;
    const rules = (s.rules || []).filter((r) => r.enabled !== false && r.autoBind !== false);
    for (const rule of rules) {
      if (matchPattern(proc, rule.pattern)) {
        if (rule.autoBind === false) continue;
        const adapter = this.resolveTarget(rule.adapterGuid);
        if (!adapter) {
          this.logger.debug('rule', `规则 ${rule.pattern} 命中 ${proc.name} 但无可用适配器`);
          return;
        }
        this.logger.info('rule', `规则命中: ${proc.name} (PID ${proc.p}) → ${adapter.name}`);
        this.bindProcess(proc.p, adapter.guid, { method: 'rule', ruleId: rule.id, pattern: rule.pattern, name: proc.name, path: proc.path });
        return;
      }
    }
    if (!s.bind.autoBindAll) return;
    const adapter = this.resolveTarget('auto');
    if (!adapter) return;
    this.bindProcess(proc.p, adapter.guid, { method: 'auto-all', name: proc.name, path: proc.path });
  }

  resolveTarget(adapterGuid) {
    const s = this.store.get();
    if (adapterGuid && adapterGuid !== 'auto') {
      const exact = this.adapters.get(adapterGuid);
      if (exact && exact.connected && exact.ipv4 && exact.ipv4.length) return exact;
    }
    const cands = this.adapters.candidates(s);
    if (!cands.length) return null;
    if (s.auto.perProcess && s.auto.enabled) {
      const best = this.probes.getBestSmart(cands);
      if (best) return best.adapter;
    }
    const pref = this.switcher.preferredGuid;
    if (pref) {
      const p = cands.find((a) => a.guid === pref);
      if (p) return p;
    }
    const running = cands.filter((a) => a.gw4 || /vpn|tun|tap/i.test(a.name + a.desc));
    return running[0] || cands[0];
  }

  async bindProcess(pid, adapterGuid, meta = {}) {
    const adapter = this.resolveTarget(adapterGuid);
    if (!adapter) return { ok: false, error: 'no-adapter' };
    const ip = this.adapters.primaryIpv4(adapter);
    if (!ip) return { ok: false, error: 'no-ip' };
    const ipv6 = this.adapters.primaryIpv6(adapter);
    const failedAt = this.failed.get(pid);
    if (failedAt && Date.now() - failedAt < 4000 && !meta.force) return { ok: false, error: 'recent-failure' };
    const proc = this.procs.get(pid) || meta;
    const name = meta.name || proc.name || 'process';
    const r = await helper.inject(pid, paths.hookDir(), ip, adapter.ifIndex, ipv6 || '-');
    if (r && r.ok) {
      const binfo = {
        pid, name, path: meta.path || proc.path || '',
        adapterGuid: adapter.guid, adapterName: adapter.name, ip, ifIndex: adapter.ifIndex,
        at: Date.now(), method: meta.method || 'manual', ruleId: meta.ruleId || null,
      };
      this.applied.set(pid, binfo);
      this.failed.delete(pid);
      this.logger.success('bind', `${name} (PID ${pid}) 已绑定 → ${adapter.name} [${ip}]`, `方式=${binfo.method}${meta.ruleId ? ' 规则=' + (meta.pattern || meta.ruleId) : ''}`);
      this.emit('changed');
      return { ok: true, binding: binfo };
    }
    this.failed.set(pid, Date.now());
    const reason = r ? (r.stage || r.error || 'inject-failed') : 'helper-missing';
    this.logger.warn('bind', `绑定失败: ${name} (PID ${pid}) → ${adapter.name}`, `原因=${reason}`);
    return { ok: false, error: reason };
  }

  async launchProcess({ exe, args = [], adapterGuid = 'auto' }) {
    if (!exe) return { ok: false, error: 'no-exe' };
    const adapter = this.resolveTarget(adapterGuid);
    if (!adapter) return { ok: false, error: 'no-adapter' };
    const ip = this.adapters.primaryIpv4(adapter);
    const ipv6 = this.adapters.primaryIpv6(adapter);
    const r = await helper.launch(paths.hookDir(), ip, adapter.ifIndex, ipv6 || '-', exe, args);
    if (r && r.ok && r.pid) {
      const name = exe.split('\\').pop();
      const binfo = {
        pid: r.pid, name, path: exe, adapterGuid: adapter.guid, adapterName: adapter.name,
        ip, ifIndex: adapter.ifIndex, at: Date.now(), method: 'launch', ruleId: null,
      };
      this.applied.set(r.pid, binfo);
      this.logger.success('launch', `已启动 ${name} (PID ${r.pid}) 并绑定 → ${adapter.name} [${ip}]`, `方式=${r.method}`);
      this.emit('changed');
      return { ok: true, pid: r.pid, adapter: adapter.name, binding: binfo };
    }
    this.logger.error('launch', `启动失败: ${exe}`, JSON.stringify(r || {}));
    return { ok: false, error: (r && (r.error || r.stage)) || 'launch-failed' };
  }

  applyRulesNow() {
    const s = this.store.get();
    const rules = (s.rules || []).filter((r) => r.enabled !== false);
    let applied = 0;
    for (const proc of this.procs.values()) {
      if (this.isSelf(proc)) continue;
      if (this.applied.has(proc.p) || this.failed.has(proc.p)) continue;
      const name = (proc.name || '').toLowerCase();
      if (SYSTEM_NAMES.has(name)) continue;
      let target = null;
      let meta = null;
      for (const rule of rules) {
        if (matchPattern(proc, rule.pattern)) {
          target = this.resolveTarget(rule.adapterGuid);
          meta = { method: 'rule', ruleId: rule.id, pattern: rule.pattern, name: proc.name, path: proc.path };
          break;
        }
      }
      if (!target && s.bind.autoBindAll) {
        target = this.resolveTarget('auto');
        meta = { method: 'auto-all', name: proc.name, path: proc.path };
      }
      if (target) {
        this.bindProcess(proc.p, target.guid, meta);
        applied++;
      }
    }
    return applied;
  }

  networkProcesses() {
    const out = [];
    for (const p of this.procs.values()) {
      const hasNet = (p.t && p.t.length > 0) || (p.u && p.u.length > 0);
      const binding = this.applied.get(p.p);
      if (!hasNet && !binding) continue;
      if (this.isSelf(p)) continue;
      out.push({
        pid: p.p, ppid: p.pp, name: p.n, path: p.path || '',
        tcpCount: p.t ? p.t.length : 0, udpCount: p.u ? p.u.length : 0,
        remote: (p.t || []).filter((x) => x[2] !== '0.0.0.0' && x[4] !== 'LISTEN' && x[2] !== '127.0.0.1').slice(0, 4).map((x) => `${x[2]}:${x[3]}`),
        binding: binding || null,
      });
    }
    out.sort((a, b) => (b.binding ? 1 : 0) - (a.binding ? 1 : 0) || a.name.localeCompare(b.name));
    return out;
  }

  scheduleEmit() {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      this.emit('changed');
    }, 400);
  }
}

module.exports = { BindingService, matchPattern };
