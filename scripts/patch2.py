# -*- coding: utf-8 -*-
import io

# ---------- index.html: modal root ----------
p = 'src/renderer/index.html'
s = open(p, encoding='utf-8').read()
if 'modal-root' not in s:
    s = s.replace('  <div class="toasts" id="toasts"></div>', '  <div class="modal-backdrop" id="modal-root"></div>\n  <div class="toasts" id="toasts"></div>')
    open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('index ok')

# ---------- styles.css additions ----------
p = 'src/renderer/styles.css'
s = open(p, encoding='utf-8').read()
if '.modal-backdrop' not in s:
    s += """
/* ---------------- modal & drag ---------------- */
.modal-backdrop { position: fixed; inset: 0; background: rgba(4, 8, 18, 0.62); backdrop-filter: blur(6px); display: none; align-items: center; justify-content: center; z-index: 90; }
.modal-backdrop.show { display: flex; animation: fadeIn 0.2s ease; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
.modal { width: 460px; max-width: calc(100vw - 40px); background: var(--panel-solid); border: 1px solid var(--border-hi); border-radius: 18px; padding: 26px 26px 20px; box-shadow: var(--shadow); }
.modal h2 { margin: 12px 0 8px; font-size: 19px; }
.modal p { margin: 0 0 16px; color: var(--text-dim); font-size: 13px; line-height: 1.65; }
.modal-icon { width: 50px; height: 50px; border-radius: 14px; display: flex; align-items: center; justify-content: center; background: linear-gradient(145deg, color-mix(in srgb, var(--accent) 28%, transparent), color-mix(in srgb, var(--accent2) 16%, transparent)); border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent); color: var(--accent); }
.modal-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.prio-item { user-select: none; }
.prio-item.dragging { opacity: 0.35; }
.prio-item.dragover { border-color: color-mix(in srgb, var(--accent) 60%, transparent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
.drag-handle { cursor: grab; color: var(--text-mute); font-size: 14px; line-height: 1; letter-spacing: -1px; padding: 2px 2px 2px 0; flex: 0 0 auto; }
.drag-handle:active { cursor: grabbing; }
.target-row { grid-template-columns: 1fr 1.15fr 62px 82px 38px 28px; }
"""
    open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('css ok')

# ---------- app.js ----------
p = 'src/renderer/app.js'
s = open(p, encoding='utf-8').read()

# (a) smart/priority helpers after sortedCands
anchor = """function rttClass(p) {"""
helpers = """function orderedCands() {
  const c = cands();
  const order = (S.settings && S.settings.auto && S.settings.auto.priorityOrder) || [];
  const scoreOf = (a) => { const p = probeOf(a.guid); return p && p.ok ? p.score : 9999; };
  return c.slice().sort((a, b) => {
    const ia = order.indexOf(a.guid), ib = order.indexOf(b.guid);
    const wa = ia < 0 ? 1e6 + scoreOf(a) : ia;
    const wb = ib < 0 ? 1e6 + scoreOf(b) : ib;
    return wa - wb;
  });
}
function isVpnA(a) {
  if (!a) return false;
  const t = (a.type || '').toLowerCase();
  if (t === 'tunnel' || t === 'ppp') return true;
  return /vpn|tap-|wintun|wireguard|openvpn|anyconnect|easyconnect|sangfor|tailscale|zerotier|proxy|tunnel|tun\\b|warp/i.test((a.name || '') + ' ' + (a.desc || ''));
}
function smartBest() {
  const c = cands();
  if (S.settings && S.settings.auto && S.settings.auto.smartVpn) {
    let bestV = null;
    for (const a of c) {
      if (!isVpnA(a)) continue;
      const p = probeOf(a.guid);
      if (!p || !p.foreign || !p.foreign.ok) continue;
      if (!bestV || p.foreign.score < probeOf(bestV.guid).foreign.score) bestV = a;
    }
    if (bestV) return bestV;
  }
  let best = null;
  for (const a of c) {
    const p = probeOf(a.guid);
    if (!p || !p.ok) continue;
    if (!best || p.score < probeOf(best.guid).score) best = a;
  }
  return best || c.find((a) => a.guid === S.sw.preferredGuid) || orderedCands()[0] || c[0] || null;
}
function rttClass(p) {"""
s = s.replace(anchor, helpers, 1)

# bestAdapter -> smartBest
old_best = """function bestAdapter() {
  const c = cands();
  let best = null;
  for (const a of c) {
    const p = probeOf(a.guid);
    if (!p || !p.ok) continue;
    if (!best || p.score < probeOf(best.guid).score) best = a;
  }
  return best || (c.find((a) => a.guid === S.sw.preferredGuid) || c[0] || null);
}"""
if old_best in s:
    s = s.replace(old_best, """function bestAdapter() { return smartBest(); }""")
