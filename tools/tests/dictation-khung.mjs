/** Khung chung cho test giao diện chép chính tả: nạp trang trong vm, đồng hồ giả, gắn trang với ctx giả. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/first-session.js', 'js/domain/dictation-engine.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js',
];
export const text = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function fakeClock(start) {
  let now = start, seq = 0;
  const jobs = new Map();
  return {
    setTimeout: (fn, ms = 0) => { seq += 1; jobs.set(seq, { at: now + ms, fn }); return seq; },
    clearTimeout: (id) => { jobs.delete(id); },
    now: () => now,
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...jobs].filter(([, j]) => j.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
        if (!next) break;
        jobs.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].fn();
      }
      now = end;
    },
  };
}

/** Phần tử giả vừa đủ cho trình phát và trang. */
export function fakeEl(tag = 'div', extra = {}) {
  const on = {}, attrs = {}, cls = new Set();
  return {
    tagName: tag.toUpperCase(), attrs, on, children: [], style: {}, dataset: {}, paused: true, currentTime: 0, isConnected: true,
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: (c, v) => (v ? cls.add(c) : cls.delete(c)) },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: (k) => attrs[k] ?? null, removeAttribute(k) { delete attrs[k]; }, toggleAttribute() {},
    addEventListener(e, fn) { (on[e] = on[e] || []).push(fn); }, removeEventListener() {},
    emit(e) { for (const fn of on[e] || []) fn({ type: e, target: this }); },
    appendChild(x) { this.children.push(x); x.parentNode = this; return x; }, append() {}, remove() {}, load() {}, pause() { this.paused = true; }, async play() { this.paused = false; },
    querySelector: () => null, querySelectorAll: () => [], focus() {}, select() {}, closest: () => null, contains: () => false, ...extra,
  };
}

export function loadPage({ protocol = 'file:', storage = new Map(), realStore = false, clock = false, globals = {} } = {}) {
  const clk = clock ? fakeClock(Date.parse('2027-01-02T08:00:00Z')) : null;
  const keys = new Set();
  const doc = {
    hidden: false, body: fakeEl('body'), documentElement: fakeEl('html'), activeElement: null, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
    createElement: (t) => fakeEl(t),
    addEventListener(e, fn) { if (e === 'keydown') keys.add(fn); }, removeEventListener(e, fn) { keys.delete(fn); },
    key(k, more = {}) { for (const fn of [...keys]) fn({ key: k, ...more, preventDefault() {}, stopPropagation() {}, target: doc.body }); },
  };
  const window = { addEventListener() {}, TA_CONTENT: null };
  const RealDate = Date;
  const FakeDate = clk ? class extends RealDate { constructor(...a) { super(...(a.length ? a : [clk.now()])); } static now() { return clk.now(); } } : Date;
  const ctx = vm.createContext({
    window, document: doc, console, Intl, Date: FakeDate, Math, JSON, URL, URLSearchParams, setTimeout: clk ? clk.setTimeout : setTimeout, clearTimeout: clk ? clk.clearTimeout : clearTimeout,
    setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    Blob: class {}, Float32Array,
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    location: { hash: '', protocol }, fetch: () => Promise.reject(new Error('không fetch')), ...globals,
  });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const T = window.TA;
  const toasts = [];
  T.ui = { toast: (m) => toasts.push(m), announce() {}, canSpeak: () => true, confirm: async () => true };
  const st = T.store.defaults();
  if (!realStore) { T.store.get = () => st; T.store.update = (fn) => fn(st); }
  return { T, toasts, ctx, clock: clk, doc, storage, st: () => (realStore ? T.store.get() : st) };
}

/** Vẽ và gắn một trang (hoặc mục của tab buổi học) với ctx giả; fire() gọi đúng các hàm đã đăng ký qua ctx.on. */
export function mount(T, page, state, { params = {}, query = {}, session = null } = {}) {
  let handlers = [], cleanups = [], out = '';
  const nav = [], root = fakeEl('main');
  const ctx = {
    params, query, state, root,
    on(ev, sel, fn) { handlers.push({ ev, sel, fn }); },
    cleanup(fn) { cleanups.push(fn); },
    rerender() { draw(); }, navigate(p) { nav.push(p); }, setQuery() {}, guard: (fn) => fn,
  };
  function draw() {
    for (const fn of cleanups) fn();
    handlers = []; cleanups = [];
    out = String(session ? page.render({ state, session }) : page.render(ctx));
    if (session) page.mount(root, ctx, session); else if (page.mount) page.mount(root, ctx);
  }
  draw();
  return {
    nav, root, out: () => out,
    fire(ev, sel, dataset = {}, extra = {}) {
      const el = fakeEl('button', { dataset, ...extra });
      const hit = handlers.filter((h) => h.ev === ev && h.sel === sel);
      if (!hit.length) throw new Error(`không có sự kiện ${ev} ${sel}`);
      return hit.map((h) => h.fn({ type: ev, target: el, preventDefault() {}, stopPropagation() {} }, el))[0];
    },
  };
}
