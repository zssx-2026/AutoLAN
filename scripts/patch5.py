# -*- coding: utf-8 -*-
p = 'src/renderer/app.js'
s = open(p, encoding='utf-8').read()

# helper isExcludedA
if 'function isExcludedA(' not in s:
    s = s.replace("function adapterIconName(a) {", """function isExcludedA(a) {
  const ex = (S.settings && S.settings.auto && S.settings.auto.exclude) || [];
  const names = [String(a.name || '').toLowerCase(), String(a.desc || '').toLowerCase()];
  return ex.some((x) => {
    const q = String(x).trim().toLowerCase();
    return q && names.some((n) => n.includes(q));
  });
}
function adapterIconName(a) {""")

# dashboard adapter card actions: add exclude button
old = """      <button class="btn sm" data-speed="${esc(a.guid)}" ${busy ? 'disabled' : ''}>${busy ? '测速中…' : icon('gauge', 13) + ' 测速'}</button>
      <span class="spacer"></span>
      <span class="muted" style="font-size:11px">${a.metric4 != null ? '跃点 ' + a.metric4 : ''}</span>"""
new = """      <button class="btn sm" data-speed="${esc(a.guid)}" ${busy ? 'disabled' : ''}>${busy ? '测速中…' : icon('gauge', 13) + ' 测速'}</button>
      <button class="btn sm ${isExcludedA(a) ? 'danger' : 'ghost'}" data-exclude="${esc(a.name)}" title="排除后不参与自动探测与自动切换">${isExcludedA(a) ? '已排除' : '排除'}</button>
      <span class="spacer"></span>
      <span class="muted" style="font-size:11px">${a.metric4 != null ? '跃点 ' + a.metric4 : ''}</span>"""
if old in s:
    s = s.replace(old, new)
else:
    print('WARN dashboard action block missing')

# adapters page card: badge excluded + exclude button
old2 = """        ${a.connected ? `<button class="btn sm" data-speed="${esc(a.guid)}" ${busy ? 'disabled' : ''}>${busy ? '测速中…' : icon('gauge', 13) + ' 测速'}</button>` : ''}
        ${sp ? `<span class="badge ${sp.ok ? 'info' : 'bad'}">${sp.ok ? sp.mbps.toFixed(1) + ' Mbps' : '失败: ' + esc(sp.error || '')}</span>` : ''}"""
new2 = """        ${a.connected ? `<button class="btn sm" data-speed="${esc(a.guid)}" ${busy ? 'disabled' : ''}>${busy ? '测速中…' : icon('gauge', 13) + ' 测速'}</button>` : ''}
        <button class="btn sm ${isExcludedA(a) ? 'danger' : 'ghost'}" data-exclude="${esc(a.name)}" title="排除后不参与自动探测与自动切换">${isExcludedA(a) ? '已排除自动选择' : '排除自动选择'}</button>
        ${sp ? `<span class="badge ${sp.ok ? 'info' : 'bad'}">${sp.ok ? sp.mbps.toFixed(1) + ' Mbps' : '失败: ' + esc(sp.error || '')}</span>` : ''}"""
if old2 in s:
    s = s.replace(old2, new2)
else:
    print('WARN adapters action block missing')

# adapters page card name: excluded badge
old3 = """<div class="acard-name">${esc(a.name)} ${isPref ? '<span class="badge accent">优先</span>' : ''} ${a.connected ? '' : '<span class="badge bad">未连接</span>'}</div>"""
new3 = """<div class="acard-name">${esc(a.name)} ${isPref ? '<span class="badge accent">优先</span>' : ''} ${isExcludedA(a) ? '<span class="badge warn">已排除</span>' : ''} ${a.connected ? '' : '<span class="badge bad">未连接</span>'}</div>"""
if old3 in s:
    s = s.replace(old3, new3)

# click handler for exclude
if "data-exclude" not in s.split('function onPageClick')[1][:20000] or 'includeExcluded' not in s:
    s = s.replace("""  // restore metrics
  const rst = t.closest('[data-restore]');""", """  // toggle excluded adapter
  const exBtn = t.closest('[data-exclude]');
  if (exBtn) {
    const name = exBtn.dataset.exclude;
    const list = (S.settings.auto.exclude || []).slice();
    const low = name.toLowerCase();
    const idx = list.findIndex((x) => String(x).trim().toLowerCase() === low);
    if (idx >= 0) list.splice(idx, 1); else list.push(name);
    setSetting('auto.exclude', list).then((st) => {
      S.settings = st;
      renderPage();
      toast('info', idx >= 0 ? '已恢复参与自动选择' : '已排除该适配器', name);
    });
    return;
  }

  // restore metrics
  const rst = t.closest('[data-restore]');""")

# probe page excluded list display could be okay; also make placeholder mention case-insensitive
s = s.replace('名称包含以下关键字的链路不参与自动选择（逗号或换行分隔）', '名称包含以下关键字的链路不参与自动选择（不区分大小写，逗号或换行分隔；也可直接在适配器卡片上点“排除”）')

open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('exclude buttons patched')

# adapters.js: trim + case-insensitive (make robust)
p = 'src/main/adapters.js'
s = open(p, encoding='utf-8').read()
s = s.replace("""    for (const pat of ex) {
      if (!pat) continue;
      const p = String(pat).toLowerCase();
      if (a.name.toLowerCase().includes(p) || (a.desc || '').toLowerCase().includes(p)) return true;
    }""", """    for (const pat of ex) {
      const p = String(pat || '').trim().toLowerCase();
      if (!p) continue;
      if (a.name.toLowerCase().includes(p) || (a.desc || '').toLowerCase().includes(p)) return true;
    }""")
open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('adapters exclude normalized')