else:
    print('WARN bestAdapter pattern missing')

# (b) dashboard: ordered list + drag attributes
s = s.replace("""function pageDashboard() {
  const c = cands();
  const sorted = sortedCands();""", """function pageDashboard() {
  const c = cands();
  const sorted = orderedCands();""")

old_prio = """  const prioItems = sorted.slice(0, 6).map((a) => {
    const p = probeOf(a.guid);
    const sel = prefGuid === a.guid;
    return `<div class="prio-item ${sel ? 'sel' : ''}" data-pref="${esc(a.guid)}" title="点击设为优先网络">
      <span class="dot ${p && p.ok ? (p.rtt <= 60 ? 'dot-ok' : 'dot-warn') : 'dot-bad'}"></span>
      <span class="pname">${esc(a.name)}</span>
      ${sel ? '<span class="badge accent">优先</span>' : ''}
      <span class="pms ${rttClass(p)}">${p && p.rtt != null ? fmtMs(p.rtt) + ' ms' : '探测中'}</span>
    </div>`;
  }).join('') || '<div class="empty" style="padding:14px">暂无可用网络</div>';"""
new_prio = """  const prioItems = sorted.map((a, i) => {
    const p = probeOf(a.guid);
    const sel = prefGuid === a.guid;
    return `<div class="prio-item ${sel ? 'sel' : ''}" draggable="true" data-drag="${esc(a.guid)}" data-pref="${esc(a.guid)}" title="拖拽排序，点击设为优先网络">
      <span class="drag-handle" title="拖拽排序">⠿</span>
      <span class="dot ${p && p.ok ? (p.rtt <= 60 ? 'dot-ok' : 'dot-warn') : 'dot-bad'}"></span>
      <span class="pname">${esc(a.name)}${isVpnA(a) ? ' <span class="badge vpn" style="margin-left:4px">VPN</span>' : ''}</span>
      ${i === 0 && sel ? '<span class="badge accent">优先</span>' : ''}
      ${p && p.foreign && p.foreign.ok ? `<span class="badge ${isVpnA(a) ? 'vpn' : 'info'}" title="外网探活">外网 ${fmtMs(p.foreign.rtt)}ms</span>` : ''}
      <span class="pms ${rttClass(p)}">${p && p.rtt != null ? fmtMs(p.rtt) + ' ms' : '探测中'}</span>
    </div>`;
  }).join('') || '<div class="empty" style="padding:14px">暂无可用网络</div>';"""
if old_prio in s:
    s = s.replace(old_prio, new_prio)
else:
    print('WARN prio block missing')

s = s.replace("""    <div class="card-title" style="margin-bottom:6px">${icon('zap', 14)} 实时排名 <span class="right">点击切换</span></div>
    <div class="prio-list">${prioItems}</div>
    <div class="muted" style="font-size:11.5px;margin-top:10px;line-height:1.5">
      切换条件：延迟优 ${S.settings.auto.improvementMs}ms 且 ≥${S.settings.auto.improvementPct}%，连续 ${S.settings.auto.stability} 次胜出，冷却 ${S.settings.auto.cooldownSec}s
    </div>""", """    <div class="card-title" style="margin-bottom:6px">${icon('zap', 14)} 网络优先级 <span class="right">拖拽排序 · 点击切换</span></div>
    <div class="prio-list" id="prio-list">${prioItems}</div>
    <div class="muted" style="font-size:11.5px;margin-top:10px;line-height:1.5">
      ${S.settings.auto.smartVpn ? '<span class="badge vpn" style="margin-right:4px">智能路由</span>VPN 可访问外网时优先 VPN，否则选择综合最快的链路。<br/>' : ''}切换条件：延迟优 ${S.settings.auto.improvementMs}ms 且 ≥${S.settings.auto.improvementPct}%，连续 ${S.settings.auto.stability} 次胜出，冷却 ${S.settings.auto.cooldownSec}s
    </div>""")

# (c) adapters page: add domestic/foreign badges + VPN badge
s = s.replace("""      <div class="acard-meta">${adapterBadges(a)}<span class="badge">${a.connected ? '已连接' : '未连接'}</span>${a.speedMbps ? `<span class="badge">${a.speedMbps} Mbps</span>` : ''}<span class="badge mono">ifIndex ${a.ifIndex}</span></div>""", """      <div class="acard-meta">${adapterBadges(a)}${isVpnA(a) ? '<span class="badge vpn">VPN</span>' : ''}<span class="badge">${a.connected ? '已连接' : '未连接'}</span>${a.speedMbps ? `<span class="badge">${a.speedMbps} Mbps</span>` : ''}<span class="badge mono">ifIndex ${a.ifIndex}</span>${p && cand ? `<span class="badge ${p.domestic && p.domestic.ok ? 'ok' : 'bad'}">国内 ${p.domestic && p.domestic.ok ? fmtMs(p.domestic.rtt) + 'ms' : '不可达'}</span><span class="badge ${p.foreign && p.foreign.ok ? 'ok' : 'bad'}">外网 ${p.foreign && p.foreign.ok ? fmtMs(p.foreign.rtt) + 'ms' : '不可达'}</span>` : ''}</div>""")

