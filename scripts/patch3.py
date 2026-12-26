# -*- coding: utf-8 -*-
p = 'src/main/probes.js'
s = open(p, encoding='utf-8').read()
start = s.index('  getBestSmart(cands, freshnessMs = 12000) {')
end = s.index('  getBest(cands, freshnessMs = 12000) {')
new_fn = """  getBestSmart(cands, freshnessMs = 12000) {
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

"""
s = s[:start] + new_fn + s[end:]
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('probes smart updated')

p = 'src/renderer/app.js'
s = open(p, encoding='utf-8').read()
a = s.index('function smartBest() {')
b = s.index('function rttClass(p) {')
new_smart = """function smartBest() {
  const c = cands();
  if (S.settings && S.settings.auto && S.settings.auto.smartVpn) {
    let best = null, bestScore = Infinity;
    for (const a of c) {
      const p = probeOf(a.guid);
      if (!p || !p.ok) continue;
      const d = p.domestic && p.domestic.ok ? p.domestic.score : 1500;
      const f = p.foreign && p.foreign.ok ? p.foreign.score : 1500;
      let sc = d * 0.5 + f * 0.5;
      if (isVpnA(a)) {
        if (f <= 600) sc -= Math.min(80, 600 - f) * 0.4;
        if (f > 700) sc += 400;
      }
      if (sc < bestScore) { bestScore = sc; best = a; }
    }
    if (best) return best;
  }
  let best = null;
  for (const a of c) {
    const p = probeOf(a.guid);
    if (!p || !p.ok) continue;
    if (!best || p.score < probeOf(best.guid).score) best = a;
  }
  return best || c.find((a) => a.guid === S.sw.preferredGuid) || orderedCands()[0] || c[0] || null;
}
"""
s = s[:a] + new_smart + s[b:]
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('renderer smart updated')
