/**
 * Thư viện > Tách đề khi máy chưa có mô hình nghe (đợt 2, may-de).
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

function loadSw(extra, { timeoutShim = (ms) => ms, base = SW_FILES } = {}) {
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
  for (const rel of [...base, ...extra]) vm.runInContext(read(rel), ctx, { filename: rel });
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


const clone = (x) => JSON.parse(JSON.stringify(x));

/** Tệp chỗ bắt đầu câu hợp lệ đủ 11 câu, số giây đúng chuẩn của bộ máy. */
function timingFile(TA, { title = 'Đề thử' } = {}) {
  const S = TA.swMarker.DEFAULT_STRUCTURE.questions;
  const items = [];
  for (let q = 1; q <= 11; q++) {
    items.push({ q, task: S[q].task, play: [[q * 10, q * 10 + 5]], prep_s: S[q].prep_s, resp_s: S[q].resp_s });
  }
  return { video: 'de.mp4', title, items };
}

/** Luật của bộ máy (exams/timing.py): không bật tuỳ chỉnh thì prep_s là 0 hoặc chuẩn, resp_s là chuẩn. */
function engineRefusal(TA, body) {
  if (body.custom_timing) return [];
  const S = TA.swMarker.DEFAULT_STRUCTURE.questions;
  const out = [];
  for (const it of body.items) {
    if (![0, S[it.q].prep_s].includes(it.prep_s)) out.push(`câu ${it.q}: prep_s = ${it.prep_s} khác chuẩn, cần "custom_timing": true`);
    if (it.resp_s !== S[it.q].resp_s) out.push(`câu ${it.q}: resp_s = ${it.resp_s} khác chuẩn, cần "custom_timing": true`);
  }
  return out;
}

const LIB_BASE = [...SW_FILES, 'js/core/router.js', 'js/domain/sw-queue.js', 'js/features/sw.js', 'js/domain/sw-marker.js'];

function loadLibrary() {
  const env = loadSw(['js/features/sw-library.js'], { timeoutShim: () => 0, base: LIB_BASE });
  const server = { file: null, puts: [], timingReads: 0, asr: { ready: true }, asrFails: false, split: [], onSplitPoll: null };
  env.server = server;
  env.TA.sw.api.get = async (p) => {
    if (p === '/exam/timing') {
      server.timingReads += 1;
      const f = typeof server.file === 'function' ? server.file(server.timingReads) : server.file;
      if (f instanceof Error) throw f;
      return clone(f);
    }
    if (p === '/asr') {
      if (server.asrFails) throw new Error('không gọi được');
      return clone(server.asr);
    }
    if (p.startsWith('/exam/split/')) {
      const next = server.split.shift();
      if (server.onSplitPoll) server.onSplitPoll(next);
      return clone(next);
    }
    throw new Error(`GET lạ ${p}`);
  };
  env.TA.sw.api.post = async (p) => {
    if (p !== '/exam/split') throw new Error(`POST lạ ${p}`);
    return { state: 'running', job_id: 'j1', done: 0, total: 2, step: 'Câu 3: chụp ảnh tranh' };
  };
  env.TA.sw.api.put = async (p, body) => { server.puts.push(clone(body)); return { saved: true }; };
  return env;
}


const MODEL_MSG = 'Ảnh đã chụp xong, nhưng chưa chép được chữ vì máy chưa có mô hình nghe (lần đầu cần Internet để tải). Bạn có thể tự gõ chữ vào ô, hoặc bấm Tách đề lại sau.';

test('Tách đề thiếu mô hình nghe: ảnh vẫn được ghi, thẻ nói rõ vì sao chưa có chữ', async () => {
  const { TA, server } = loadLibrary();
  const v = timingFile(TA);
  server.file = { exists: true, data: v };
  server.split = [{
    state: 'done', job_id: 'j1', done: 5, total: 5, model_missing: true, problems: [MODEL_MSG],
    items: [{ q: 3, image: 'de_assets/q3-0a1b2c3d.png', cropped: true }, { q: 8, image: 'de_assets/q8-0a1b2c3d.png', cropped: false }],
  }];

  await TA.swLibrary.runSplitJob('de-video');

  assert.equal(server.puts.length, 1, 'ảnh được ghi');
  assert.equal(server.puts[0].items[2].image, 'de_assets/q3-0a1b2c3d.png');
  assert.equal(server.puts[0].items[7].image, 'de_assets/q8-0a1b2c3d.png');
  const st = TA.swLibrary.splitJobState('de-video');
  assert.match(st.message, /điền thêm 2 mục/);
  assert.match(st.message, /mô hình nghe/, 'nói thiếu mô hình');
  assert.match(st.message, /tự gõ/, 'nói người học có thể tự gõ');
  assert.equal(st.running, false);
});
