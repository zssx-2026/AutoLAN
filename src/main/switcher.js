'use strict';
const { EventEmitter } = require('events');
const helper = require('./helper');

class Switcher extends EventEmitter {
  constructor(store, adapters, probes, logger) {
    super();
    this.store = store;
    this.adapters = adapters;
    this.probes = probes;
    this.logger = logger;
    this.busy = false;
    this.winGuid = null;
    this.wins = 0;
    this.adopting = null;
    this.lastEnforce = 0;
    this.lastFailAt = 0;
  }

  get preferredGuid() {
    return this.store.state.preferredGuid || null;
  }

  candidates() {
    return this.adapters.candidates(this.store.get());
  }

  snapshot() {
    const pref = this.preferredGuid;
    const s = this.store.get();
    return {
      preferredGuid: pref,
      preferredMetric: s.switcher.preferredMetric,
      otherMetric: s.switcher.otherMetric,
      lastSwitchAt: this.store.state.lastSwitchAt || 0,
      lastReason: this.store.state.lastReason || '',
      history: this.store.state.switchHistory || [],
      saved: this.store.state.savedMetrics || null,
      wins: this.wins,
      candidate: this.winGuid,
    };
  }

  async applyPreferred(guid, reason = 'manual') {
    if (this.busy) return { ok: false, error: 'busy' };
    this.busy = true;
    try {
      const s = this.store.get();
      const cands = this.candidates();
      const target = cands.find((a) => a.guid === guid);
      if (!target) {
        this.logger.warn('switch', '目标适配器当前不可用');
        return { ok: false, error: 'adapter-unavailable' };
      }
      const saved = { ...(this.store.state.savedMetrics || {}) };
      const jobs = [];
      let errors = 0;
      for (const a of cands) {
        if (!saved[a.guid]) {
          saved[a.guid] = {
            name: a.name, ifIndex: a.ifIndex,
            metric4: a.metric4, auto4: a.auto4, metric6: a.metric6, auto6: a.auto6,
          };
        }
        const isPref = a.guid === guid;
        const m = isPref ? Number(s.switcher.preferredMetric ?? 1) : Number(s.switcher.otherMetric ?? 4000);
        jobs.push(helper.metric(a.ifIndex, m, false, false).then((r) => {
          if (!r || !r.ok) errors++;
          return r;
        }));
        if (s.switcher.manageIpv6) {
          jobs.push(helper.metric(a.ifIndex, isPref ? m : m + 5, false, true).then((r) => {
            if (!r || !r.ok) errors++;
            return r;
          }));
        }
      }
      await Promise.all(jobs);
      if (errors) {
        this.lastFailAt = Date.now();
        this.logger.error('switch', `切换失败：需要管理员权限 (${errors} 项度量设置未生效)`);
        this.emit('changed');
        return { ok: false, error: 'need-admin' };
      }
      const best = await helper.best('1.1.1.1');
      const history = (this.store.state.switchHistory || []).slice(-29);
      history.push({ t: Date.now(), from: this.preferredGuid, to: guid, toName: target.name, reason });
      const order = (s.auto.priorityOrder || []).filter((g) => g !== guid);
      order.unshift(guid);
      for (const a of cands) if (!order.includes(a.guid)) order.push(a.guid);
      this.store.set({ auto: { priorityOrder: order } });
      this.store.patchState({
        savedMetrics: saved,
        preferredGuid: guid,
        preferredName: target.name,
        lastSwitchAt: Date.now(),
        lastReason: reason,
        switchHistory: history,
      });
      this.logger.success('switch', `已切换优先网络 → ${target.name} (ifIndex ${target.ifIndex})`, `原因=${reason} 验证出口 ifIndex=${best && best.ifIndex}`);
      this.emit('changed', { guid, reason });
      return { ok: true, guid, name: target.name };
    } finally {
      this.busy = false;
    }
  }

