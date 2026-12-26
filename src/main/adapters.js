'use strict';
const { EventEmitter } = require('events');
const helper = require('./helper');

class AdapterService extends EventEmitter {
  constructor(logger) {
    super();
    this.logger = logger;
    this.adapters = [];
    this.byGuid = new Map();
    this.byIndex = new Map();
    this.timer = null;
    this.refreshing = false;
    this.lastSig = '';
    this.lastOkAt = 0;
    this.error = null;
  }

  start(intervalMs = 1000) {
    this.stop();
    this.refresh();
    this.timer = setInterval(() => this.refresh(), intervalMs);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  rebuild() {
    this.byGuid.clear();
    this.byIndex.clear();
    for (const a of this.adapters) {
      if (a.guid) this.byGuid.set(a.guid, a);
      if (a.ifIndex) this.byIndex.set(a.ifIndex, a);
    }
  }

  async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const r = await helper.adapters();
      if (Array.isArray(r.adapters)) {
        this.adapters = r.adapters;
        this.rebuild();
        this.lastOkAt = Date.now();
        this.error = null;
        const sig = JSON.stringify(this.adapters.map((a) => [a.guid, a.status, a.ifIndex, a.ipv4, a.gw4, a.metric4, a.auto4, a.metric6, a.auto6, a.dns4]));
        if (sig !== this.lastSig) {
          this.lastSig = sig;
          this.emit('changed', this.adapters);
        }
      } else {
        this.error = r.error || 'adapters failed';
      }
    } catch (e) {
      this.error = e.message;
    } finally {
      this.refreshing = false;
    }
  }

  get(guid) { return this.byGuid.get(guid) || null; }
  getByIndex(idx) { return this.byIndex.get(idx) || null; }

  isExcluded(a, settings) {
    const ex = (settings && settings.auto && settings.auto.exclude) || [];
    const tunName = settings && settings.tun && settings.tun.adapterName;
    if (tunName && a.name === tunName) return true;
    for (const pat of ex) {
      const p = String(pat || '').trim().toLowerCase();
      if (!p) continue;
      if (a.name.toLowerCase().includes(p) || (a.desc || '').toLowerCase().includes(p)) return true;
    }
    return false;
  }

  candidates(settings) {
    return this.adapters
      .filter((a) => a.connected && a.ipv4 && a.ipv4.length > 0 && !this.isExcluded(a, settings))
      .sort((a, b) => a.ifIndex - b.ifIndex);
  }

  primaryIpv4(a) {
    if (!a || !a.ipv4 || !a.ipv4.length) return null;
    return a.ipv4[0].a;
  }

  primaryIpv6(a) {
    if (!a || !a.ipv6 || !a.ipv6.length) return '';
    const g = a.ipv6.find((x) => !x.ll && !x.a.toLowerCase().startsWith('fe80'));
    return g ? g.a : '';
  }
}

function isVpnAdapter(a) {
  if (!a) return false;
  const t = (a.type || '').toLowerCase();
  if (t === 'tunnel' || t === 'ppp') return true;
  const s = `${a.name || ''} ${a.desc || ''}`.toLowerCase();
  return /vpn|tap-|wintun|wireguard|openvpn|anyconnect|easyconnect|sangfor|zerotier|tailscale|clash|v2ray|mihomo|shadowrocket|proxy|tunnel|tun|warp/.test(s);
}

module.exports = { AdapterService, isVpnAdapter };