# (d) probe page: smart toggle + category select in target rows
s = s.replace("""      <input type="number" data-target="port" value="${t.port}" min="1" max="65535" placeholder="端口" />
      <span class="switch sm ${t.enabled ? 'on' : ''}" data-target-toggle="enabled" title="启用/禁用"></span>""", """      <input type="number" data-target="port" value="${t.port}" min="1" max="65535" placeholder="端口" />
      <select data-target="category" title="目标分类"><option value="domestic" ${(t.category || 'domestic') === 'domestic' ? 'selected' : ''}>国内</option><option value="foreign" ${t.category === 'foreign' ? 'selected' : ''}>海外</option></select>
      <span class="switch sm ${t.enabled ? 'on' : ''}" data-target-toggle="enabled" title="启用/禁用"></span>""")
s = s.replace("""        <div class="form-row"><div class="fl"><span class="ft">进程自动选最快</span><span class="fd">规则使用“自动”时，按当前最快链路注入</span></div><div class="fr"><span class="switch ${s.auto.perProcess ? 'on' : ''}" data-toggle="auto.perProcess"></span></div></div>""", """        <div class="form-row"><div class="fl"><span class="ft">进程自动选最快</span><span class="fd">规则使用“自动”时，按当前最快链路注入</span></div><div class="fr"><span class="switch ${s.auto.perProcess ? 'on' : ''}" data-toggle="auto.perProcess"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">智能路由（VPN 优先外网）</span><span class="fd">VPN 可访问海外目标时自动把 VPN 链路置顶；否则选择国内与海外综合最快的链路</span></div><div class="fr"><span class="switch ${s.auto.smartVpn ? 'on' : ''}" data-toggle="auto.smartVpn"></span></div></div>""")
s = s.replace("""        <div class="muted" style="font-size:11.5px;margin-top:8px">建议至少 2 个不同网络的公共 IP，避免误判</div>""", """        <div class="muted" style="font-size:11.5px;margin-top:8px">默认探活：google.com / youtube.com（海外）与 aliyun.com / 163.com / bilibili.com（国内），按适配器分别解析并测 TCP 握手延迟</div>""")

# (e) settings page: admin controls
s = s.replace("""        <div class="form-row"><div class="fl"><span class="ft">开机自动启动</span><span class="fd">登录 Windows 后自动运行 AutoLAN（安装版）</span></div><div class="fr"><span class="switch ${s.general.startWithWindows ? 'on' : ''}" data-toggle="general.startWithWindows"></span></div></div>""", """        <div class="form-row"><div class="fl"><span class="ft">开机自动启动</span><span class="fd">登录 Windows 后自动运行 AutoLAN（安装版）</span></div><div class="fr"><span class="switch ${s.general.startWithWindows ? 'on' : ''}" data-toggle="general.startWithWindows"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">始终以管理员身份运行</span><span class="fd">启动时自动请求 UAC 提权（切换网络优先级、安装驱动都需要）</span></div><div class="fr">${(S.info && S.info.elevated) ? '<span class="badge ok">当前已是管理员</span>' : '<button class="btn sm" id="btn-elevate-now">以管理员身份重启</button>'}<span class="switch ${s.general.alwaysElevated ? 'on' : ''}" data-toggle="general.alwaysElevated"></span></div></div>""")

s = s.replace("""  if (t.closest('#btn-open-data')) { A.app.openExternal('file:///' + String((S.info && S.info.userData) || '').replace(/\\\\/g, '/')); return; }""", """  if (t.closest('#btn-open-data')) { A.app.openPath((S.info && S.info.userData) || ''); return; }
  if (t.closest('#btn-elevate-now')) { A.app.relaunchElevated(); return; }""")

# toggle handler: relaunch when alwaysElevated turned on and not elevated
s = s.replace("""      if (path === 'auto.enabled' || path === 'auto.global') { renderNav(); if (S.page === 'dashboard') renderPage(); }""", """      if (path === 'auto.enabled' || path === 'auto.global') { renderNav(); if (S.page === 'dashboard') renderPage(); }
      if (path === 'general.alwaysElevated' && next && S.info && !S.info.elevated) A.app.relaunchElevated();""")

