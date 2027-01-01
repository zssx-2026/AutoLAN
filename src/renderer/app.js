'use strict';
/* =====================================================================
 * Infinity AutoLAN — renderer
 * ===================================================================== */
const A = window.autolan;

const S = {
  settings: null,
  adapters: [],
  probes: {},
  sw: {},
  procs: [],
  logs: [],
  infinity: {},
  tun: {},
  info: {},
  update: null,
  page: 'dashboard',
  logsPaused: false,
  logFilter: { level: 'all', cat: 'all', q: '' },
  logAutoScroll: true,
  procSearch: '',
  speed: {},
  speedBusy: {},
  launching: false,
  pending2fa: null,
  infTab: 'login',
  procIcons: {},
  procIconPending: new Set(),
  renderQueued: false,
  tickTimer: null,
};

/* ---------------- icons ---------------- */
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  wifi: '<path d="M2.5 8.6a15 15 0 0 1 19 0"/><path d="M5.6 12a10.4 10.4 0 0 1 12.8 0"/><path d="M8.7 15.3a5.6 5.6 0 0 1 6.6 0"/><circle cx="12" cy="18.6" r="1.1" fill="currentColor" stroke="none"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1" fill="currentColor" stroke="none"/>',
  activity: '<path d="M2.5 12h4l2.6-7.5L14 19.5l2.6-7.5h4.9"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.3-4 4.2-6 7.5-6s6.2 2 7.5 6"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7 9.5l3 2.7-3 2.7M12.5 15H17"/>',
  zap: '<path d="M13 2.5L4.5 13.5H11l-1 8 8.5-11H12l1-8z"/>',
  shield: '<path d="M12 3l8 3v5.6c0 4.6-3.6 7.9-8 9.4-4.4-1.5-8-4.8-8-9.4V6l8-3z"/><path d="M9 12l2.2 2.2L15.3 10"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4.5v4.2h-4.2"/>',
  check: '<path d="M4.5 12.5l4.6 4.6L19.5 6.6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  folder: '<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.6l2 2.2h8.4A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-11z"/>',
  download: '<path d="M12 3v12M7 10.5l5 5 5-5M4 20h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.5 4 5.5 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.5-4-9s1.4-6.5 4-9z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  ethernet: '<rect x="4" y="4" width="16" height="9.5" rx="1.6"/><path d="M8 13.5V19M16 13.5V19M12 13.5V19"/>',
  tunnel: '<path d="M3 20v-6a9 9 0 0 1 18 0v6"/><path d="M7 20v-6a5 5 0 0 1 10 0v6"/>',
  power: '<path d="M12 3v9"/><path d="M6.4 6.8a8 8 0 1 0 11.2 0"/>',
  gauge: '<path d="M4 17a9 9 0 1 1 16 0"/><path d="M12 14l3.5-3.5"/><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  play: '<path d="M7 4.5l12 7.5-12 7.5v-15z"/>',
};
function icon(name, size = 18) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.zap}</svg>`;
}

/* ---------------- utils ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtMs(v, digits = 0) {
  if (v == null || !Number.isFinite(v)) return '—';
  return v >= 100 ? v.toFixed(0) : v.toFixed(digits);
}
function fmtTime(t) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function fmtDateTime(t) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function relTime(t) {
  if (!t) return '';
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 5) return '刚刚';
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  return `${Math.floor(s / 3600)} 小时前`;
}
function cands() {
  const s = S.settings;
  if (!s) return [];
  const ex = (s.auto.exclude || []).map((x) => String(x).toLowerCase()).filter(Boolean);
  const tunName = s.tun.adapterName;
  return S.adapters.filter((a) => {
    if (!a.connected || !a.ipv4 || !a.ipv4.length) return false;
    if (tunName && a.name === tunName) return false;
    for (const p of ex) if (a.name.toLowerCase().includes(p) || (a.desc || '').toLowerCase().includes(p)) return false;
    return true;
  }).sort((a, b) => a.ifIndex - b.ifIndex);
}
function adapterByGuid(guid) {
  return S.adapters.find((a) => a.guid === guid) || null;
}
function probeOf(guid) {
  return S.probes[guid] || null;
}
function isExcludedA(a) {
  const ex = (S.settings && S.settings.auto && S.settings.auto.exclude) || [];
  const names = [String(a.name || '').toLowerCase(), String(a.desc || '').toLowerCase()];
  return ex.some((x) => {
    const q = String(x).trim().toLowerCase();
    return q && names.some((n) => n.includes(q));
  });
}
function adapterIconName(a) {
  if (!a) return 'wifi';
  const t = (a.type || '').toLowerCase();
  if (t === 'wifi' || t === 'wlan') return 'wifi';
  if (a.virtual || t === 'tunnel' || t === 'ppp' || /vpn|tap|wintun|tun/i.test(a.name + ' ' + a.desc)) return 'tunnel';
  return 'ethernet';
}
function adapterBadges(a) {
  const out = [];
  if (a.virtual || /vpn|tap|tun/i.test(a.name + ' ' + a.desc)) out.push('<span class="badge vpn">VPN / 虚拟</span>');
  else if ((a.type || '') === 'wifi') out.push('<span class="badge">Wi-Fi</span>');
  else out.push('<span class="badge">有线</span>');
  if (a.gw4) out.push('<span class="badge">默认网关</span>');
  return out.join('');
}
function bestAdapter() { return smartBest(); }
function sortedCands() {
  return cands().slice().sort((a, b) => {
    const pa = probeOf(a.guid), pb = probeOf(b.guid);
    const sa = pa && pa.ok ? pa.score : 9999;
    const sb = pb && pb.ok ? pb.score : 9999;
    return sa - sb;
  });
}
function orderedCands() {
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
  return /vpn|tap-|wintun|wireguard|openvpn|anyconnect|easyconnect|sangfor|tailscale|zerotier|proxy|tunnel|tun\b|warp/i.test((a.name || '') + ' ' + (a.desc || ''));
}
function smartBest() {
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
function tunAdapter() {
  const name = S.settings && S.settings.tun && S.settings.tun.adapterName;
  if (!name) return null;
  const a = S.adapters.find((x) => x.name === name && x.connected && x.ipv4 && x.ipv4.length);
  return a || null;
}
function bindTargets() {
  const list = sortedCands().map((a) => ({ guid: a.guid, name: a.name, ip: (a.ipv4 && a.ipv4[0] && a.ipv4[0].a) || '' }));
  const ta = tunAdapter();
  if (ta) list.push({ guid: ta.guid, name: ta.name + '（TUN 智能出口）', ip: (ta.ipv4 && ta.ipv4[0] && ta.ipv4[0].a) || '' });
  return list;
}
function rttClass(p) {
  if (!p || !p.ok) return 'bad';
  if (p.rtt <= 60) return 'ok';
  if (p.rtt <= 160) return 'warn';
  return 'bad';
}
function scoreColor(p) { return p && p.ok ? (p.rtt <= 60 ? 'var(--ok)' : p.rtt <= 160 ? 'var(--warn)' : 'var(--bad)') : 'var(--bad)'; }

function toast(type, title, text, ms = 3600) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${type || ''}`;
  const ic = type === 'success' ? 'check' : type === 'error' ? 'x' : type === 'warn' ? 'zap' : 'activity';
  el.innerHTML = `<div style="color:${type === 'error' ? 'var(--bad)' : type === 'success' ? 'var(--ok)' : 'var(--accent)'};margin-top:1px">${icon(ic, 16)}</div><div><div class="tt">${esc(title)}</div>${text ? `<div class="tx">${esc(text)}</div>` : ''}</div>`;
  box.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 280); }, ms);
}

function patchFor(path, value) {
  const parts = path.split('.');
  const root = {};
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] = {}; cur = cur[parts[i]]; }
  cur[parts[parts.length - 1]] = value;
  return root;
}
function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
async function setSetting(path, value) {
  S.settings = await A.settings.set(patchFor(path, value));
  return S.settings;
}

/* ---------------- nav ---------------- */
const NAV = [
  { id: 'dashboard', label: '仪表盘', icon: 'dashboard' },
  { id: 'adapters', label: '网络适配器', icon: 'wifi' },
  { id: 'processes', label: '进程绑定', icon: 'cpu' },
  { id: 'rules', label: '智能规则', icon: 'list', badge: () => (S.settings ? S.settings.rules.length : 0) },
  { id: 'probe', label: '探测与自动切换', icon: 'activity' },
  { id: 'infinity', label: 'Infinity 账户', icon: 'user' },
  { id: 'settings', label: '设置', icon: 'sliders' },
  { id: 'logs', label: '日志', icon: 'terminal' },
];

function renderNav() {
  const nav = $('#nav');
  nav.innerHTML = NAV.map((n) => {
    const b = n.badge ? n.badge() : null;
    return `<div class="nav-item ${S.page === n.id ? 'active' : ''}" data-page="${n.id}">${icon(n.icon, 18)}<span>${n.label}</span>${b ? `<span class="nav-badge">${b}</span>` : ''}</div>`;
  }).join('');
  nav.onclick = (e) => {
    const item = e.target.closest('.nav-item');
    if (item) go(item.dataset.page);
  };
  renderAcctMini();
}

function renderAcctMini() {
  const el = $('#acct-mini');
  if (!el) return;
  const inf = S.infinity || {};
  if (inf.loggedIn) {
    const nm = inf.displayName || inf.username || 'Infinity';
    el.innerHTML = `<div class="avatar">${esc((nm || 'I').slice(0, 1).toUpperCase())}</div><div class="grow"><div class="acct-name">${esc(nm)}</div><div class="acct-sub">@${esc(inf.username || 'infinity')} · 已登录</div></div>`;
  } else {
    el.innerHTML = `<div class="avatar" style="background:rgba(130,150,200,.25)">${icon('user', 15)}</div><div class="grow"><div class="acct-name">Infinity 账号</div><div class="acct-sub">登录后同步您的设置</div></div>`;
  }
  el.onclick = () => go('infinity');
}

function go(page) {
  if (!page) return;
  S.page = page;
  renderNav();
  renderPage();
  const content = $('#content');
  if (content) content.scrollTop = 0;
  try { A.settings.set({ ui: { page } }); } catch (_) { /* ignore */ }
}

function updateHeader() {
  const pill = $('#egress-pill');
  if (!pill) return;
  const prefGuid = S.sw.preferredGuid;
  const pref = prefGuid ? adapterByGuid(prefGuid) : null;
  const best = bestAdapter();
  const target = pref || best;
  const p = target ? probeOf(target.guid) : null;
  const dot = $('#egress-dot');
  const txt = $('#egress-text');
  const ms = $('#egress-ms');
  if (!target) {
    dot.className = 'dot dot-bad';
    txt.textContent = '未检测到可用网络';
    ms.textContent = '';
    pill.classList.remove('active');
  } else {
    pill.classList.add('active');
    dot.className = `dot ${p && p.ok ? 'dot-ok' : 'dot-warn'} ${p && !p.ok ? 'pulse' : ''}`;
    txt.textContent = `${pref ? '优先' : '推荐'} · ${target.name}`;
    ms.textContent = p && p.rtt != null ? `${fmtMs(p.rtt)} ms` : '探测中';
    ms.style.color = scoreColor(p);
  }
}

