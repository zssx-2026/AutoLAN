'use strict';
const { EventEmitter } = require('events');
const helper = require('./helper');

class InfinityClient extends EventEmitter {
  constructor(store, logger) {
    super();
    this.store = store;
    this.logger = logger;
    this.cookies = {};
    this.state = { loggedIn: false, username: '', displayName: '', verified: false, identities: [], busy: false, error: '', loading: false };
    this._sessionLoaded = false;
  }

  baseUrl() {
    return String(this.store.get().infinity.baseUrl || '').replace(/\/+$/, '');
  }

  emitState(patch = {}) {
    this.state = { ...this.state, ...patch };
    this.emit('state', this.snapshot());
  }

  snapshot() {
    return {
      ...this.state,
      baseUrl: this.baseUrl(),
      username: this.state.username || this.store.get().infinity.username || '',
      displayName: this.state.displayName || this.store.get().infinity.displayName || '',
      sessionStored: !!this.store.get().infinity.session,
    };
  }

  cookieHeader() {
    return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  }

  collectCookies(res) {
    let list = [];
    if (typeof res.headers.getSetCookie === 'function') list = res.headers.getSetCookie();
    else if (res.headers.get('set-cookie')) list = [res.headers.get('set-cookie')];
    for (const sc of list) {
      const first = String(sc).split(';')[0];
      const idx = first.indexOf('=');
      if (idx > 0) {
        const name = first.slice(0, idx).trim();
        const val = first.slice(idx + 1).trim();
        this.cookies[name] = val;
      }
    }
  }