  async restore(reason = 'manual') {
    if (this.busy) return { ok: false, error: 'busy' };
    this.busy = true;
    try {
      const saved = this.store.state.savedMetrics || {};
      const s = this.store.get();
      const jobs = [];
      for (const [guid, m] of Object.entries(saved)) {
        const a = this.adapters.get(guid);
        const ifIndex = a ? a.ifIndex : m.ifIndex;
        if (!ifIndex) continue;
        jobs.push(helper.metric(ifIndex, m.metric4, m.auto4 !== false, false));
        if (s.switcher.manageIpv6) jobs.push(helper.metric(ifIndex, m.metric6 || 0, m.auto6 !== false, true));
      }
      await Promise.all(jobs);
      this.store.patchState({ savedMetrics: null, preferredGuid: null, preferredName: '', lastSwitchAt: Date.now(), lastReason: 'restore' });
      this.wins = 0;
      this.winGuid = null;
      this.logger.info('switch', `已恢复系统默认度量 (${reason})`);
      this.emit('changed', { guid: null, reason: 'restore' });
      return { ok: true };
    } finally {
      this.busy = false;
    }
  }

  onProbes(now = Date.now()) {
    const s = this.store.get();
    if (!s.auto.enabled || !s.auto.global) return;
    if (this.busy) return;
    const cands = this.candidates();
    if (!cands.length) return;
    if (now - this.lastFailAt < 15000) return;
    const best = this.probes.getBestSmart(cands);
    if (!best) return;
    const pref = this.preferredGuid;
    const prefValid = pref && cands.some((a) => a.guid === pref);

    if (prefValid && best.adapter.guid === pref) {
      this.wins = 0;
      this.winGuid = null;
      return;
    }

    if (prefValid) {
      const cur = this.probes.getStats(pref);
      if (cur && cur.ok) {
        const improvement = cur.rtt - best.stats.rtt;
        const need = Number(s.auto.improvementMs || 0) + (cur.rtt * Number(s.auto.improvementPct || 0)) / 100;
        if (improvement < need) {
          this.wins = 0;
          this.winGuid = null;
          return;
        }
      }
    }

    if (this.winGuid !== best.adapter.guid) {
      this.winGuid = best.adapter.guid;
      this.wins = 0;
    }
    this.wins++;
    const stability = Math.max(1, Number(s.auto.stability) || 3);
    if (this.wins < stability) return;
    if (prefValid) {
      const cooldown = Math.max(0, Number(s.auto.cooldownSec) || 0) * 1000;
      if (now - (this.store.state.lastAutoSwitchAt || 0) < cooldown) return;
    }
    this.wins = 0;
    this.winGuid = null;
    this.store.patchState({ lastAutoSwitchAt: Date.now() });
    this.applyPreferred(best.adapter.guid, 'auto').catch(() => {});
  }

  async reorder(order) {
    const s = this.store.get();
    const cands = this.candidates();
    const clean = (Array.isArray(order) ? order : []).filter((g, i, arr) => arr.indexOf(g) === i);
    for (const a of cands) if (!clean.includes(a.guid)) clean.push(a.guid);
    this.store.set({ auto: { priorityOrder: clean } });
    const top = clean.find((g) => cands.some((a) => a.guid === g));
    if (top && top !== this.preferredGuid) {
      return this.applyPreferred(top, 'manual');
    }
    this.emit('changed', {});
    return { ok: true };
  }

  async enforce() {
    const s = this.store.get();
    if (!s.auto.enabled || !s.auto.global) return;
    const pref = this.preferredGuid;
    if (!pref || this.busy) return;
    const now = Date.now();
    if (now - this.lastEnforce < 3000) return;
    this.lastEnforce = now;
    const cands = this.candidates();
    const target = cands.find((a) => a.guid === pref);
    if (!target) {
      // preferred adapter disappeared; auto switch happens through probe loop
      return;
    }
    const wantPref = Number(s.switcher.preferredMetric ?? 1);
    const wantOther = Number(s.switcher.otherMetric ?? 4000);
    let drift = false;
    for (const a of cands) {
      const want = a.guid === pref ? wantPref : wantOther;
      if (a.auto4 || a.metric4 !== want) drift = true;
    }
    if (drift) {
      this.logger.debug('switch', '检测到系统重置了接口度量，重新应用优先级');
      this.applyPreferred(pref, 'enforce').catch(() => {});
    }
  }
}

module.exports = { Switcher };
