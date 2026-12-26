/**
 * Đánh dấu chỗ bắt đầu câu (sw-marker.js): rà phần "lỗi 20" của docs/ke-hoach-v8-hoan-thien-toan-dien.md mục 1.2.
 *   - Sửa thêm trong lúc một lần lưu đang chạy thì trang vẫn "chưa lưu" (chặn rời trang), không báo đã lưu hết.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const realSetTimeout = setTimeout;
const tick = () => new Promise((r) => setImmediate(r));
async function until(cond, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => realSetTimeout(r, 2));
  }
  return true;
}

/** Phần tử giả: querySelector trả về (và nhớ) một phần tử con theo bộ chọn; ghi lại trình nghe để test bắn sự kiện. */
function fakeEl(name = 'el') {
  const listeners = {};
  const kids = new Map();
  const attrs = {};
  return {
    name, hidden: false, innerHTML: '', textContent: '', title: '', className: '', value: '', checked: false, disabled: false,
    style: {}, dataset: {}, offsetLeft: 0, offsetTop: 0, isConnected: true,
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(ev, fn, opts) { (listeners[ev] ||= []).push({ fn, once: !!(opts && opts.once) }); },
    removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((l) => l.fn !== fn); },
    fire(ev, arg = {}) {
      for (const l of [...(listeners[ev] || [])]) {
        if (l.once) this.removeEventListener(ev, l.fn);
        l.fn(arg);
      }
    },
    count(ev) { return (listeners[ev] || []).length; },
    querySelector(sel) { if (!kids.has(sel)) kids.set(sel, fakeEl(sel)); return kids.get(sel); },
    querySelectorAll() { return []; },
    appendChild() {}, contains: () => true, focus() {}, closest: () => null,
    play: () => Promise.resolve(), pause() {}, load() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  };
}

function fakeDocument() {
  const doc = fakeEl('document');
  doc.documentElement = {};
  doc.title = '';
  doc.querySelector = (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null);
  doc.getElementById = () => null;
  doc.createElement = (tag) => fakeEl(tag);
  return doc;
}

const SW_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js',
];

function loadSw(extra, { timeoutShim = (ms) => ms } = {}) {
  const map = new Map();
  const winListeners = {};
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: fakeDocument(),
    localStorage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
    navigator: { userAgent: 'test', clipboard: { writeText: async () => {} } },
    addEventListener(ev, fn) { (winListeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn); },
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, Blob, FormData, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    Float32Array, AbortController, DOMException, performance,
    setTimeout: (fn, ms, ...a) => realSetTimeout(fn, timeoutShim(Number(ms) || 0), ...a),
    clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of [...SW_FILES, ...extra]) vm.runInContext(read(rel), ctx, { filename: rel });
  const toasts = [];
  win.TA.ui = { toast: (m, o) => toasts.push({ m, o }), confirm: async () => true, announce() {} };
  win.TA.router = { navigate() {} };
  return { TA: win.TA, win, winListeners, toasts };
}

function fakePageCtx(params, query) {
  const handlers = {};
  const cleanups = [];
  const c = {
    params, query, state: {}, guardFn: null, handlers, cleanups,
    on(ev, sel, fn) { handlers[`${ev} ${sel}`] = fn; },
    cleanup(fn) { cleanups.push(fn); },
    guard(fn) { c.guardFn = fn; },
    rerender() {}, navigate() {}, setQuery() {},
    runCleanups() { for (const fn of cleanups.splice(0)) fn(); },
  };
  return c;
}


function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

test('sw-marker: sửa thêm trong lúc đang lưu thì vẫn còn "chưa lưu" (chặn rời trang), không coi là đã lưu hết', async () => {
  const { TA, win } = loadSw(['js/domain/sw-marker.js', 'js/features/sw-marker.js']);
  // Trình duyệt không cho giữ bản dở trên máy: lúc đó rời trang vẫn phải hỏi (khi giữ được thì không cần, xem sw-danh-dau-dot2)
  win.localStorage.setItem = () => { throw new Error('đầy'); };
  const M = TA.swMarker;
  M.validateDraft = () => ({ ok: true, errors: [], warnings: [], readyCount: 11 });
  M.buildTimingPayload = () => ({ items: [] });
  const put = deferred();
  TA.sw.api.get = async (p) => (p === '/config' ? { structure: null } : p === '/exams' ? [{ id: 'de-video', title: 'Đề' }] : { exists: false });
  TA.sw.api.put = () => put.promise;
  const page = TA.registry.pages().find((p) => p.id === 'sw-marker');
  const ctx = fakePageCtx({ id: 'de-video' }, {});
  page.mount(fakeEl('root'), ctx);
  assert.ok(await until(() => ctx.handlers['click [data-mk-save]']), 'trang đã gắn');
  await tick(); await tick();

  const saving = ctx.handlers['click [data-mk-save]']();     // lần lưu đầu: yêu cầu PUT đang treo
  await tick();
  ctx.handlers['change [data-mk-resp-s]']({}, { value: '44' }); // người học sửa tiếp trong lúc chờ
  assert.ok(ctx.guardFn(), 'đang có thay đổi chưa lưu');
  put.resolve({ warnings: [] });
  await saving;
  await tick();
  assert.ok(ctx.guardFn(), 'lần lưu cũ xong nhưng bản sửa sau đó chưa lưu: vẫn phải hỏi trước khi rời trang');
  ctx.runCleanups();
});
