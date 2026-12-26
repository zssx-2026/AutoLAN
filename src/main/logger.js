'use strict';
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const paths = require('./paths');

const LEVELS = { trace: 5, debug: 10, info: 20, success: 25, warn: 30, error: 40 };
const LEVEL_LABEL = { trace: 'TRACE', debug: 'DEBUG', info: 'INFO', success: 'OK', warn: 'WARN', error: 'ERROR' };

function pad(n, w = 2) { return String(n).padStart(w, '0'); }

function stamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function dayKey(d) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

class Logger extends EventEmitter {
  constructor() {
    super();
    this.level = LEVELS.info;
    this.cfg = { file: true, maxFileMb: 8, maxFiles: 6, uiBuffer: 4000 };
    this.buffer = [];
    this.seq = 1;
    this.stream = null;
    this.streamDay = '';
    this.streamBytes = 0;
    this.pending = [];
    this.flushTimer = null;
    this.paused = false;
    this.dir = paths.logDir();
  }

  configure(cfg) {
    if (!cfg) return;
    this.cfg = { ...this.cfg, ...cfg };
    const lv = typeof cfg.level === 'string' ? LEVELS[cfg.level] : cfg.level;
    if (typeof lv === 'number') this.level = lv;
    if (this.cfg.file) this._openStream();
    this.trimBuffer();
    this.emit('clear', {});
  }

  trimBuffer() {
    const cap = Math.max(500, Number(this.cfg.uiBuffer) || 4000);
    if (this.buffer.length > cap) this.buffer.splice(0, this.buffer.length - cap);
  }

  _openStream() {
    const now = new Date();
    const day = dayKey(now);
    if (this.stream && this.streamDay === day) return;
    if (this.stream) { try { this.stream.end(); } catch (_) { /* ignore */ } this.stream = null; }
    try {
      const file = path.join(this.dir, `autolan-${day}.log`);
      this._rotateIfNeeded(file);
      this.streamBytes = 0;
      try { this.streamBytes = fs.statSync(file).size; } catch (_) { /* ignore */ }
      this.stream = fs.createWriteStream(file, { flags: 'a', encoding: 'utf8' });
      this.stream.on('error', () => { this.stream = null; });
      this.streamDay = day;
    } catch (_) {
      this.stream = null;
    }
  }

  _rotateIfNeeded(file) {
    try {
      const maxBytes = (Number(this.cfg.maxFileMb) || 8) * 1024 * 1024;
      if (!fs.existsSync(file)) return;
      if (fs.statSync(file).size < maxBytes) return;
      const maxFiles = Math.max(1, Number(this.cfg.maxFiles) || 6);
      for (let i = maxFiles - 1; i >= 1; i--) {
        const from = i === 1 ? file : `${file}.${i - 1}`;
        const to = `${file}.${i}`;
        if (fs.existsSync(from)) {
          if (fs.existsSync(to)) fs.unlinkSync(to);
          fs.renameSync(from, to);
        }
      }
    } catch (_) { /* ignore */ }
  }

  log(level, category, message, detail) {
    const lv = LEVELS[level] ?? LEVELS.info;
    if (lv < this.level) return;
    this._openStream();
    const now = new Date();
    const entry = {
      id: this.seq++,
      t: now.getTime(),
      lv: level,
      c: category || 'app',
      m: typeof message === 'string' ? message : JSON.stringify(message),
    };
    if (detail !== undefined) {
      try { entry.d = typeof detail === 'string' ? detail : JSON.stringify(detail); } catch (_) { entry.d = String(detail); }
    }
    this.buffer.push(entry);
    this.trimBuffer();
    if (this.stream) {
      if (this.streamDay !== dayKey(now)) {
        this._openStream();
      }
      const line = `[${stamp(now)}] [${LEVEL_LABEL[level] || level}] [${entry.c}] ${entry.m}${entry.d ? ' | ' + entry.d : ''}\n`;
      try {
        this.stream.write(line);
        this.streamBytes += Buffer.byteLength(line);
        const maxBytes = (Number(this.cfg.maxFileMb) || 8) * 1024 * 1024;
        if (this.streamBytes >= maxBytes) {
          const day = this.streamDay;
          try { this.stream.end(); } catch (_) { /* ignore */ }
          this.stream = null;
          this._rotateIfNeeded(path.join(this.dir, `autolan-${day}.log`));
          this._openStream();
        }
      } catch (_) { /* ignore */ }
    }
    if (!this.paused) {
      this.pending.push(entry);
      if (!this.flushTimer) {
        this.flushTimer = setTimeout(() => {
          this.flushTimer = null;
          if (!this.pending.length) return;
          const batch = this.pending.splice(0, this.pending.length);
          this.emit('logs', batch);
        }, 100);
      }
    }
  }

  trace(c, m, d) { this.log('trace', c, m, d); }
  debug(c, m, d) { this.log('debug', c, m, d); }
  info(c, m, d) { this.log('info', c, m, d); }
  success(c, m, d) { this.log('success', c, m, d); }
  warn(c, m, d) { this.log('warn', c, m, d); }
  error(c, m, d) { this.log('error', c, m, d); }

  history() { return this.buffer.slice(-1500); }

  clearView() {
    this.buffer = [];
    this.emit('clear', {});
  }

  setPaused(v) { this.paused = !!v; if (!v) { const tail = this.buffer.slice(-200); this.emit('logs', tail); } }

  exportTo(dest) {
    try {
      const lines = this.buffer.map((e) => `[${stamp(new Date(e.t))}] [${LEVEL_LABEL[e.lv] || e.lv}] [${e.c}] ${e.m}${e.d ? ' | ' + e.d : ''}`);
      fs.writeFileSync(dest, lines.join('\n') + '\n', 'utf8');
      return true;
    } catch (_) { return false; }
  }
}

module.exports = { Logger, LEVELS };
