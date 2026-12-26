'use strict';
const net = require('net');
const dns = require('dns');
const https = require('https');
const http = require('http');
const { EventEmitter } = require('events');
const { URL } = require('url');
const { isVpnAdapter } = require('./adapters');

function tcpProbe(localAddress, host, port, timeoutMs) {
  return new Promise((resolve) => {
    const started = process.hrtime.bigint();
    let done = false;
    const sock = new net.Socket();
    const finish = (ok) => {
      if (done) return;
      done = true;
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      try { sock.destroy(); } catch (_) { /* ignore */ }
      resolve({ ok, ms: ok ? Math.max(0.1, ms) : null });
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    sock.once('connect', () => { clearTimeout(timer); finish(true); });
    sock.once('error', () => { clearTimeout(timer); finish(false); });
    try {
      sock.connect({ host, port, localAddress, family: net.isIP(host) === 6 ? 6 : 4 });
    } catch (_) {
      clearTimeout(timer);
      finish(false);
    }
  });
}

async function resolveVia(localAddress, host, timeoutMs) {
  if (net.isIP(host)) return host;
  return new Promise((resolve) => {
    const r = new dns.promises.Resolver({ timeout: timeoutMs, tries: 1 });
    if (typeof r.setLocalAddress === 'function') {
      try { r.setLocalAddress(localAddress); } catch (_) { /* ignore */ }
    }
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, timeoutMs + 200);
    r.resolve4(host).then((list) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve((list && list[0]) || null);
    }).catch(() => {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve(null);
    });
  });
}

class ProbeService extends EventEmitter {
  constructor(adapters, store, logger) {
    super();
    this.adapters = adapters;
    this.store = store;
    this.logger = logger;
    this.stats = new Map();
    this.running = false;
    this.timer = null;
    this.emitTimer = null;
    this.pendingEmit = false;
    this.lastTick = 0;
    this.tickCount = 0;
    this.dnsCache = new Map();
  }

  start() {
    this.stop();
    this.schedule(150);
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    if (this.emitTimer) clearTimeout(this.emitTimer);
    this.timer = null;
    this.emitTimer = null;
  }

  schedule(ms) {
    this.timer = setTimeout(() => this.loop(), ms);
  }

  async loop() {
    try { await this.tick(); } catch (e) { this.logger.debug('probe', 'tick error: ' + e.message); }
    const interval = Math.max(600, Number(this.store.get().probe.intervalMs) || 2500);
    this.schedule(interval);
  }

