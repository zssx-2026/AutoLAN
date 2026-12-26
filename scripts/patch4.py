# -*- coding: utf-8 -*-
# store.js
p = 'src/main/store.js'
s = open(p, encoding='utf-8').read()
s = s.replace("""    bind: {
      watchIntervalMs: 1500,
      autoApplyRules: true,
      includeChildren: true,
    },""", """    bind: {
      watchIntervalMs: 1500,
      autoApplyRules: true,
      autoBindAll: true,
      includeChildren: true,
    },""")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('store', 'autoBindAll' in s)

# bindings.js: rewrite onNewProcess & applyRulesNow
p = 'src/main/bindings.js'
s = open(p, encoding='utf-8').read()
a = s.index('  onNewProcess(proc) {')
b = s.index('  resolveTarget(adapterGuid) {')
new_block = """  onNewProcess(proc) {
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

"""
s = s[:a] + new_block + s[b:]

a = s.index('  applyRulesNow() {')
b = s.index('  networkProcesses() {')
new_apply = """  applyRulesNow() {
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

"""
s = s[:a] + new_apply + s[b:]
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('bindings rewritten')

# renderer: processes page toggle
p = 'src/renderer/app.js'
s = open(p, encoding='utf-8').read()
s = s.replace("""  return `${pageHead('进程绑定', '把指定程序的全部连接（含子进程）绑定到所选适配器，其余程序互不影响', '')}
    <div class="card" style="margin-bottom:14px">""", """  return `${pageHead('进程绑定', '把指定程序的全部连接（含子进程）绑定到所选适配器，其余程序互不影响', '')}
    <div class="card" style="margin-bottom:14px;display:flex;align-items:center;gap:14px">
      <div class="switch ${S.settings.bind.autoBindAll ? 'on' : ''}" data-toggle="bind.autoBindAll" title="自动绑定全部进程"></div>
      <div class="grow">
        <div style="font-weight:600">自动绑定全部进程</div>
        <div class="muted" style="font-size:12px">开启后，所有新启动的程序（不含系统进程）都会自动注入并绑定到当前选定的链路；关闭后仅对命中规则或手动绑定的程序生效。</div>
      </div>
      <button class="btn sm primary" id="btn-bind-all-now">${icon('zap', 13)} 立即绑定全部进程</button>
    </div>
    <div class="card" style="margin-bottom:14px">""")
s = s.replace("""  if (t.closest('#btn-apply-rules') || t.closest('#btn-apply-rules2')) {
    A.rules.applyNow().then((r) => { toast('success', '规则已应用', `已尝试绑定 ${r.applied || 0} 个进程`); });
    return;
  }""", """  if (t.closest('#btn-apply-rules') || t.closest('#btn-apply-rules2') || t.closest('#btn-bind-all-now')) {
    A.rules.applyNow().then((r) => { toast('success', '已开始绑定', `正在处理 ${r.applied || 0} 个进程`); });
    return;
  }""")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('renderer toggle added')