  async request(method, path, body, opts = {}) {
    const url = this.baseUrl() + path;
    const headers = { 'Accept': 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';
    const cookie = opts.noCookie ? '' : this.cookieHeader();
    if (cookie) headers['Cookie'] = cookie;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs || 12000);
    try {
      const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: controller.signal });
      const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      if (!opts.noCookie) this.collectCookies(res);
      let json = null;
      const text = await res.text();
      try { json = text ? JSON.parse(text) : null; } catch (_) { json = { raw: text }; }
      return { status: res.status, json, setCookies, ok: res.ok };
    } catch (e) {
      return { status: 0, json: null, error: e.name === 'AbortError' ? '请求超时' : e.message };
    } finally {
      clearTimeout(timer);
    }
  }

  async getToken(kind) {
    const r = await this.request('POST', '/api/auth/token', { kind, product: 'infinity' }, { noCookie: true });
    if (!r.json || !r.json.ok || !r.json.token) return { ok: false, error: (r.json && r.json.message) || r.error || `申请令牌失败 (${r.status})` };
    return { ok: true, token: r.json.token, ttl: r.json.ttl };
  }

  async persistSession(username, displayName) {
    const raw = JSON.stringify(this.cookies);
    let enc = '';
    try { enc = await helper.dpapiProtect(raw); } catch (_) { enc = ''; }
    if (!enc) enc = 'plain:' + Buffer.from(raw, 'utf8').toString('base64');
    const patch = { infinity: { username: username || this.state.username, displayName: displayName || this.state.displayName || username, session: enc } };
    this.store.set(patch);
  }

  async restoreSession() {
    if (this._sessionLoaded) return;
    this._sessionLoaded = true;
    const s = this.store.get();
    const stored = s.infinity.session;
    if (!stored) return;
    try {
      let raw = '';
      if (stored.startsWith('plain:')) raw = Buffer.from(stored.slice(6), 'base64').toString('utf8');
      else raw = await helper.dpapiUnprotect(stored);
      if (raw) {
        this.cookies = JSON.parse(raw) || {};
        this.state.username = s.infinity.username || '';
        this.state.displayName = s.infinity.displayName || '';
        this.emitState({});
        if (s.infinity.autoVerify) this.verify().catch(() => {});
      }
    } catch (_) { /* ignore */ }
  }

  async finishLogin(username, user, res) {
    const display = (user && (user.display_name || user.name || user.username)) || username;
    this.state.username = username;
    this.state.displayName = display;
    await this.persistSession(username, display);
    this.emitState({ loggedIn: true, verified: true, error: '', busy: false });
    this.logger.success('infinity', `已登录 Infinity：${display} (@${username})`);
    return { ok: true, user: user || null };
  }

  async login(username, password) {
    this.emitState({ busy: true, error: '' });
    try {
      const tok = await this.getToken('login');
      if (!tok.ok) { this.emitState({ busy: false, error: tok.error }); return { ok: false, error: tok.error }; }
      const r = await this.request('POST', '/api/auth/login', { token: tok.token, username, password, product: 'infinity' });
      const j = r.json || {};
      if (j.two_factor_required) {
        this.emitState({ busy: false, error: '' });
        this.logger.info('infinity', `账号 ${username} 需要两步验证`);
        return { ok: false, twoFactor: true, ticket: j.ticket, methods: j.methods || ['totp', 'recovery'] };
      }
      if (!j.ok || !j.authenticated) {
        const msg = j.message || (r.status === 513 ? '用户名或密码不正确' : (r.error || `登录失败 (${r.status})`));
        this.emitState({ busy: false, error: msg });
        this.logger.warn('infinity', `登录失败: ${msg}`);
        return { ok: false, error: msg, code: j.error_code };
      }
      const res = await this.finishLogin(username, j.user, r);
      return res;
    } catch (e) {
      this.emitState({ busy: false, error: e.message });
      return { ok: false, error: e.message };
    }
  }

  async login2fa(ticket, code) {
    this.emitState({ busy: true, error: '' });
    try {
      const r = await this.request('POST', '/api/auth/login/2fa', { ticket, code });
      const j = r.json || {};
      if (!j.ok) {
        const msg = j.message || r.error || `两步验证失败 (${r.status})`;
        this.emitState({ busy: false, error: msg });
        return { ok: false, error: msg };
      }
      const username = j.user && (j.user.username || j.user.name) || this.state.username || this.store.get().infinity.username || '';
      return await this.finishLogin(username, j.user, r);
    } catch (e) {
      this.emitState({ busy: false, error: e.message });
      return { ok: false, error: e.message };
    }
  }

  async signup({ username, password, email, displayName, birthday }) {
    this.emitState({ busy: true, error: '' });
    try {
      const tok = await this.getToken('signup');
      if (!tok.ok) { this.emitState({ busy: false, error: tok.error }); return { ok: false, error: tok.error }; }
      const body = { token: tok.token, username, password, email, display_name: displayName || username, product: 'infinity' };
      if (birthday) body.birthday = birthday;
      const r = await this.request('POST', '/api/auth/signup', body);
      const j = r.json || {};
      if (!j.ok) {
        const msg = j.message || r.error || `注册失败 (${r.status})`;
        this.emitState({ busy: false, error: msg });
        this.logger.warn('infinity', `注册失败: ${msg}`);
        return { ok: false, error: msg, code: j.error_code };
      }
      this.logger.success('infinity', `注册成功: ${username}`);
      const hasSession = Object.keys(this.cookies).some((k) => k.startsWith('infinity_session'));
      if (hasSession) return await this.finishLogin(username, j.user, r);
      // auto login after signup
      const loginRes = await this.login(username, password);
      return loginRes;
    } catch (e) {
      this.emitState({ busy: false, error: e.message });
      return { ok: false, error: e.message };
    }
  }

  async verify() {
    if (!Object.keys(this.cookies).length) return { ok: false };
    const r = await this.request('GET', '/api/account/identities?product=infinity');
    if (r.status === 200 && r.json && r.json.ok) {
      const identities = r.json.identities || [];
      const pw = identities.find((i) => i.type === 'password');
      const username = (pw && pw.value) || this.state.username || this.store.get().infinity.username || '';
      const displayName = this.store.get().infinity.displayName || username;
      this.emitState({ loggedIn: true, verified: true, username, displayName, identities });
      this.logger.debug('infinity', `会话有效：${username} (${identities.length} 个身份)`);
      return { ok: true, username, identities };
    }
    this.logger.warn('infinity', `会话验证失败 (${r.status})`);
    this.emitState({ loggedIn: false, verified: false, identities: [] });
    return { ok: false };
  }

  async logout() {
    try { await this.request('POST', '/api/auth/signout', { product: 'infinity' }); } catch (_) { /* ignore */ }
    this.cookies = {};
    this.store.set({ infinity: { session: '', displayName: '' } });
    this.emitState({ loggedIn: false, verified: false, identities: [], error: '', displayName: '' });
    this.logger.info('infinity', '已退出 Infinity 账号');
    return { ok: true };
  }
}

module.exports = { InfinityClient };