# (f) modal + drag handlers in wireRenderer, before content.addEventListener('click', ...)
s = s.replace("""function wireRenderer() {
  const content = $('#content');
  content.addEventListener('click', onPageClick);""", """let dragGuid = null;
function wireDrag() {
  const content = $('#content');
  content.addEventListener('dragstart', (e) => {
    const it = e.target.closest && e.target.closest('[data-drag]');
    if (!it) return;
    dragGuid = it.dataset.drag;
    it.classList.add('dragging');
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', dragGuid); } catch (_) { /* ignore */ } }
  });
  content.addEventListener('dragend', (e) => {
    const it = e.target.closest && e.target.closest('[data-drag]');
    if (it) it.classList.remove('dragging');
    $$('.prio-item.dragover').forEach((x) => x.classList.remove('dragover'));
    dragGuid = null;
  });
  content.addEventListener('dragover', (e) => {
    const it = e.target.closest && e.target.closest('[data-drag]');
    if (!it || !dragGuid) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    $$('.prio-item.dragover').forEach((x) => { if (x !== it) x.classList.remove('dragover'); });
    if (it.dataset.drag !== dragGuid) it.classList.add('dragover');
  });
  content.addEventListener('drop', (e) => {
    const it = e.target.closest && e.target.closest('[data-drag]');
    if (!it || !dragGuid) return;
    e.preventDefault();
    const targetGuid = it.dataset.drag;
    const fromGuid = dragGuid;
    dragGuid = null;
    if (targetGuid === fromGuid) return;
    const order = orderedCands().map((a) => a.guid);
    const from = order.indexOf(fromGuid), to = order.indexOf(targetGuid);
    if (from < 0 || to < 0) return;
    order.splice(from, 1);
    order.splice(to, 0, fromGuid);
    A.switcher.reorder(order).then((r) => {
      if (r && r.ok) toast('success', '网络优先级已更新', '置顶：' + ((adapterByGuid(order[0]) || {}).name || ''));
      else if (r && r.error === 'need-admin') toast('error', '需要管理员权限', '点击“以管理员身份重启”后再试');
    });
  });
}
function showElevationModal() {
  const root = $('#modal-root');
  if (!root) return;
  root.innerHTML = '<div class="modal"><div class="modal-icon">' + icon('shield', 26) + '</div><h2>需要管理员权限</h2><p>切换网络优先级、修改接口跃点、创建 TUN 适配器与安装网络驱动都需要管理员权限。<br/>是否以管理员身份重新启动 Infinity AutoLAN？</p><div class="modal-actions"><button class="btn primary" id="elev-once">' + icon('shield', 14) + ' 以管理员身份重启</button><button class="btn" id="elev-always">' + icon('check', 14) + ' 始终以管理员身份运行</button><button class="btn ghost" id="elev-skip">暂不</button></div><div class="muted" style="font-size:11.5px;margin-top:10px">选择“始终以管理员身份运行”后会记住选择，每次启动自动请求 UAC 提权。</div></div>';
  root.classList.add('show');
  $('#elev-once').onclick = () => A.app.relaunchElevated();
  $('#elev-always').onclick = () => A.app.elevatePersist();
  $('#elev-skip').onclick = () => root.classList.remove('show');
}

function wireRenderer() {
  const content = $('#content');
  wireDrag();
  content.addEventListener('click', onPageClick);""")

# boot: show elevation modal
s = s.replace("""    const savedPage = (data.settings.ui && data.settings.ui.page) || 'dashboard';
    S.page = savedPage;
    renderNav();""", """    const savedPage = (data.settings.ui && data.settings.ui.page) || 'dashboard';
    S.page = savedPage;
    renderNav();
    if (S.info && S.info.elevated === false && !S.info.skipElevationPrompt) setTimeout(showElevationModal, 500);""")

# afterRender: canvas color fix
s = s.replace("""    $$('canvas[data-spark]').forEach((cv) => {
      const p = probeOf(cv.dataset.spark);
      drawSpark(cv, p ? p.hist : [], { lineWidth: 1.8, dot: 2.4, color: p && p.ok ? 'var(--accent)' : void 0, color2: p ? scoreColor(p) : '' });
    });""", """    $$('canvas[data-spark]').forEach((cv) => {
      const p = probeOf(cv.dataset.spark);
      drawSpark(cv, p ? p.hist : [], { lineWidth: 1.8, dot: 2.4, color: p && !p.ok ? '#ff5f7e' : undefined });
    });""")

open(p, 'w', encoding='utf-8', newline='\n').write(s)
print('app.js patched')