  ensureStat(a) {
    let st = this.stats.get(a.guid);
    if (!st) {
      st = {
        guid: a.guid, name: a.name, ifIndex: a.ifIndex,
        targets: {}, hist: [], rtt: null, jitter: 0, loss: 0, score: 2000,
        ok: false, lastOkAt: 0, updatedAt: 0, round: 0, prevRtt: null, roundHist: [],
      };
      this.stats.set(a.guid, st);
    }
    st.name = a.name;
    st.ifIndex = a.ifIndex;
    return st;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const s = this.store.get();
      this.tickCount++;
      this.lastTick = Date.now();
      const cands = this.adapters.candidates(s);
      const targets = (s.probe.targets || []).filter((t) => t.enabled && t.host);
      const timeout = Math.max(200, Number(s.probe.timeoutMs) || 1200);
      if (!targets.length || !cands.length) {
        this.running = false;
        this.emitUpdate();
        return;
      }
      const jobs = cands.map(async (a) => {
        const ip = a.ipv4[0].a;
        const st = this.ensureStat(a);
        st.round++;
        const results = [];
        await Promise.all(targets.map(async (t) => {
          let host = t.host;
          let res = { ok: false, ms: null };
          if (!net.isIP(host)) {
            const ck = a.guid + '|' + host;
            const cached = this.dnsCache.get(ck);
            if (cached && cached.exp > Date.now()) host = cached.ip;
            else {
              host = await resolveVia(ip, host, timeout);
              if (!host) { try { host = (await dns.promises.lookup(host, { family: 4 })).address; } catch (_) { host = null; } }
              if (host) this.dnsCache.set(ck, { ip: host, exp: Date.now() + 60000 });
            }
            if (!host) res = { ok: false, ms: null };
          }
          if (host) res = await tcpProbe(ip, host, Number(t.port) || 443, timeout);
          results.push({ ok: res.ok, ms: res.ms, cat: t.category || 'domestic' });
          let ts = st.targets[t.id];
          if (!ts) ts = st.targets[t.id] = { ewma: null, ms: null, ok: false, lossHist: [] };
          ts.ok = res.ok;
          ts.ms = res.ms;
          if (res.ok) ts.ewma = ts.ewma == null ? res.ms : (ts.ewma * 0.65 + res.ms * 0.35);
          ts.lossHist.push(res.ok ? 0 : 1);
          if (ts.lossHist.length > 12) ts.lossHist.shift();
        }));
        const okRes = results.filter((r) => r.ok && r.ms != null);
        const roundBest = okRes.length ? Math.min(...okRes.map((r) => r.ms)) : null;
        const catAgg = (cat) => {
          const rs = results.filter((r) => r.cat === cat && r.ok && r.ms != null);
          return rs.length ? Math.min(...rs.map((r) => r.ms)) : null;
        };
        const roundOk = roundBest != null;
        st.hist.push({ t: Date.now(), rtt: roundBest });
        if (st.hist.length > 140) st.hist.shift();
        st.roundHist.push(roundOk ? 0 : 1);
        if (st.roundHist.length > 12) st.roundHist.shift();
        st.loss = st.roundHist.reduce((x, y) => x + y, 0) / st.roundHist.length;
        if (roundOk) {
          st.prevRtt = st.rtt;
          st.rtt = st.rtt == null ? roundBest : (st.rtt * 0.65 + roundBest * 0.35);
          if (st.prevRtt != null) {
            const diff = Math.abs(st.rtt - st.prevRtt);
            st.jitter = st.jitter * 0.7 + diff * 0.3;
          }
          st.ok = true;
          st.lastOkAt = Date.now();
        } else {
          st.rtt = st.rtt != null ? st.rtt * 1.08 : null;
        }
        st.updatedAt = Date.now();
        st.score = st.ok
          ? (st.rtt || 999) + st.jitter * 0.35 + st.loss * 45
          : 1500 + st.loss * 200;
        for (const cat of ['domestic', 'foreign']) {
          const v = catAgg(cat);
          let ce = st[cat];
          if (!ce) ce = st[cat] = { rtt: null, ok: false, score: 2000, lastOkAt: 0 };
          if (v != null) {
            ce.rtt = ce.rtt == null ? v : (ce.rtt * 0.65 + v * 0.35);
            ce.ok = true;
            ce.lastOkAt = Date.now();
          }
          ce.score = ce.ok ? (ce.rtt || 999) + st.jitter * 0.35 + st.loss * 45 : 1500 + st.loss * 200;
        }
      });
      await Promise.all(jobs);
      this.emitUpdate();
    } finally {
      this.running = false;
    }
  }

  emitUpdate() {
    this.pendingEmit = true;
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      if (!this.pendingEmit) return;
      this.pendingEmit = false;
      this.emit('update', this.summary());
    }, 150);
  }

  summary() {
    const out = {};
    for (const [guid, st] of this.stats) {
      const targets = {};
      for (const [tid, ts] of Object.entries(st.targets)) {
        targets[tid] = {
          ms: ts.ms,
          ewma: ts.ewma,
          ok: ts.ok,
          loss: ts.lossHist.length ? ts.lossHist.reduce((x, y) => x + y, 0) / ts.lossHist.length : 0,
        };
      }
      out[guid] = {
        guid,
        name: st.name,
        ifIndex: st.ifIndex,
        ok: st.ok,
        rtt: st.rtt,
        jitter: st.jitter,
        loss: st.loss,
        score: st.score,
        updatedAt: st.updatedAt,
        lastOkAt: st.lastOkAt,
        hist: st.hist.slice(-90),
        targets,
        domestic: st.domestic ? { ok: st.domestic.ok, rtt: st.domestic.rtt, score: st.domestic.score } : null,
        foreign: st.foreign ? { ok: st.foreign.ok, rtt: st.foreign.rtt, score: st.foreign.score } : null,
      };
    }
    return out;
  }

  getStats(guid) { return this.stats.get(guid) || null; }

  getBestSmart(cands, freshnessMs = 12000) {
    const s = this.store.get();
    if (s.auto && s.auto.smartVpn) {
      const now = Date.now();
      let best = null;
      let bestScore = Infinity;
      for (const a of cands) {
        const st = this.stats.get(a.guid);
        if (!st || !st.ok) continue;
        if (now - st.lastOkAt > freshnessMs) continue;
        const d = st.domestic && st.domestic.ok ? st.domestic.score : 1500;
        const f = st.foreign && st.foreign.ok ? st.foreign.score : 1500;
        let sc = d * 0.5 + f * 0.5;
        if (isVpnAdapter(a)) {
          if (f <= 600) sc -= Math.min(80, 600 - f) * 0.4;
          if (f > 700) sc += 400;
        }
        if (sc < bestScore) { bestScore = sc; best = { adapter: a, stats: st }; }
      }
      if (best) return best;
    }
    return this.getBest(cands, freshnessMs);
  }

  getBest(cands, freshnessMs = 12000) {
    const now = Date.now();
    let best = null;
    for (const a of cands) {
      const st = this.stats.get(a.guid);
      if (!st || !st.ok) continue;
      if (now - st.lastOkAt > freshnessMs) continue;
      if (!best || st.score < best.stats.score) best = { adapter: a, stats: st };
    }
    return best;
  }

  async probeNow() {
    await this.tick();
    this.emitUpdate();
    return this.summary();
  }

  async speedTest(adapter) {
    const url = this.store.get().probe.speedTestUrl;
    const localAddress = adapter.ipv4 && adapter.ipv4[0] && adapter.ipv4[0].a;
    if (!localAddress || !url) return { ok: false, error: 'no target' };
    return new Promise((resolve) => {
      const started = Date.now();
      let bytes = 0;
      let finished = false;
      const done = (ok, error) => {
        if (finished) return;
        finished = true;
        const secs = Math.max(0.05, (Date.now() - started) / 1000);
        resolve(ok ? { ok: true, mbps: (bytes * 8) / secs / 1e6, bytes, secs } : { ok: false, error: error || 'failed', mbps: 0, bytes, secs });
      };
      const go = (u, depth) => {
        let parsed;
        try { parsed = new URL(u); } catch (_) { done(false, 'bad url'); return; }
        const mod = parsed.protocol === 'http:' ? http : https;
        const req = mod.get({
          hostname: parsed.hostname, port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
          path: parsed.pathname + parsed.search, localAddress, agent: false, timeout: 8000,
          headers: { 'User-Agent': 'InfinityAutoLAN/1.0', 'Accept': '*/*' },
        }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && depth < 3) {
            res.resume();
            go(new URL(res.headers.location, u).toString(), depth + 1);
            return;
          }
          if (res.statusCode !== 200) { res.resume(); done(false, 'HTTP ' + res.statusCode); return; }
          res.on('data', (chunk) => {
            bytes += chunk.length;
            if (Date.now() - started > 6000) {
              res.destroy();
              done(bytes > 0, 'timeout');
            }
          });
          res.on('end', () => done(bytes > 0));
          res.on('error', (e) => done(bytes > 0, e.message));
        });
        req.on('timeout', () => { req.destroy(); done(false, 'timeout'); });
        req.on('error', (e) => done(false, e.message));
      };
      go(url, 0);
    });
  }
}

module.exports = { ProbeService };