/* ---------------- charts ---------------- */
function drawSpark(canvas, hist, opts = {}) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(20, Math.round(rect.width)), h = Math.max(12, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!hist || hist.length < 2) {
    ctx.strokeStyle = 'rgba(140,160,220,0.22)';
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(0, h * 0.65);
    ctx.lineTo(w, h * 0.65);
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  const accent = opts.color || getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5b8cff';
  const pts = hist.slice(-70);
  const vals = pts.map((p) => p.rtt).filter((v) => v != null);
  if (!vals.length) return;
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 4) { hi += 3; lo = Math.max(0, lo - 3); }
  const padTop = 8, padBottom = 6;
  const xOf = (i) => (i / (pts.length - 1)) * w;
  const yOf = (v) => h - padBottom - ((v - lo) / (hi - lo)) * (h - padTop - padBottom);

  // grid
  ctx.strokeStyle = 'rgba(140,160,220,0.10)';
  ctx.lineWidth = 1;
  for (let g = 1; g <= 2; g++) {
    const gy = padTop + ((h - padTop - padBottom) * g) / 3;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
  }

  // segments
  const segs = [];
  let cur = [];
  pts.forEach((p, i) => {
    if (p.rtt == null) { if (cur.length) { segs.push(cur); cur = []; } }
    else cur.push({ x: xOf(i), y: yOf(p.rtt) });
  });
  if (cur.length) segs.push(cur);

  for (const seg of segs) {
    if (!seg.length) continue;
    const pathLine = () => {
      ctx.beginPath();
      ctx.moveTo(seg[0].x, seg[0].y);
      for (let i = 1; i < seg.length; i++) {
        const a = seg[i - 1], b = seg[i];
        const mx = (a.x + b.x) / 2;
        ctx.bezierCurveTo(mx, a.y, mx, b.y, b.x, b.y);
      }
    };
    if (seg.length >= 2) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, hexA(accent, 0.28));
      grad.addColorStop(1, hexA(accent, 0.0));
      pathLine();
      ctx.lineTo(seg[seg.length - 1].x, h);
      ctx.lineTo(seg[0].x, h);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
    pathLine();
    ctx.strokeStyle = accent;
    ctx.lineWidth = opts.lineWidth || 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    const last = seg[seg.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, opts.dot || 3, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(last.x, last.y, (opts.dot || 3) + 3, 0, Math.PI * 2);
    ctx.fillStyle = hexA(accent, 0.18);
    ctx.fill();
  }
}
function hexA(hex, a) {
  let h = String(hex).trim();
  if (!h.startsWith('#')) return `rgba(120,140,255,${a})`;
  if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/* =====================================================================
 *  PAGES
 * ===================================================================== */
function pageHead(title, sub, actions = '') {
  return `<div class="page-head"><div><h1>${esc(title)}</h1><p>${sub || ''}</p></div><div class="page-actions">${actions}</div></div>`;
}

/* ---------------------------- Dashboard ---------------------------- */
function pageDashboard() {
  const c = cands();
  const sorted = orderedCands();
  const prefGuid = S.sw.preferredGuid;
  const best = bestAdapter();
  const target = (prefGuid && adapterByGuid(prefGuid)) || best;
  const tp = target ? probeOf(target.guid) : null;
  const autoOn = S.settings.auto.enabled && S.settings.auto.global;
  const boundCount = S.procs.filter((p) => p.binding).length;

  let heroHtml;
  if (!target) {
    heroHtml = `<div class="card hero-main"><div class="empty"><div class="big">${icon('wifi', 40)}</div>未检测到可用的网络适配器<br/><span class="muted">请确认已连接 Wi-Fi / 有线 / VPN</span></div></div>`;
  } else {
    const isPref = prefGuid === target.guid;
    heroHtml = `<div class="card hero-main glow">
      <div class="hero-top">
        <div class="adapter-avatar">${icon(adapterIconName(target), 24)}</div>
        <div class="grow">
          <div class="hero-name">${esc(target.name)}
            ${isPref ? '<span class="badge accent">当前优先</span>' : ''}
            ${best && best.guid === target.guid ? '<span class="badge ok">最快链路</span>' : ''}
            ${adapterBadges(target)}
          </div>
          <div class="hero-desc" title="${esc(target.desc)}">${esc(target.desc || '')}</div>
          <div class="hero-ip">${esc((target.ipv4 && target.ipv4[0] && target.ipv4[0].a) || '—')}${target.gw4 ? ' · 网关 ' + esc(target.gw4) : ''} · ifIndex ${target.ifIndex}</div>
        </div>
      </div>
      <div class="hero-metrics">
        <div class="metric-big ${tp && tp.ok ? (tp.rtt <= 60 ? 'ok' : 'bad') : 'bad'}">
          <span class="val" id="hero-rtt">${tp && tp.rtt != null ? fmtMs(tp.rtt) : '—'}</span><span class="unit">ms 延迟</span>
        </div>
        <div class="metric-item"><span class="lbl">抖动</span><span class="num" id="hero-jitter">${tp ? fmtMs(tp.jitter) + ' ms' : '—'}</span></div>
        <div class="metric-item"><span class="lbl">丢包</span><span class="num">${tp ? (tp.loss * 100).toFixed(0) + '%' : '—'}</span></div>
        <div class="metric-item"><span class="lbl">综合得分</span><span class="num">${tp && tp.ok ? tp.score.toFixed(0) : '—'}</span></div>
      </div>
      <div class="hero-chart"><canvas class="spark" id="hero-spark"></canvas></div>
      <div class="hero-actions">
        <button class="btn sm" id="btn-probe-now">${icon('refresh', 14)} 立即探测</button>
        ${isPref ? `<button class="btn sm ghost" id="btn-restore">${icon('power', 14)} 恢复系统默认度量</button>` : ''}
        <span class="muted" style="font-size:12px">每 ${S.settings.probe.intervalMs}ms 探测一次 · 最近更新 ${tp && tp.updatedAt ? relTime(tp.updatedAt) : '—'}</span>
      </div>
    </div>`;
  }

  const prioItems = sorted.map((a, i) => {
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
  }).join('') || '<div class="empty" style="padding:14px">暂无可用网络</div>';

  const autoCard = `<div class="card auto-card">
    <div class="auto-head">
      <div class="switch ${autoOn ? 'on' : ''}" data-toggle="auto.enabled" data-toggle-also="auto.global" data-force="true" title="自动切换到最快网络"></div>
      <div class="grow">
        <div class="auto-state">${autoOn ? '自动优先切换 · 已开启' : '自动优先切换 · 已关闭'}</div>
        <div class="auto-sub">${autoOn ? '持续探测各链路延迟，明显更快的链路将自动上线' : '当前为手动优先，开启后将自动选择最快的网络'}</div>
      </div>
    </div>
    <div class="hr"></div>
    <div class="card-title" style="margin-bottom:6px">${icon('zap', 14)} 网络优先级 <span class="right">拖拽排序 · 点击切换</span></div>
    <div class="prio-list" id="prio-list">${prioItems}</div>
    <div class="muted" style="font-size:11.5px;margin-top:10px;line-height:1.5">
      ${S.settings.auto.smartVpn ? '<span class="badge vpn" style="margin-right:4px">智能路由</span>VPN 可访问外网时优先 VPN，否则选择综合最快的链路。<br/>' : ''}切换条件：延迟优 ${S.settings.auto.improvementMs}ms 且 ≥${S.settings.auto.improvementPct}%，连续 ${S.settings.auto.stability} 次胜出，冷却 ${S.settings.auto.cooldownSec}s
    </div>
  </div>`;

  const cards = sorted.map((a) => adapterCard(a)).join('') || '<div class="empty">暂无可用网络</div>';

  const activeProcs = S.procs.slice().sort((a, b) => (b.binding ? 1 : 0) - (a.binding ? 1 : 0) || b.tcpCount - a.tcpCount).slice(0, 6);
  const procHtml = activeProcs.length ? activeProcs.map((p) => procRowCompact(p)).join('') : '<div class="empty">暂无活跃网络进程</div>';
  const recentLogs = S.logs.slice(-7).reverse().map((l) => logLineHtml(l)).join('') || '<div class="empty">暂无日志</div>';

  return `${pageHead('仪表盘', '实时评估每条网络链路，自动把最快的链路放到最前面', `
      <button class="btn" id="btn-probe-now2">${icon('refresh', 15)} 立即探测</button>
      <button class="btn" id="btn-open-adapters">${icon('wifi', 15)} 网络适配器</button>
    `)}
    <div class="hero">${heroHtml}${autoCard}</div>
    <div class="stat-tiles">
      <div class="stat-tile"><span class="sv">${c.length}</span><span class="sl">可用网络链路</span></div>
      <div class="stat-tile"><span class="sv">${boundCount}</span><span class="sl">已绑定进程</span></div>
      <div class="stat-tile"><span class="sv">${S.settings.rules.length}</span><span class="sl">智能规则</span></div>
      <div class="stat-tile"><span class="sv">${S.sw.lastSwitchAt ? relTime(S.sw.lastSwitchAt) : '—'}</span><span class="sl">最近切换</span></div>
    </div>
    <div class="section-title">网络链路</div>
    <div class="adapter-cards">${cards}</div>
    <div class="grid grid-2" style="margin-top:16px">
      <div class="card">
        <div class="card-title">${icon('cpu', 14)} 活跃进程 <span class="right"><span class="link" data-goto="processes">管理绑定 →</span></span></div>
        ${procHtml}
      </div>
      <div class="card">
        <div class="card-title">${icon('terminal', 14)} 最近日志 <span class="right"><span class="link" data-goto="logs">查看全部 →</span></span></div>
        ${recentLogs}
      </div>
    </div>`;
}

function adapterCard(a) {
  const p = probeOf(a.guid);
  const isPref = S.sw.preferredGuid === a.guid;
  const best = bestAdapter();
  const sp = S.speed[a.guid];
  const busy = S.speedBusy[a.guid];
  return `<div class="card acard ${isPref ? 'preferred' : ''}">
    <div class="acard-top">
      <div class="adapter-avatar sm">${icon(adapterIconName(a), 19)}</div>
      <div class="grow">
        <div class="acard-name">${esc(a.name)} ${isPref ? '<span class="badge accent">优先</span>' : ''}${best && best.guid === a.guid && !isPref ? '<span class="badge ok">最快</span>' : ''}</div>
        <div class="acard-sub" title="${esc(a.desc)}">${esc(a.desc || '')}</div>
      </div>
    </div>
    <div class="acard-nums">
      <div class="acard-num ${rttClass(p)}">${p && p.rtt != null ? fmtMs(p.rtt) : '—'}<small>ms</small></div>
      <div class="acard-num" style="font-size:14px;color:var(--text-dim)">${p ? Math.round((p.loss || 0) * 100) : 0}<small>% 丢包</small></div>
      <div class="acard-num" style="font-size:14px;color:var(--text-dim)">${p ? fmtMs(p.jitter) : '—'}<small>ms 抖动</small></div>
    </div>
    <div class="spark-wrap"><canvas class="spark" data-spark="${esc(a.guid)}"></canvas></div>
    <div class="acard-meta">
      ${adapterBadges(a)}
      <span class="badge mono">${esc((a.ipv4 && a.ipv4[0] && a.ipv4[0].a) || '—')}</span>
      ${sp ? `<span class="badge ${sp.ok ? 'info' : 'bad'}">${sp.ok ? sp.mbps.toFixed(1) + ' Mbps' : '测速失败'}</span>` : ''}
    </div>
    <div class="acard-actions">
      ${isPref
        ? `<button class="btn sm ok" disabled>${icon('check', 13)} 当前优先</button>`
        : `<button class="btn sm primary" data-pref="${esc(a.guid)}">${icon('zap', 13)} 设为优先</button>`}
      <button class="btn sm" data-speed="${esc(a.guid)}" ${busy ? 'disabled' : ''}>${busy ? '测速中…' : icon('gauge', 13) + ' 测速'}</button>
      <button class="btn sm ${isExcludedA(a) ? 'danger' : 'ghost'}" data-exclude="${esc(a.name)}" title="排除后不参与自动探测与自动切换">${isExcludedA(a) ? '已排除' : '排除'}</button>
      <span class="spacer"></span>
      <span class="muted" style="font-size:11px">${a.metric4 != null ? '跃点 ' + a.metric4 : ''}</span>
    </div>
  </div>`;
}

function procRowCompact(p) {
  return `<div class="proc-row" style="padding:7px 6px">
    <div class="proc-icon">${p.binding ? icon('zap', 14) : icon('globe', 14)}</div>
    <div class="grow" style="min-width:0">
      <div class="proc-name">${esc(p.name)} <span class="proc-sub">PID ${p.pid}</span></div>
      <div class="proc-sub" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${p.remote && p.remote.length ? esc(p.remote.slice(0, 2).join(', ')) : (p.tcpCount + ' 条连接')}</div>
    </div>
    ${p.binding ? `<span class="badge accent">→ ${esc(p.binding.adapterName)}</span>` : `<span class="badge">未绑定</span>`}
  </div>`;
}

/* ---------------------------- Adapters ---------------------------- */
function pageAdapters() {
  const list = S.adapters.slice().sort((a, b) => {
    const ua = a.connected ? 0 : 1, ub = b.connected ? 0 : 1;
    return ua - ub || a.ifIndex - b.ifIndex;
  });
  const cards = list.map((a) => {
    const p = probeOf(a.guid);
    const isPref = S.sw.preferredGuid === a.guid;
    const cand = cands().some((x) => x.guid === a.guid);
    const targets = S.settings.probe.targets || [];
    const perTarget = cand ? targets.filter((t) => t.enabled).map((t) => {
      const ts = p && p.targets && p.targets[t.id];
      return `<span class="badge ${ts && ts.ok ? 'ok' : 'bad'}" title="${esc(t.host)}:${t.port}">${esc(t.name)} ${ts && ts.ok ? fmtMs(ts.ms) + 'ms' : '超时'}</span>`;
    }).join('') : '';
    const sp = S.speed[a.guid];
    const busy = S.speedBusy[a.guid];
    return `<div class="card acard ${isPref ? 'preferred' : ''}" style="gap:10px">
      <div class="acard-top">
        <div class="adapter-avatar sm">${icon(a.virtual ? 'tunnel' : adapterIconName(a), 19)}</div>
        <div class="grow">
          <div class="acard-name">${esc(a.name)} ${isPref ? '<span class="badge accent">优先</span>' : ''} ${isExcludedA(a) ? '<span class="badge warn">已排除</span>' : ''} ${a.connected ? '' : '<span class="badge bad">未连接</span>'}</div>
          <div class="acard-sub">${esc(a.desc || '')}</div>
        </div>
        ${p && cand ? `<div class="acard-num ${rttClass(p)}" style="font-size:22px">${p.rtt != null ? fmtMs(p.rtt) : '—'}<small>ms</small></div>` : ''}
      </div>
      <div class="acard-meta">${adapterBadges(a)}${isVpnA(a) ? '<span class="badge vpn">VPN</span>' : ''}<span class="badge">${a.connected ? '已连接' : '未连接'}</span>${a.speedMbps ? `<span class="badge">${a.speedMbps} Mbps</span>` : ''}<span class="badge mono">ifIndex ${a.ifIndex}</span>${p && cand ? `<span class="badge ${p.domestic && p.domestic.ok ? 'ok' : 'bad'}">国内 ${p.domestic && p.domestic.ok ? fmtMs(p.domestic.rtt) + 'ms' : '不可达'}</span><span class="badge ${p.foreign && p.foreign.ok ? 'ok' : 'bad'}">外网 ${p.foreign && p.foreign.ok ? fmtMs(p.foreign.rtt) + 'ms' : '不可达'}</span>` : ''}</div>
      <div class="kv"><span class="k">IPv4</span><span class="v">${a.ipv4 && a.ipv4.length ? a.ipv4.map((x) => `${x.a}/${x.p}`).join(', ') : '—'}</span></div>
      <div class="kv"><span class="k">网关</span><span class="v">${a.gw4 || a.gw6 || '—'}</span></div>
      <div class="kv"><span class="k">DNS</span><span class="v">${a.dns4 && a.dns4.length ? a.dns4.join(', ') : '—'}</span></div>
      <div class="kv"><span class="k">接口跃点</span><span class="v">IPv4 ${a.auto4 ? '自动' : a.metric4} · IPv6 ${a.auto6 ? '自动' : a.metric6}</span></div>
      <div class="kv"><span class="k">MAC</span><span class="v">${a.mac || '—'}</span></div>
      ${perTarget ? `<div class="chips">${perTarget}</div>` : ''}
      <div class="acard-actions">
        ${a.connected && a.ipv4 && a.ipv4.length
          ? (isPref ? `<button class="btn sm ok" disabled>${icon('check', 13)} 当前优先</button>` : `<button class="btn sm primary" data-pref="${esc(a.guid)}">${icon('zap', 13)} 设为优先</button>`)
          : ''}
        ${a.connected ? `<button class="btn sm" data-speed="${esc(a.guid)}" ${busy ? 'disabled' : ''}>${busy ? '测速中…' : icon('gauge', 13) + ' 测速'}</button>` : ''}
        <button class="btn sm ${isExcludedA(a) ? 'danger' : 'ghost'}" data-exclude="${esc(a.name)}" title="排除后不参与自动探测与自动切换">${isExcludedA(a) ? '已排除自动选择' : '排除自动选择'}</button>
        ${sp ? `<span class="badge ${sp.ok ? 'info' : 'bad'}">${sp.ok ? sp.mbps.toFixed(1) + ' Mbps' : '失败: ' + esc(sp.error || '')}</span>` : ''}
      </div>
    </div>`;
  }).join('') || '<div class="empty">未检测到网络适配器</div>';

  return `${pageHead('网络适配器', '查看所有网络接口的详细信息与各探测目标的延迟', `
      <button class="btn" id="btn-refresh-adapters">${icon('refresh', 15)} 刷新列表</button>
      ${S.sw.preferredGuid ? `<button class="btn ghost" data-restore="1">${icon('power', 15)} 恢复系统默认度量</button>` : ''}
    `)}
    <div class="grid grid-2">${cards}</div>`;
}

/* ---------------------------- Processes ---------------------------- */
function pageProcesses() {
  const opts = [`<option value="auto">自动（最快链路）</option>`]
    .concat(bindTargets().map((a) => `<option value="${esc(a.guid)}">${esc(a.name)}${a.ip ? ' · ' + esc(a.ip) : ''}</option>`)).join('');
  const boundCount = S.procs.filter((p) => p.binding).length;
  return `${pageHead('进程绑定', '把指定程序的全部连接（含子进程）绑定到所选适配器，其余程序互不影响', '')}
    <div class="card" style="margin-bottom:14px;display:flex;align-items:center;gap:14px">
      <div class="switch ${S.settings.bind.autoBindAll ? 'on' : ''}" data-toggle="bind.autoBindAll" title="自动绑定全部进程"></div>
      <div class="grow">
        <div style="font-weight:600">自动绑定全部进程</div>
        <div class="muted" style="font-size:12px">开启后，所有新启动的程序（不含系统进程）都会自动注入并绑定到当前选定的链路；关闭后仅对命中规则或手动绑定的程序生效。</div>
      </div>
      <button class="btn sm primary" id="btn-bind-all-now">${icon('zap', 13)} 立即绑定全部进程</button>
    </div>
    <div class="card" style="margin-bottom:14px">
      <div class="card-title">${icon('play', 14)} 启动程序并绑定</div>
      <div class="row wrap" style="gap:8px">
        <input type="text" id="launch-exe" class="grow" placeholder="程序路径，例如 C:\\Program Files\\...\\app.exe" style="min-width:240px" />
        <button class="btn" id="btn-pick-exe">${icon('folder', 14)} 选择…</button>
        <input type="text" id="launch-args" placeholder="启动参数（可选）" style="width:170px" />
        <select id="launch-adapter" style="max-width:200px">${opts}</select>
        <button class="btn primary" id="btn-launch" ${S.launching ? 'disabled' : ''}>${icon('zap', 14)} ${S.launching ? '启动中…' : '启动并绑定'}</button>
      </div>
      <div class="muted" style="font-size:11.8px;margin-top:9px">注入后该程序及其子进程的新连接都将从所选网络出口发出；无需为每个程序单独配置代理。</div>
    </div>
    <div class="card">
      <div class="row">
        <div class="card-title" style="margin:0">${icon('cpu', 14)} 活跃网络进程 <span class="badge accent">${boundCount} 已绑定</span></div>
        <span class="spacer"></span>
        <input type="text" id="proc-search" placeholder="搜索进程名 / PID" value="${esc(S.procSearch)}" style="width:190px;height:30px" />
        <button class="btn sm" id="btn-apply-rules">${icon('check', 13)} 立即应用规则</button>
      </div>
      <div id="proc-list" style="margin-top:10px"></div>
    </div>`;
}

function renderProcList() {
  const box = $('#proc-list');
  if (!box) return;
  const q = (S.procSearch || '').trim().toLowerCase();
  const list = S.procs.filter((p) => {
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || String(p.pid).includes(q) || (p.path || '').toLowerCase().includes(q);
  });
  if (!list.length) {
    box.innerHTML = `<div class="empty">${q ? '没有匹配的进程' : '暂无活跃的网络进程'}</div>`;
    return;
  }
  const adapterOpts = (sel) => [`<option value="auto">自动（最快）</option>`].concat(bindTargets().map((a) => `<option value="${esc(a.guid)}" ${sel === a.guid ? 'selected' : ''}>${esc(a.name)}</option>`)).join('');
  box.innerHTML = list.slice(0, 120).map((p) => {
    const b = p.binding;
    return `<div class="proc-row" data-pid="${p.pid}">
      <div class="proc-icon"><img data-icon-path="${esc(p.path || '')}" alt="" /></div>
      <div class="grow" style="min-width:0">
        <div class="proc-name">${esc(p.name)} <span class="proc-sub">PID ${p.pid}</span>${b ? `<span class="badge accent" style="margin-left:6px">→ ${esc(b.adapterName)}</span>` : ''}</div>
        <div class="proc-sub" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${p.remote && p.remote.length ? esc(p.remote.slice(0, 3).join('  ')) : '—'} ${p.tcpCount ? ' · TCP ' + p.tcpCount : ''}${p.udpCount ? ' · UDP ' + p.udpCount : ''}</div>
      </div>
      <div class="proc-bind">
        <select data-bind-target style="height:30px;width:150px;font-size:12px">${adapterOpts(b ? b.adapterGuid : 'auto')}</select>
        <button class="btn sm ${b ? 'ok' : 'primary'}" data-bind="${p.pid}" data-name="${esc(p.name)}" data-path="${esc(p.path || '')}">${icon('zap', 12)} ${b ? '重新绑定' : '绑定'}</button>
      </div>
    </div>`;
  }).join('');
  // lazy load icons
  $$('img[data-icon-path]', box).forEach((img) => {
    const p = img.dataset.iconPath;
    if (!p) { img.replaceWith(document.createTextNode('')); return; }
    if (S.procIcons[p]) { img.src = S.procIcons[p]; return; }
    if (S.procIconPending.has(p)) return;
    S.procIconPending.add(p);
    A.procs.icon(p).then((url) => {
      if (url) {
        S.procIcons[p] = url;
        $$(`img[data-icon-path="${CSS.escape(p)}"]`).forEach((im) => { im.src = url; });
      }
    }).catch(() => {});
  });
}

/* ---------------------------- Rules ---------------------------- */
function pageRules() {
  const rules = S.settings.rules || [];
  const opts = (sel) => [`<option value="auto" ${!sel || sel === 'auto' ? 'selected' : ''}>自动（最快链路）</option>`]
    .concat(bindTargets().map((a) => `<option value="${esc(a.guid)}" ${sel === a.guid ? 'selected' : ''}>${esc(a.name)}</option>`)).join('');
  const rows = rules.map((r, idx) => `<div class="rule-row" data-rule-idx="${idx}">
      <input type="text" data-rule="pattern" value="${esc(r.pattern)}" placeholder="如 chrome.exe 或 C:\\Program Files\\App\\*.exe" />
      <select data-rule="adapterGuid">${opts(r.adapterGuid)}</select>
      <label class="row" style="gap:6px;font-size:12px;color:var(--text-dim)"><span class="switch sm ${r.autoBind !== false ? 'on' : ''}" data-rule-toggle="autoBind"></span>自动注入</label>
      <input type="text" data-rule="note" value="${esc(r.note || '')}" placeholder="备注（可选）" />
      <button class="btn icon sm ghost" data-rule-del="${idx}" title="删除规则">${icon('trash', 14)}</button>
    </div>`).join('');

  return `${pageHead('智能规则', '按程序自动选择网络：命中规则的程序启动时会自动注入并绑定到指定链路', `
      <button class="btn primary" id="btn-apply-rules2">${icon('zap', 14)} 立即应用到已运行进程</button>
    `)}
    <div class="card" style="margin-bottom:14px">
      <div class="card-title">${icon('plus', 14)} 新增规则</div>
      <div class="row wrap" id="rule-add-row">
        <input type="text" id="rule-new-pattern" class="grow" placeholder="进程名（如 chrome.exe）或带通配符的完整路径（如 D:\\Games\\*.exe）" style="min-width:260px" />
        <select id="rule-new-adapter" style="max-width:220px">${opts('auto')}</select>
        <button class="btn primary" id="btn-add-rule">${icon('plus', 14)} 添加规则</button>
      </div>
      <div class="muted" style="font-size:11.8px;margin-top:9px">支持通配符 * 和 ?；填写进程名时匹配所有同名进程，填写完整路径时仅匹配该路径。</div>
    </div>
    <div class="card">
      <div class="card-title">${icon('list', 14)} 规则列表 <span class="right">${rules.length} 条 · 修改即时保存</span></div>
      ${rules.length ? rows : '<div class="empty"><div class="big">' + icon('list', 30) + '</div>还没有规则，在上方添加一条，例如把 <b>chrome.exe</b> 绑定到最快链路</div>'}
      ${rules.length ? `<div class="alert info" style="margin-top:12px">${icon('zap', 13)} 「自动注入」开启时，AutoLAN 检测到匹配的进程启动后会自动注入绑定；关闭后仅在您点击“立即应用”或手动绑定时生效。规则只影响此后新建立的连接。</div>` : ''}
    </div>`;
}

/* ---------------------------- Probe / Auto ---------------------------- */
function pageProbe() {
  const s = S.settings;
  const targets = s.probe.targets || [];
  const targetRows = targets.map((t, i) => `<div class="target-row" data-ti="${i}">
      <input type="text" data-target="name" value="${esc(t.name)}" placeholder="名称" />
      <input type="text" data-target="host" value="${esc(t.host)}" placeholder="主机 IP 或域名" />
      <input type="number" data-target="port" value="${t.port}" min="1" max="65535" placeholder="端口" />
      <select data-target="category" title="目标分类"><option value="domestic" ${(t.category || 'domestic') === 'domestic' ? 'selected' : ''}>国内</option><option value="foreign" ${t.category === 'foreign' ? 'selected' : ''}>海外</option></select>
      <span class="switch sm ${t.enabled ? 'on' : ''}" data-target-toggle="enabled" title="启用/禁用"></span>
      <button class="btn icon sm ghost" data-target-del="${i}" title="删除">${icon('trash', 14)}</button>
    </div>`).join('');
  const history = (S.sw.history || []).slice().reverse().slice(0, 12).map((h) => {
    const from = h.from ? (adapterByGuid(h.from) || {}).name || '?' : '自动';
    const to = h.toName || (adapterByGuid(h.to) || {}).name || '?';
    const reason = h.reason === 'auto' ? '<span class="badge accent">自动</span>' : h.reason === 'manual' ? '<span class="badge">手动</span>' : h.reason === 'enforce' ? '<span class="badge warn">重应用</span>' : h.reason === 'tray' ? '<span class="badge">托盘</span>' : `<span class="badge">${esc(h.reason || '')}</span>`;
    return `<div class="kv"><span class="k">${fmtDateTime(h.t)} ${reason}</span><span class="v" style="font-family:var(--font)">${esc(from)} → ${esc(to)}</span></div>`;
  }).join('') || '<div class="empty" style="padding:14px">暂无切换记录</div>';

  return `${pageHead('探测与自动切换', '调整延迟探测方式与自动切换策略，所有修改即时生效并自动保存', `
      <button class="btn" id="btn-probe-now3">${icon('refresh', 15)} 立即探测</button>
    `)}
    <div class="settings-grid">
      <div class="card">
        <div class="card-title">${icon('activity', 14)} 延迟探测</div>
        <div class="form-row"><div class="fl"><span class="ft">启用实时探测</span><span class="fd">通过绑定到各适配器的 TCP 握手测量真实往返延迟</span></div><div class="fr"><span class="switch ${s.probe.enabled ? 'on' : ''}" data-toggle="probe.enabled"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">探测间隔 (ms)</span><span class="fd">越低越灵敏，但会产生更多探测连接</span></div><div class="fr"><input type="number" min="500" step="100" value="${s.probe.intervalMs}" data-set="probe.intervalMs" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">探测超时 (ms)</span><span class="fd">超过该时间视为该目标超时</span></div><div class="fr"><input type="number" min="200" step="100" value="${s.probe.timeoutMs}" data-set="probe.timeoutMs" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">测速地址</span><span class="fd">在适配器卡片点击「测速」时下载该地址约 5 秒</span></div><div class="fr"><input type="text" value="${esc(s.probe.speedTestUrl)}" data-set="probe.speedTestUrl" style="width:240px" /></div></div>
        <div class="hr"></div>
        <div class="card-title" style="margin-bottom:8px">${icon('globe', 14)} 探测目标 <span class="right">TCP 握手 RTT</span></div>
        <div id="targets-box">${targetRows || '<div class="empty">暂无探测目标</div>'}</div>
        <div class="row" style="margin-top:8px"><button class="btn sm" id="btn-add-target">${icon('plus', 13)} 添加目标</button><span class="muted" style="font-size:11.5px">建议至少 2 个不同网络的公共 IP，避免误判</span></div>
      </div>

      <div class="card">
        <div class="card-title">${icon('zap', 14)} 自动切换策略</div>
        <div class="form-row"><div class="fl"><span class="ft">自动切换到最快链路</span><span class="fd">总开关</span></div><div class="fr"><span class="switch ${s.auto.enabled ? 'on' : ''}" data-toggle="auto.enabled"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">全局优先切换</span><span class="fd">调整接口跃点，让系统默认出口走最快的网络</span></div><div class="fr"><span class="switch ${s.auto.global ? 'on' : ''}" data-toggle="auto.global"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">进程自动选最快</span><span class="fd">规则使用“自动”时，按当前最快链路注入</span></div><div class="fr"><span class="switch ${s.auto.perProcess ? 'on' : ''}" data-toggle="auto.perProcess"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">智能路由（VPN 优先外网）</span><span class="fd">VPN 可访问海外目标时自动把 VPN 链路置顶；否则选择国内与海外综合最快的链路</span></div><div class="fr"><span class="switch ${s.auto.smartVpn ? 'on' : ''}" data-toggle="auto.smartVpn"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">最小改善幅度 (ms)</span><span class="fd">新链路至少快这么多才考虑切换</span></div><div class="fr"><input type="number" min="0" step="5" value="${s.auto.improvementMs}" data-set="auto.improvementMs" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">最小改善比例 (%)</span><span class="fd">相对当前延迟的百分比阈值</span></div><div class="fr"><input type="number" min="0" max="90" step="1" value="${s.auto.improvementPct}" data-set="auto.improvementPct" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">稳定次数</span><span class="fd">连续多少次探测胜出才切换，避免抖动</span></div><div class="fr"><input type="number" min="1" max="10" value="${s.auto.stability}" data-set="auto.stability" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">切换冷却 (秒)</span><span class="fd">两次自动切换之间的最短间隔</span></div><div class="fr"><input type="number" min="0" max="600" value="${s.auto.cooldownSec}" data-set="auto.cooldownSec" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">排除的适配器</span><span class="fd">名称包含以下关键字的链路不参与自动选择（不区分大小写，逗号或换行分隔；也可直接在适配器卡片上点“排除”）</span></div></div>
        <textarea rows="2" style="width:100%" data-set="auto.exclude" data-type="list" placeholder="例如：VMware, VirtualBox, Bluetooth">${esc((s.auto.exclude || []).join(', '))}</textarea>
      </div>

      <div class="card">
        <div class="card-title">${icon('sliders', 14)} 全局优先（接口跃点）</div>
        <div class="form-row"><div class="fl"><span class="ft">优先链路跃点值</span><span class="fd">越小优先级越高（默认 1）</span></div><div class="fr"><input type="number" min="1" max="100" value="${s.switcher.preferredMetric}" data-set="switcher.preferredMetric" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">其余链路跃点值</span><span class="fd">被压低的链路使用该值（默认 4000）</span></div><div class="fr"><input type="number" min="2" max="9999" value="${s.switcher.otherMetric}" data-set="switcher.otherMetric" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">同时管理 IPv6 跃点</span><span class="fd">开启后 IPv6 出口也跟随优先链路切换</span></div><div class="fr"><span class="switch ${s.switcher.manageIpv6 ? 'on' : ''}" data-toggle="switcher.manageIpv6"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">退出时恢复系统默认度量</span><span class="fd">关闭 AutoLAN 时自动还原接口跃点</span></div><div class="fr"><span class="switch ${s.general.restoreOnExit ? 'on' : ''}" data-toggle="general.restoreOnExit"></span></div></div>
        ${S.sw.preferredGuid ? `<div style="margin-top:10px"><button class="btn sm" data-restore="1">${icon('power', 13)} 现在恢复系统默认度量</button></div>` : ''}
      </div>

      <div class="card">
        <div class="card-title">${icon('refresh', 14)} 切换记录 <span class="right">最近 12 条</span></div>
        ${history}
      </div>
    </div>`;
}

/* ---------------------------- Infinity ---------------------------- */
function pageInfinity() {
  const inf = S.infinity || {};
  const s = S.settings.infinity;
  if (inf.loggedIn) {
    const nm = inf.displayName || inf.username || 'Infinity';
    const identities = (inf.identities || []).map((i) => `<div class="kv"><span class="k">${esc(i.type)}</span><span class="v">${esc(i.value)} ${i.verified ? '<span class="badge ok">已验证</span>' : ''}${i.primary ? ' <span class="badge accent">主身份</span>' : ''}</span></div>`).join('') || '<div class="muted" style="font-size:12px">暂无身份信息</div>';
    return `${pageHead('Infinity 账户', '使用 Infinity 账号登录，云端同步您的网络规则与设置', '')}
      <div class="grid grid-2">
        <div class="card glow">
          <div class="row" style="gap:16px">
            <div class="avatar" style="width:64px;height:64px;font-size:26px;flex-basis:64px">${esc(nm.slice(0, 1).toUpperCase())}</div>
            <div class="grow">
              <div style="font-size:20px;font-weight:680">${esc(nm)}</div>
              <div class="muted" style="margin-top:2px">@${esc(inf.username || 'infinity')} · <span class="badge ok">${icon('shield', 11)} 已登录</span> ${inf.verified ? '' : '<span class="badge warn">待验证</span>'}</div>
            </div>
          </div>
          <div class="hr"></div>
          <div class="card-title">${icon('user', 14)} 账号身份</div>
          ${identities}
          <div class="hr"></div>
          <div class="row wrap">
            <button class="btn" id="inf-verify">${icon('shield', 14)} 验证会话</button>
            <span class="spacer"></span>
            <button class="btn danger" id="inf-logout">${icon('power', 14)} 退出登录</button>
          </div>
        </div>
        <div class="card">
          <div class="card-title">${icon('globe', 14)} 连接信息</div>
          <div class="kv"><span class="k">服务地址</span><span class="v">${esc(inf.baseUrl || s.baseUrl)}</span></div>
          <div class="kv"><span class="k">命名空间</span><span class="v">infinity</span></div>
          <div class="kv"><span class="k">会话保存</span><span class="v">已使用 Windows DPAPI 加密保存在本机</span></div>
          <div class="kv"><span class="k">自动验证</span><span class="v">${s.autoVerify ? '启动时自动验证会话' : '已关闭'}</span></div>
          <div class="hr"></div>
          <label class="field"><span class="ft" style="font-size:12.5px">服务地址（可修改）</span><input type="text" value="${esc(s.baseUrl)}" data-set="infinity.baseUrl" /></label>
          <label class="row" style="margin-top:12px;gap:8px;font-size:12.5px;color:var(--text-dim)"><span class="switch sm ${s.autoVerify ? 'on' : ''}" data-toggle="infinity.autoVerify"></span>启动时自动验证登录状态</label>
        </div>
      </div>`;
  }

  const busy = inf.busy;
  const err = inf.error;
  const twoFa = S.pending2fa;
  const tab = S.infTab || 'login';
  let formBody;
  if (twoFa) {
    formBody = `<div class="alert info" style="margin-bottom:12px">${icon('lock', 13)} 该账号已开启两步验证，请输入验证器中的 6 位动态码或一次性恢复码（XXXXX-XXXXX）。</div>
      <label class="field" style="margin-bottom:10px"><span>两步验证码</span><input type="text" id="inf-2fa-code" placeholder="6 位数字或恢复码" autocomplete="one-time-code" /></label>
      <div class="row"><button class="btn primary grow" id="inf-2fa-submit" ${busy ? 'disabled' : ''}>${busy ? '验证中…' : '验证并登录'}</button><button class="btn ghost" id="inf-2fa-cancel">返回</button></div>`;
  } else if (tab === 'login') {
    formBody = `<label class="field" style="margin-bottom:10px"><span>用户名</span><input type="text" id="inf-user" placeholder="Infinity 用户名" value="${esc(s.username || '')}" autocomplete="username" /></label>
      <label class="field" style="margin-bottom:12px"><span>密码</span><input type="password" id="inf-pass" placeholder="密码" autocomplete="current-password" /></label>
      <button class="btn primary" id="inf-login" style="width:100%" ${busy ? 'disabled' : ''}>${busy ? '登录中…' : icon('lock', 14) + ' 登录'}</button>
      <div class="muted" style="font-size:11.8px;margin-top:10px;line-height:1.5">登录即表示您使用 Infinity 统一账号系统（Ologin / OAuth）。会话以 HttpOnly Cookie 形式保存在本机并经 DPAPI 加密。</div>`;
  } else {
    formBody = `<div class="grid grid-2" style="gap:10px">
        <label class="field"><span>用户名 *</span><input type="text" id="su-user" placeholder="3-20 位字母数字" autocomplete="username" /></label>
        <label class="field"><span>显示名称</span><input type="text" id="su-display" placeholder="昵称" /></label>
        <label class="field"><span>邮箱 *</span><input type="text" id="su-email" placeholder="you@example.com" /></label>
        <label class="field"><span>生日（可选）</span><input type="text" id="su-birthday" placeholder="YYYY-MM-DD" /></label>
        <label class="field" style="grid-column:span 2"><span>密码 *</span><input type="password" id="su-pass" placeholder="至少 8 位，包含大小写与数字更佳" autocomplete="new-password" /></label>
      </div>
      <button class="btn primary" id="inf-signup" style="width:100%;margin-top:12px" ${busy ? 'disabled' : ''}>${busy ? '注册中…' : icon('user', 14) + ' 注册并登录'}</button>
      <div class="muted" style="font-size:11.8px;margin-top:10px;line-height:1.5">注册成功后将自动登录；密码强度与信息相似度由 Infinity 服务端校验。</div>`;
  }

  return `${pageHead('Infinity 账户', '使用 Infinity 账号登录或注册，会话将安全保存在本机', '')}
    <div class="grid grid-2">
      <div class="card glow">
        ${twoFa ? '' : `<div class="seg" style="margin-bottom:16px"><button class="${tab === 'login' ? 'on' : ''}" data-inftab="login">登录</button><button class="${tab === 'signup' ? 'on' : ''}" data-inftab="signup">注册</button></div>`}
        ${err ? `<div class="alert error" style="margin-bottom:12px">${esc(err)}</div>` : ''}
        ${formBody}
      </div>
      <div class="card">
        <div class="card-title">${icon('shield', 14)} 为什么登录 Infinity？</div>
        <div class="kv"><span class="k">统一账号</span><span class="v" style="font-family:var(--font)">Infinity / Mail / Studio / AI 通用</span></div>
        <div class="kv"><span class="k">安全会话</span><span class="v" style="font-family:var(--font)">HttpOnly Cookie · 7 天有效 · DPAPI 本机加密</span></div>
        <div class="kv"><span class="k">两步验证</span><span class="v" style="font-family:var(--font)">支持 TOTP 与恢复码</span></div>
        <div class="hr"></div>
        <label class="field"><span>Infinity 服务地址</span><input type="text" value="${esc(s.baseUrl)}" data-set="infinity.baseUrl" id="inf-baseurl" /></label>
        <div class="muted" style="font-size:11.8px;margin-top:8px">接口：/api/auth/token · /api/auth/login · /api/auth/login/2fa · /api/auth/signup · /api/auth/signout</div>
      </div>
    </div>`;
}

/* ---------------------------- Settings ---------------------------- */
function pageSettings() {
  const s = S.settings;
  const tun = S.tun || {};
  const inf = S.info || {};
  const upd = S.update;
  const swatches = ['#5b8cff', '#8f6bff', '#2ee6a8', '#ff8f5c', '#ff5f9e', '#33c6ff'];
  const dots = swatches.map((c) => `<span class="color-dot ${s.general.accent === c ? 'sel' : ''}" data-accent="${c}" style="background:${c}"></span>`).join('');
  return `${pageHead('设置', '所有设置均可调整，并会自动保存', '')}
    <div class="settings-grid">
      <div class="card">
        <div class="card-title">${icon('sliders', 14)} 通用</div>
        <div class="form-row"><div class="fl"><span class="ft">外观主题</span><span class="fd">深色 / 浅色 / 跟随系统</span></div><div class="fr"><select data-set="general.theme" data-type="select"><option value="dark" ${s.general.theme === 'dark' ? 'selected' : ''}>深色</option><option value="light" ${s.general.theme === 'light' ? 'selected' : ''}>浅色</option><option value="system" ${s.general.theme === 'system' ? 'selected' : ''}>跟随系统</option></select></div></div>
        <div class="form-row"><div class="fl"><span class="ft">强调色</span><span class="fd">界面的主色调</span></div><div class="fr"><div class="color-dots" id="accent-dots">${dots}</div></div></div>
        <div class="form-row"><div class="fl"><span class="ft">界面动画</span><span class="fd">关闭可减少低配设备的渲染开销</span></div><div class="fr"><span class="switch ${s.general.animations ? 'on' : ''}" data-toggle="general.animations"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">开机自动启动</span><span class="fd">登录 Windows 后自动运行 AutoLAN（安装版）</span></div><div class="fr"><span class="switch ${s.general.startWithWindows ? 'on' : ''}" data-toggle="general.startWithWindows"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">始终以管理员身份运行</span><span class="fd">启动时自动请求 UAC 提权（切换网络优先级、安装驱动都需要）</span></div><div class="fr">${(S.info && S.info.elevated) ? '<span class="badge ok">当前已是管理员</span>' : '<button class="btn sm" id="btn-elevate-now">以管理员身份重启</button>'}<span class="switch ${s.general.alwaysElevated ? 'on' : ''}" data-toggle="general.alwaysElevated"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">启动时最小化到托盘</span><span class="fd">静默启动，不弹出主窗口</span></div><div class="fr"><span class="switch ${s.general.startMinimized ? 'on' : ''}" data-toggle="general.startMinimized"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">关闭窗口时最小化到托盘</span><span class="fd">关闭按钮不退出程序，继续在后台切换网络</span></div><div class="fr"><span class="switch ${s.general.closeToTray ? 'on' : ''}" data-toggle="general.closeToTray"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">退出时恢复系统默认度量</span><span class="fd">避免退出后接口跃点停留在自定义值</span></div><div class="fr"><span class="switch ${s.general.restoreOnExit ? 'on' : ''}" data-toggle="general.restoreOnExit"></span></div></div>
      </div>

      <div class="card">
        <div class="card-title">${icon('terminal', 14)} 日志</div>
        <div class="form-row"><div class="fl"><span class="ft">日志级别</span><span class="fd">低于该级别的日志将被忽略</span></div><div class="fr"><select data-set="log.level" data-type="select"><option value="debug" ${s.log.level === 'debug' ? 'selected' : ''}>DEBUG（最详细）</option><option value="info" ${s.log.level === 'info' ? 'selected' : ''}>INFO（推荐）</option><option value="warn" ${s.log.level === 'warn' ? 'selected' : ''}>WARN</option><option value="error" ${s.log.level === 'error' ? 'selected' : ''}>ERROR</option></select></div></div>
        <div class="form-row"><div class="fl"><span class="ft">写入日志文件</span><span class="fd">按天创建，超过上限自动滚动归档</span></div><div class="fr"><span class="switch ${s.log.file ? 'on' : ''}" data-toggle="log.file"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">单个文件上限 (MB)</span><span class="fd">达到后自动轮转</span></div><div class="fr"><input type="number" min="1" max="200" value="${s.log.maxFileMb}" data-set="log.maxFileMb" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">保留历史份数</span><span class="fd">每个日志文件最多保留的轮转份数</span></div><div class="fr"><input type="number" min="1" max="50" value="${s.log.maxFiles}" data-set="log.maxFiles" data-type="int" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">界面缓存条数</span><span class="fd">日志页最多保留的记录数</span></div><div class="fr"><input type="number" min="500" max="20000" step="500" value="${s.log.uiBuffer}" data-set="log.uiBuffer" data-type="int" /></div></div>
        <div class="row wrap" style="margin-top:10px"><button class="btn sm" id="btn-open-logs">${icon('folder', 13)} 打开日志目录</button><button class="btn sm" id="btn-export-logs">${icon('download', 13)} 导出日志</button></div>
      </div>

      <div class="card">
        <div class="card-title">${icon('tunnel', 14)} Infinity AutoLAN TUN 适配器 <span class="right">${tun.running ? '<span class="badge ok">转发引擎运行中</span>' : '<span class="badge">未启动</span>'}</span></div>
        <div class="form-row"><div class="fl"><span class="ft">启用 TUN 虚拟适配器</span><span class="fd">创建名为 “${esc(s.tun.adapterName)}” 的 Wintun 虚拟网卡并保持在线</span></div><div class="fr"><span class="switch ${s.tun.enabled ? 'on' : ''}" data-toggle="tun.enabled" data-tun-start="1"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">适配器名称</span><span class="fd">显示在 Windows 网络连接中的名称</span></div><div class="fr"><input type="text" value="${esc(s.tun.adapterName)}" data-set="tun.adapterName" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">IPv4 地址 / 前缀</span><span class="fd">TUN 适配器自身的网络地址</span></div><div class="fr"><input type="text" value="${esc(s.tun.ip)}" data-set="tun.ip" style="width:120px" /><input type="number" min="8" max="30" value="${s.tun.prefix}" data-set="tun.prefix" data-type="int" style="width:70px" /></div></div>
        <div class="form-row"><div class="fl"><span class="ft">MTU</span><span class="fd">虚拟适配器最大传输单元</span></div><div class="fr"><input type="number" min="576" max="9000" value="${s.tun.mtu}" data-set="tun.mtu" data-type="int" /></div></div>
        <div class="row wrap" style="margin-top:10px">
          ${tun.running ? `<button class="btn sm danger" id="btn-tun-stop">${icon('power', 13)} 停止 TUN 适配器</button>` : `<button class="btn sm primary" id="btn-tun-start" ${tun.hasWintun ? '' : 'disabled'}>${icon('play', 13)} 启动 TUN 适配器</button>`}
          <button class="btn sm" id="btn-tun-remove">${icon('trash', 13)} 移除适配器</button>
        </div>
        ${tun.running && tun.stats ? `<div class="row wrap" style="gap:6px;margin-top:10px"><span class="badge info">NAT 流量 ${tun.stats.tx} 包</span><span class="badge info">回程 ${tun.stats.rx} 包</span><span class="badge">丢包 ${tun.stats.drop}</span><span class="badge accent">活动流 ${tun.stats.flows}</span>${tun.stats.noegress ? `<span class="badge warn">无出口 ${tun.stats.noegress}</span>` : ''}</div>` : ''}
        ${tun.error ? `<div class="alert error" style="margin-top:10px">${esc(tun.error)}</div>` : ''}
        <div class="alert ${tun.hasWintun && tun.hasWindivert ? 'ok' : 'warn'}" style="margin-top:10px">${tun.hasWintun && tun.hasWindivert ? '适配器与驱动文件就绪。把程序（规则或进程绑定）指向 “' + esc(s.tun.adapterName) + '” 即走 TUN 智能出口：按规则/最快链路自动选择物理网络或 VPN 并做 NAT 转发。' : (!tun.hasWintun ? '未找到 InfinityAutoLANAdapter.dll，请安装“Infinity AutoLAN 网络适配器”组件。' : '未找到 InfinityAutoLANDriver.dll，请安装“Infinity AutoLAN 网络驱动”组件。')}</div>
      </div>

      <div class="card">
        <div class="card-title">${icon('shield', 14)} Infinity AutoLAN 网络驱动 <span class="right">WinDivert</span></div>
        <div class="muted" style="font-size:12.5px;line-height:1.6;margin-bottom:10px">网络驱动用于在 TUN 透明模式下把虚拟网卡的流量按规则转发到不同的物理链路，并获得系统级的数据包统计。安装/卸载需要管理员权限。</div>
        <div class="alert ${tun.hasWindivert ? 'ok' : 'warn'}">${tun.hasWindivert ? 'Infinity AutoLAN 驱动文件就绪（InfinityAutoLANDriver.dll + InfinityNet.sys）。' : '未找到 Infinity AutoLAN 驱动文件，请在安装包中勾选“Infinity AutoLAN 网络驱动”。'}</div>
        <div class="row wrap" style="margin-top:10px">
          <button class="btn sm primary" id="btn-driver-install">${icon('download', 13)} 安装网络驱动</button>
          <button class="btn sm danger" id="btn-driver-uninstall">${icon('trash', 13)} 卸载网络驱动</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title">${icon('download', 14)} 更新</div>
        <div class="form-row"><div class="fl"><span class="ft">启动时检查更新</span><span class="fd">发现新版本时在界面提示</span></div><div class="fr"><span class="switch ${s.update.checkOnStart ? 'on' : ''}" data-toggle="update.checkOnStart"></span></div></div>
        <div class="form-row"><div class="fl"><span class="ft">版本信息</span><span class="fd">当前版本 ${esc(inf.version || '')}</span></div><div class="fr"><button class="btn sm primary" id="btn-check-update">${icon('refresh', 13)} 检查更新</button></div></div>
        ${upd && upd.ok ? (upd.hasUpdate
          ? `<div class="alert ok">发现新版本 <b>${esc(upd.latest)}</b>（当前 ${esc(upd.current)}）${upd.notes ? '<br/>' + esc(upd.notes) : ''} ${upd.url ? `<br/><span class="link" id="btn-download-update" data-url="${esc(upd.url)}">前往下载 →</span>` : ''}</div>`
          : `<div class="alert ok">已是最新版本（${esc(upd.current)}）</div>`)
          : (upd && upd.ok === false ? `<div class="alert warn">检查更新失败：${esc(upd.error || '')}</div>` : '')}
        <div class="muted" style="font-size:11.5px;margin-top:8px">安装包在运行前也会先检查更新，避免安装旧版本。</div>
      </div>

      <div class="card">
        <div class="card-title">${icon('activity', 14)} 关于与运行信息</div>
        <div class="kv"><span class="k">版本</span><span class="v">${esc(inf.version || '')} ${inf.packaged ? '（安装版）' : '（开发模式）'}</span></div>
        <div class="kv"><span class="k">管理员权限</span><span class="v" style="font-family:var(--font)">${inf.elevated ? '<span class="badge ok">已提升</span>' : '<span class="badge warn">未提升（部分功能不可用）</span>'}</span></div>
        <div class="kv"><span class="k">配置目录</span><span class="v">${esc(inf.userData || '')}</span></div>
        <div class="kv"><span class="k">日志目录</span><span class="v">${esc(inf.logs || '')}</span></div>
        <div class="kv"><span class="k">原生组件目录</span><span class="v">${esc(inf.nativeDir || '')}</span></div>
        <div class="row" style="margin-top:12px"><button class="btn sm danger" id="btn-reset-settings">${icon('refresh', 13)} 恢复默认设置</button><span class="spacer"></span><button class="btn sm" id="btn-open-data">${icon('folder', 13)} 打开数据目录</button></div>
      </div>
    </div>`;
}

/* ---------------------------- Logs ---------------------------- */
function logLineHtml(l) {
  const t = fmtTime(l.t);
  return `<div class="log-line" data-lid="${l.id}">
    <span class="log-time">${t}</span>
    <span class="log-lv ${esc(l.lv)}">${lvLabel(l.lv)}</span>
    <span class="log-cat">${esc(l.c)}</span>
    <span class="log-msg">${esc(l.m)}${l.d ? `<span class="log-detail">${esc(l.d)}</span>` : ''}</span>
  </div>`;
}
function lvLabel(lv) { return ({ trace: 'TRACE', debug: 'DEBUG', info: 'INFO', success: 'OK', warn: 'WARN', error: 'ERROR' }[lv]) || lv; }

function pageLogs() {
  const f = S.logFilter;
  const levels = [['all', '全部'], ['info', 'INFO'], ['success', 'OK'], ['warn', 'WARN'], ['error', 'ERROR'], ['debug', 'DEBUG']];
  const cats = Array.from(new Set(S.logs.map((l) => l.c))).sort();
  return `${pageHead('日志', '实时查看运行日志，可筛选、搜索、暂停滚动、导出文件', `
      <button class="btn" id="btn-log-pause">${icon(S.logsPaused ? 'play' : 'x', 14)} ${S.logsPaused ? '继续' : '暂停'}</button>
      <button class="btn" id="btn-log-clear">${icon('trash', 14)} 清空视图</button>
      <button class="btn" id="btn-export-logs">${icon('download', 14)} 导出</button>
      <button class="btn" id="btn-open-logs">${icon('folder', 14)} 日志目录</button>
    `)}
    <div class="card tight" style="margin-bottom:12px">
      <div class="row wrap" style="gap:8px">
        <div class="chips" id="log-level-chips">${levels.map(([v, t]) => `<span class="chip ${f.level === v ? 'on' : ''}" data-log-level="${v}">${t}</span>`).join('')}</div>
        <span class="spacer"></span>
        <select id="log-cat" style="height:30px;font-size:12px"><option value="all">全部分类</option>${cats.map((c) => `<option value="${esc(c)}" ${f.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <div class="row" style="gap:6px;position:relative">
          <input type="text" id="log-search" placeholder="搜索日志…" value="${esc(f.q)}" style="width:190px;height:30px" />
        </div>
      </div>
    </div>
    <div class="log-wrap" id="log-wrap"></div>`;
}

function filteredLogs() {
  const f = S.logFilter;
  const q = (f.q || '').toLowerCase();
  const order = { trace: 0, debug: 1, info: 2, success: 3, warn: 4, error: 5 };
  return S.logs.filter((l) => {
    if (f.level !== 'all') {
      if (f.level === 'info') { if (l.lv !== 'info' && l.lv !== 'success') return false; }
      else if (l.lv !== f.level) return false;
    }
    if (f.cat !== 'all' && l.c !== f.cat) return false;
    if (q && !(l.m || '').toLowerCase().includes(q) && !(l.d || '').toLowerCase().includes(q) && !(l.c || '').toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderLogList() {
  const wrap = $('#log-wrap');
  if (!wrap) return;
  const list = filteredLogs().slice(-1200);
  wrap.innerHTML = list.length ? list.map(logLineHtml).join('') : '<div class="empty">没有符合条件的日志</div>';
  if (S.logAutoScroll) wrap.scrollTop = wrap.scrollHeight;
}
function appendLogBatch(batch) {
  const wrap = $('#log-wrap');
  if (!wrap) return;
  const atBottom = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 60;
  const f = S.logFilter;
  const q = (f.q || '').toLowerCase();
  const matches = batch.filter((l) => {
    if (f.level !== 'all') {
      if (f.level === 'info') { if (l.lv !== 'info' && l.lv !== 'success') return false; }
      else if (l.lv !== f.level) return false;
    }
    if (f.cat !== 'all' && l.c !== f.cat) return false;
    if (q && !(l.m || '').toLowerCase().includes(q) && !(l.d || '').toLowerCase().includes(q)) return false;
    return true;
  });
  if (!matches.length) return;
  wrap.insertAdjacentHTML('beforeend', matches.map(logLineHtml).join(''));
  while (wrap.children.length > 1300) wrap.removeChild(wrap.firstChild);
  if (S.logAutoScroll && atBottom) wrap.scrollTop = wrap.scrollHeight;
}

/* =====================================================================
 *  RENDER PIPELINE
 * ===================================================================== */
function renderPage() {
  const page = $('#page');
  if (!page || !S.settings) return;
  let html = '';
  switch (S.page) {
    case 'dashboard': html = pageDashboard(); break;
    case 'adapters': html = pageAdapters(); break;
    case 'processes': html = pageProcesses(); break;
    case 'rules': html = pageRules(); break;
    case 'probe': html = pageProbe(); break;
    case 'infinity': html = pageInfinity(); break;
    case 'settings': html = pageSettings(); break;
    case 'logs': html = pageLogs(); break;
    default: html = pageDashboard();
  }
  page.innerHTML = html;
  afterRender();
  updateHeader();
}

function scheduleRender() {
  if (S.renderQueued) return;
  S.renderQueued = true;
  requestAnimationFrame(() => {
    S.renderQueued = false;
    if (['dashboard', 'adapters'].includes(S.page) || (S.page === 'probe' && false)) {
      renderPage();
    } else if (S.page === 'processes') {
      renderProcList();
    }
  });
}

function afterRender() {
  if (S.page === 'dashboard') {
    const best = bestAdapter();
    const prefGuid = S.sw.preferredGuid;
    const target = (prefGuid && adapterByGuid(prefGuid)) || best;
    if (target) {
      const p = probeOf(target.guid);
      const cv = $('#hero-spark');
      if (cv) drawSpark(cv, p ? p.hist : [], { lineWidth: 2.2, dot: 3.4, color: p && p.ok ? (p.rtt <= 60 ? '#4ce0b3' : '#ffbf45') : '#ff5f7e' });
    }
    $$('canvas[data-spark]').forEach((cv) => {
      const p = probeOf(cv.dataset.spark);
      drawSpark(cv, p ? p.hist : [], { lineWidth: 1.8, dot: 2.4, color: p && !p.ok ? '#ff5f7e' : undefined });
    });
  }
  if (S.page === 'processes') renderProcList();
  if (S.page === 'logs') renderLogList();
  updateSideChrome();
}

function updateSideChrome() {
  const el = $('#tb-version');
  if (el && S.info) el.textContent = 'v' + (S.info.version || '1.0.0');
}

function applyTheme() {
  if (!S.settings) return;
  const g = S.settings.general;
  let theme = g.theme;
  if (theme === 'system') theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.setProperty('--accent', g.accent || '#5b8cff');
  document.documentElement.style.setProperty('--accent2', g.accent2 || '#8f6bff');
  document.documentElement.setAttribute('data-anim', g.animations ? 'on' : 'off');
}

/* =====================================================================
 *  EVENT HANDLING (delegated)
 * ===================================================================== */
function onPageClick(e) {
  const t = e.target;
  // toast quick nav
  const goto = t.closest('[data-goto]');
  if (goto) { go(goto.dataset.goto); return; }

  // adapter preferred
  const pref = t.closest('[data-pref]');
  if (pref) {
    const guid = pref.dataset.pref;
    A.switcher.preferred(guid).then((r) => {
      if (r && r.ok) toast('success', '已切换优先网络', r.name);
      else if (r && r.error === 'need-admin') toast('error', '需要管理员权限', '请以管理员身份运行 AutoLAN 以修改接口度量');
      else if (r && r.error === 'busy') toast('warn', '正在切换中', '请稍候再试');
    });
    return;
  }

  // speed test
  const sp = t.closest('[data-speed]');
  if (sp) {
    const guid = sp.dataset.speed;
    if (S.speedBusy[guid]) return;
    S.speedBusy[guid] = true;
    renderPage();
    A.probes.speed(guid).then((r) => {
      S.speed[guid] = r;
      delete S.speedBusy[guid];
      renderPage();
    }).catch(() => { delete S.speedBusy[guid]; renderPage(); });
    return;
  }

  // toggle excluded adapter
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
  const rst = t.closest('[data-restore]');
  if (rst) {
    A.switcher.restore().then(() => toast('success', '已恢复系统默认度量', ''));
    return;
  }

  // probe now
  if (t.closest('#btn-probe-now') || t.closest('#btn-probe-now2') || t.closest('#btn-probe-now3')) {
    toast('info', '正在探测各链路延迟…', '');
    A.probes.now().then(() => toast('success', '探测完成', ''));
    return;
  }
  if (t.closest('#btn-open-adapters')) { go('adapters'); return; }
  if (t.closest('#btn-refresh-adapters')) { A.adapters.refresh().then(() => renderPage()); toast('info', '已刷新适配器列表', ''); return; }

  // processes
  const bindBtn = t.closest('[data-bind]');
  if (bindBtn) {
    const row = bindBtn.closest('.proc-row');
    const sel = row ? row.querySelector('select[data-bind-target]') : null;
    const guid = sel ? sel.value : 'auto';
    bindBtn.disabled = true;
    A.procs.bind({ pid: Number(bindBtn.dataset.bind), guid, name: bindBtn.dataset.name, path: bindBtn.dataset.path }).then((r) => {
      if (r && r.ok) toast('success', '绑定成功', `${bindBtn.dataset.name} → ${r.binding.adapterName}`);
      else toast('error', '绑定失败', (r && r.error) || '');
      renderProcList();
    });
    return;
  }
  if (t.closest('#btn-pick-exe')) {
    A.dialog.pickExe().then((p) => { if (p) { const i = $('#launch-exe'); if (i) i.value = p; } });
    return;
  }
  if (t.closest('#btn-launch')) {
    const exe = ($('#launch-exe') || {}).value || '';
    const argsRaw = ($('#launch-args') || {}).value || '';
    const guid = ($('#launch-adapter') || {}).value || 'auto';
    if (!exe.trim()) { toast('warn', '请选择要启动的程序', ''); return; }
    const args = argsRaw.trim() ? argsRaw.match(/"[^"]*"|\S+/g).map((x) => x.replace(/^"|"$/g, '')) : [];
    S.launching = true; renderPage();
    A.procs.launch({ exe: exe.trim(), args, adapterGuid: guid }).then((r) => {
      S.launching = false;
      if (r && r.ok) toast('success', '已启动并绑定', `${exe.split('\\').pop()} → ${r.adapter}`);
      else toast('error', '启动失败', (r && r.error) || '');
      renderPage();
    });
    return;
  }
  if (t.closest('#btn-apply-rules') || t.closest('#btn-apply-rules2') || t.closest('#btn-bind-all-now')) {
    A.rules.applyNow().then((r) => { toast('success', '已开始绑定', `正在处理 ${r.applied || 0} 个进程`); });
    return;
  }
  if (t.closest('#btn-add-rule')) {
    const pat = (($('#rule-new-pattern') || {}).value || '').trim();
    if (!pat) { toast('warn', '请输入进程名或路径', ''); return; }
    const guid = ($('#rule-new-adapter') || {}).value || 'auto';
    const rules = (S.settings.rules || []).slice();
    rules.push({ id: 'r' + Date.now().toString(36), pattern: pat, adapterGuid: guid, autoBind: true, enabled: true, note: '' });
    S.settings.rules = rules;
    A.rules.save(rules).then(() => { renderPage(); renderNav(); toast('success', '规则已添加', pat); });
    return;
  }
  const delRule = t.closest('[data-rule-del]');
  if (delRule) {
    const idx = Number(delRule.dataset.ruleDel);
    const rules = (S.settings.rules || []).slice();
    rules.splice(idx, 1);
    S.settings.rules = rules;
    A.rules.save(rules).then(() => { renderPage(); renderNav(); });
    return;
  }

  // probe targets
  if (t.closest('#btn-add-target')) {
    const targets = (S.settings.probe.targets || []).slice();
    targets.push({ id: 't' + Date.now().toString(36), name: '新目标', host: '1.1.1.1', port: 443, enabled: true });
    setSetting('probe.targets', targets).then(() => renderPage());
    return;
  }
  const delTarget = t.closest('[data-target-del]');
  if (delTarget) {
    const idx = Number(delTarget.dataset.targetDel);
    const targets = (S.settings.probe.targets || []).slice();
    targets.splice(idx, 1);
    setSetting('probe.targets', targets).then(() => renderPage());
    return;
  }
  const tToggle = t.closest('[data-target-toggle]');
  if (tToggle) {
    const row = tToggle.closest('[data-ti]');
    const idx = Number(row.dataset.ti);
    const targets = (S.settings.probe.targets || []).map((x) => ({ ...x }));
    targets[idx].enabled = !targets[idx].enabled;
    tToggle.classList.toggle('on');
    setSetting('probe.targets', targets);
    return;
  }

  // toggles
  const sw = t.closest('[data-toggle]');
  if (sw) {
    const path = sw.dataset.toggle;
    const cur = !!getPath(S.settings, path);
    const next = !cur;
    sw.classList.toggle('on', next);
    const patch = {};
    const setP = (p, v) => { const parts = p.split('.'); let c = patch; for (let i = 0; i < parts.length - 1; i++) { c[parts[i]] = c[parts[i]] || {}; c = c[parts[i]]; } c[parts[parts.length - 1]] = v; };
    setP(path, next);
    if (sw.dataset.toggleAlso) setP(sw.dataset.toggleAlso, next);
    A.settings.set(patch).then((st) => {
      S.settings = st;
      applyTheme();
      if (sw.dataset.tunStart) {
        if (next) A.tun.start().then((r) => { if (!r.ok) toast('error', 'TUN 适配器启动失败', r.error || ''); renderPage(); });
        else A.tun.stop().then(() => renderPage());
      }
      if (path === 'auto.enabled' || path === 'auto.global') { renderNav(); if (S.page === 'dashboard') renderPage(); }
      if (path === 'general.alwaysElevated' && next && S.info && !S.info.elevated) A.app.relaunchElevated();
    });
    return;
  }

  // rule toggles
  const rt = t.closest('[data-rule-toggle]');
  if (rt) {
    const row = rt.closest('[data-rule-idx]');
    const idx = Number(row.dataset.ruleIdx);
    const rules = (S.settings.rules || []).map((x) => ({ ...x }));
    const key = rt.dataset.ruleToggle;
    rules[idx][key] = !(rules[idx][key] !== false);
    rt.classList.toggle('on', rules[idx][key] !== false);
    S.settings.rules = rules;
    A.rules.save(rules);
    return;
  }

  // accent swatches
  const acc = t.closest('[data-accent]');
  if (acc) {
    setSetting('general.accent', acc.dataset.accent).then((st) => { S.settings = st; applyTheme(); renderPage(); });
    return;
  }

  // infinity tabs / actions
  const inftab = t.closest('[data-inftab]');
  if (inftab) { S.infTab = inftab.dataset.inftab; renderPage(); return; }
  if (t.closest('#inf-login')) {
    const u = (($('#inf-user') || {}).value || '').trim();
    const p = ($('#inf-pass') || {}).value || '';
    if (!u || !p) { toast('warn', '请输入用户名和密码', ''); return; }
    A.infinity.login(u, p).then((r) => {
      if (r && r.twoFactor) { S.pending2fa = { ticket: r.ticket, methods: r.methods }; renderPage(); toast('info', '需要两步验证', '请输入动态验证码'); }
      else if (r && r.ok) { toast('success', '登录成功', '欢迎回来！'); }
      else toast('error', '登录失败', (r && r.error) || '');
    });
    return;
  }
  if (t.closest('#inf-2fa-submit')) {
    const code = (($('#inf-2fa-code') || {}).value || '').trim();
    if (!code) { toast('warn', '请输入验证码', ''); return; }
    const ticket = S.pending2fa && S.pending2fa.ticket;
    A.infinity.login2fa(ticket, code).then((r) => {
      if (r && r.ok) { S.pending2fa = null; toast('success', '两步验证通过', '登录成功'); renderPage(); }
      else toast('error', '验证失败', (r && r.error) || '');
    });
    return;
  }
  if (t.closest('#inf-2fa-cancel')) { S.pending2fa = null; renderPage(); return; }
  if (t.closest('#inf-signup')) {
    const body = {
      username: (($('#su-user') || {}).value || '').trim(),
      password: ($('#su-pass') || {}).value || '',
      email: (($('#su-email') || {}).value || '').trim(),
      displayName: (($('#su-display') || {}).value || '').trim(),
      birthday: (($('#su-birthday') || {}).value || '').trim(),
    };
    if (!body.username || !body.password || !body.email) { toast('warn', '请填写用户名、密码和邮箱', ''); return; }
    A.infinity.signup(body).then((r) => {
      if (r && r.ok) { toast('success', '注册成功', '已自动登录'); renderPage(); }
      else if (r && r.twoFactor) { S.pending2fa = { ticket: r.ticket }; renderPage(); }
      else toast('error', '注册失败', (r && r.error) || '');
    });
    return;
  }
  if (t.closest('#inf-logout')) { A.infinity.logout().then(() => { toast('info', '已退出登录', ''); renderPage(); }); return; }
  if (t.closest('#inf-verify')) { A.infinity.verify().then((r) => toast(r && r.ok ? 'success' : 'warn', r && r.ok ? '会话有效' : '会话已失效', '')); return; }

  // TUN / driver buttons
  if (t.closest('#btn-tun-start')) { A.tun.start().then((r) => { if (!r.ok) toast('error', 'TUN 启动失败', r.error || ''); renderPage(); }); return; }
  if (t.closest('#btn-tun-stop')) { A.tun.stop().then(() => { toast('info', 'TUN 适配器已停止', ''); renderPage(); }); return; }
  if (t.closest('#btn-tun-remove')) { A.tun.stop().then(() => toast('info', '已请求移除 TUN 适配器', '若仍存在，可重启后在网络连接中删除')); return; }
  if (t.closest('#btn-driver-install')) { toast('info', '正在安装网络驱动…', ''); A.driver.install().then((r) => { toast(r && r.ok ? 'success' : 'error', r && r.ok ? '网络驱动安装成功' : '网络驱动安装失败', r && !r.ok ? (r.error || '') : ''); }); return; }
  if (t.closest('#btn-driver-uninstall')) { A.driver.uninstall().then(() => toast('info', '已卸载网络驱动', '')); return; }

  // update
  if (t.closest('#btn-check-update')) { toast('info', '正在检查更新…', ''); A.update.check().then((r) => { S.update = r; renderPage(); }); return; }
  const dl = t.closest('#btn-download-update');
  if (dl) { A.app.openExternal(dl.dataset.url); return; }

  // logs
  const lvl = t.closest('[data-log-level]');
  if (lvl) { S.logFilter.level = lvl.dataset.logLevel; renderPage(); return; }
  if (t.closest('#btn-log-pause')) { S.logsPaused = !S.logsPaused; A.logs.pause(S.logsPaused); renderPage(); return; }
  if (t.closest('#btn-log-clear')) { S.logs = []; A.logs.clear(); renderLogList(); return; }
  if (t.closest('#btn-export-logs')) { A.dialog.saveLogs().then((r) => { if (r && r.ok) toast('success', '日志已导出', r.path); }); return; }
  if (t.closest('#btn-open-logs')) { A.logs.openDir(); return; }
  if (t.closest('#btn-open-data')) { A.app.openPath((S.info && S.info.userData) || ''); return; }
  if (t.closest('#btn-elevate-now')) { A.app.relaunchElevated(); return; }
  if (t.closest('#btn-reset-settings')) {
    if (confirm('确定要恢复所有默认设置吗？规则与账号登录状态也会被清空（不会删除日志文件）。')) {
      A.settings.reset().then((st) => { S.settings = st; applyTheme(); renderNav(); renderPage(); toast('success', '已恢复默认设置', ''); });
    }
    return;
  }
}

function onPageChange(e) {
  const t = e.target;
  if (t.matches('select[data-set]')) {
    const path = t.dataset.set;
    const val = t.value;
    setSetting(path, val).then((st) => { S.settings = st; applyTheme(); });
    return;
  }
  if (t.matches('input[data-set]')) {
    const path = t.dataset.set;
    const type = t.dataset.type || 'text';
    let val = t.value;
    if (type === 'int' || type === 'number') {
      val = Number(t.value);
      if (!Number.isFinite(val)) return;
      if (path === 'auto.improvementPct') val = Math.max(0, Math.min(90, Math.round(val)));
      if (path === 'probe.timeoutMs') val = Math.max(200, Math.round(val));
      if (path === 'probe.intervalMs') val = Math.max(500, Math.round(val));
      if (path === 'switcher.preferredMetric') val = Math.max(1, Math.round(val));
      if (path === 'switcher.otherMetric') val = Math.max(2, Math.round(val));
      t.value = val;
    } else if (type === 'list') {
      val = String(t.value).split(/[,\n;，]/).map((x) => x.trim()).filter(Boolean);
    }
    setSetting(path, val).then((st) => { S.settings = st; });
    return;
  }
  if (t.matches('input[data-rule]') || t.matches('select[data-rule]')) {
    const row = t.closest('[data-rule-idx]');
    if (!row) return;
    const idx = Number(row.dataset.ruleIdx);
    const rules = (S.settings.rules || []).map((x) => ({ ...x }));
    rules[idx][t.dataset.rule] = t.value;
    S.settings.rules = rules;
    A.rules.save(rules);
    return;
  }
  if (t.matches('input[data-target]') || t.matches('select[data-target]')) {
    const row = t.closest('[data-ti]');
    if (!row) return;
    const idx = Number(row.dataset.ti);
    const targets = (S.settings.probe.targets || []).map((x) => ({ ...x }));
    const key = t.dataset.target;
    targets[idx][key] = key === 'port' ? Number(t.value) || 443 : t.value;
    setSetting('probe.targets', targets);
    return;
  }
  if (t.id === 'log-cat') {
    S.logFilter.cat = t.value;
    renderLogList();
    return;
  }
  if (t.id === 'log-search') {
    // handled on input
  }
}

function onPageInput(e) {
  const t = e.target;
  if (t.id === 'log-search') {
    S.logFilter.q = t.value;
    if (S._logSearchTimer) clearTimeout(S._logSearchTimer);
    S._logSearchTimer = setTimeout(() => renderLogList(), 120);
    return;
  }
  if (t.id === 'proc-search') {
    S.procSearch = t.value;
    renderProcList();
    return;
  }
}

let dragGuid = null;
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
  content.addEventListener('click', onPageClick);
  content.addEventListener('change', onPageChange);
  content.addEventListener('input', onPageInput);
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-page]');
    if (el) go(el.dataset.page || el.getAttribute('data-page'));
  });
  $('#btn-min').onclick = () => A.win.minimize();
  $('#btn-max').onclick = () => A.win.maximize();
  $('#btn-close').onclick = () => A.win.close();
  // titlebar dblclick maximize
  $('.titlebar').addEventListener('dblclick', (e) => { if (e.target.closest('.drag') && !e.target.closest('.egress-pill')) A.win.maximize(); });
  // log scroll tracking
  const contentEl = $('#content');
  contentEl.addEventListener('scroll', () => {
    const wrap = $('#log-wrap');
    if (wrap && S.page === 'logs') {
      S.logAutoScroll = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 60;
    }
  }, true);
  // infinity enter key
  content.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target.id === 'inf-pass' || e.target.id === 'inf-user')) { const b = $('#inf-login'); if (b) b.click(); }
    if (e.key === 'Enter' && e.target.id === 'inf-2fa-code') { const b = $('#inf-2fa-submit'); if (b) b.click(); }
    if (e.key === 'Enter' && e.target.id === 'rule-new-pattern') { const b = $('#btn-add-rule'); if (b) b.click(); }
    if (e.key === 'Enter' && e.target.id === 'launch-exe') { const b = $('#btn-launch'); if (b) b.click(); }
  });
  // light/dark system changes
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme());
  }
}

/* =====================================================================
 *  MAIN-PROCESS EVENTS
 * ===================================================================== */
function handleSettingsEvent(st) {
  const prev = S.settings || {};
  S.settings = st;
  applyTheme();
  renderNav();
  if (['dashboard', 'adapters'].includes(S.page)) {
    scheduleRender();
  } else if (S.page === 'probe' || S.page === 'settings' || S.page === 'rules') {
    // avoid clobbering focused inputs; only re-render when the change came from outside
  }
  updateHeader();
}

function wireMainEvents() {
  A.on('adapters', (list) => { S.adapters = list; refreshAdaptersDerived(); });
  A.on('probes', (summary) => {
    S.probes = summary || {};
    if (S.page === 'dashboard' || S.page === 'adapters') scheduleRender();
    updateHeader();
    if (S.page === 'dashboard') updateHeroNumbers();
  });
  A.on('state', (st) => {
    S.sw = st || {};
    updateHeader();
    if (S.page === 'dashboard' || S.page === 'adapters') scheduleRender();
    if (S.page === 'probe' && st && st.lastSwitchAt && document.activeElement === document.body) {
      // no-op: avoid re-render while editing
    }
  });
  A.on('settings', (st) => handleSettingsEvent(st));
  A.on('settings:replaced', (st) => { S.settings = st; applyTheme(); renderNav(); renderPage(); });
  A.on('processes', (list) => {
    S.procs = list || [];
    if (S.page === 'processes') renderProcList();
    if (S.page === 'dashboard') scheduleRender();
  });
  A.on('logs', (batch) => {
    if (!Array.isArray(batch)) return;
    S.logs.push(...batch);
    const cap = Math.max(1000, Number((S.settings && S.settings.log.uiBuffer) || 4000));
    if (S.logs.length > cap) S.logs.splice(0, S.logs.length - cap);
    if (S.page === 'logs' && !S.logsPaused) appendLogBatch(batch);
    if (S.page === 'dashboard') scheduleRender();
  });
  A.on('logs:clear', () => { S.logs = []; if (S.page === 'logs') renderLogList(); });
  A.on('toast', (t) => toast(t.type || 'info', t.title || '', t.text || ''));
  A.on('infinity', (st) => {
    S.infinity = st || {};
    renderAcctMini();
    if (S.page === 'infinity') {
      if (!st.busy) { if (S.pending2fa && st.loggedIn) S.pending2fa = null; }
      renderPage();
    }
  });
  A.on('tun', (st) => {
    S.tun = st || {};
    if (S.page === 'settings') renderPage();
  });
  A.on('info', (i) => { S.info = { ...(S.info || {}), ...(i || {}) }; updateSideChrome(); if (S.page === 'settings') renderPage(); });
  A.on('update', (u) => { S.update = u; if (S.page === 'settings') renderPage(); });
  A.on('navigate', (p) => go(p));
  A.on('win:state', (st) => {
    const b = $('#btn-max');
    if (b) b.title = st && st.maximized ? '还原' : '最大化';
  });
}

function refreshAdaptersDerived() {
  // prune probe stats of adapters that disappeared
  updateHeader();
  if (['dashboard', 'adapters', 'processes'].includes(S.page)) scheduleRender();
}

function updateHeroNumbers() {
  const prefGuid = S.sw.preferredGuid;
  const target = (prefGuid && adapterByGuid(prefGuid)) || bestAdapter();
  if (!target) return;
  const p = probeOf(target.guid);
  const el = $('#hero-rtt');
  if (el && p) {
    const txt = p.rtt != null ? fmtMs(p.rtt) : '—';
    if (el.textContent !== txt) {
      el.textContent = txt;
      el.classList.remove('fade-num');
      el.animate([{ transform: 'scale(1.06)', opacity: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, easing: 'ease-out' });
    }
    const j = $('#hero-jitter');
    if (j) j.textContent = fmtMs(p.jitter) + ' ms';
    const wrap = el.closest('.metric-big');
    if (wrap) wrap.className = 'metric-big ' + (p.ok ? (p.rtt <= 60 ? 'ok' : 'bad') : 'bad');
  }
  // charts redrawn on render schedule (every ~probe)
  scheduleRender();
}

/* =====================================================================
 *  BOOT
 * ===================================================================== */
async function boot() {
  try {
    const data = await A.init();
    S.settings = data.settings;
    S.sw = data.state || {};
    S.info = data.info || {};
    S.infinity = data.infinity || {};
    S.tun = data.tun || {};
    S.logs = data.logs || [];
    S.procs = data.procs || [];
    S.adapters = [];
    wireRenderer();
    wireMainEvents();
    applyTheme();
    renderNav();
    updateSideChrome();
    const savedPage = (data.settings.ui && data.settings.ui.page) || 'dashboard';
    S.page = savedPage;
    renderNav();
    if (S.info && S.info.elevated === false && !S.info.skipElevationPrompt) setTimeout(showElevationModal, 500);
    const list = await A.adapters.refresh();
    S.adapters = list || [];
    renderPage();
    // update process list soon
    setTimeout(async () => { try { S.procs = await A.procs.list(); if (S.page === 'processes') renderProcList(); if (S.page === 'dashboard') renderPage(); } catch (_) { /* ignore */ } }, 900);
    // periodic relative time refresh for headers
    S.tickTimer = setInterval(() => { if (S.page === 'dashboard') updateHeroNumbers(); }, 3000);
  } catch (e) {
    const page = $('#page');
    if (page) page.innerHTML = `<div class="card"><h1>启动失败</h1><p class="muted">${esc(e && e.message ? e.message : String(e))}</p></div>`;
    console.error(e);
  }
}

document.addEventListener('DOMContentLoaded', boot);
