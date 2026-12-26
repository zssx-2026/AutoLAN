import io

# ---------------- switcher.js ----------------
p = 'src/main/switcher.js'
s = open(p, encoding='utf-8').read()
s = s.replace("""    this.adopting = null;
    this.lastEnforce = 0;
  }""", """    this.adopting = null;
    this.lastEnforce = 0;
    this.lastFailAt = 0;
  }""")
s = s.replace("""      if (errors) {
        this.logger.error('switch', `切换失败：需要管理员权限 (${errors} 项度量设置未生效)`);""", """      if (errors) {
        this.lastFailAt = Date.now();
        this.logger.error('switch', `切换失败：需要管理员权限 (${errors} 项度量设置未生效)`);""")
s = s.replace("""      const history = (this.store.state.switchHistory || []).slice(-29);
      history.push({ t: Date.now(), from: this.preferredGuid, to: guid, toName: target.name, reason });
      this.store.patchState({""", """      const history = (this.store.state.switchHistory || []).slice(-29);
      history.push({ t: Date.now(), from: this.preferredGuid, to: guid, toName: target.name, reason });
      const order = (s.auto.priorityOrder || []).filter((g) => g !== guid);
      order.unshift(guid);
      for (const a of cands) if (!order.includes(a.guid)) order.push(a.guid);
      this.store.set({ auto: { priorityOrder: order } });
      this.store.patchState({""")
s = s.replace("""    const cands = this.candidates();
    if (!cands.length) return;
    const best = this.probes.getBest(cands);
    if (!best) return;""", """    const cands = this.candidates();
    if (!cands.length) return;
    if (now - this.lastFailAt < 15000) return;
    const best = this.probes.getBestSmart(cands);
    if (!best) return;""")
s = s.replace("""  async enforce() {""", """  async reorder(order) {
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

  async enforce() {""")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('switcher patched:', 'reorder' in s, 'getBestSmart' in s)

# ---------------- bindings.js ----------------
p = 'src/main/bindings.js'
s = open(p, encoding='utf-8').read()
s = s.replace("      const best = this.probes.getBest(cands);\n      if (best) return best.adapter;", "      const best = this.probes.getBestSmart(cands);\n      if (best) return best.adapter;")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('bindings patched:', 'getBestSmart' in s)

# ---------------- store.js ----------------
p = 'src/main/store.js'
s = open(p, encoding='utf-8').read()
s = s.replace("      restoreOnExit: false,\n      language: 'zh-CN',", "      restoreOnExit: false,\n      alwaysElevated: false,\n      language: 'zh-CN',")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('store patched:', 'alwaysElevated' in s)

# ---------------- preload.js ----------------
p = 'src/preload/preload.js'
s = open(p, encoding='utf-8').read()
s = s.replace("""  switcher: {
    preferred: (guid) => invoke('switch:preferred', guid),
    restore: () => invoke('switch:restore'),
  },""", """  switcher: {
    preferred: (guid) => invoke('switch:preferred', guid),
    restore: () => invoke('switch:restore'),
    reorder: (order) => invoke('switch:reorder', order),
  },""")
s = s.replace("""  app: {
    info: () => invoke('app:info'),
    quit: () => invoke('app:quit'),
    openExternal: (url) => invoke('app:openExternal', url),
  },""", """  app: {
    info: () => invoke('app:info'),
    quit: () => invoke('app:quit'),
    openExternal: (url) => invoke('app:openExternal', url),
    relaunchElevated: () => invoke('app:relaunchElevated'),
    elevatePersist: () => invoke('app:elevatePersist'),
    openPath: (p) => invoke('app:openPath', p),
  },""")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('preload patched:', 'reorder' in s, 'relaunchElevated' in s)
