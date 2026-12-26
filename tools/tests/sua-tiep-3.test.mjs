/**
 * Đợt 4 (nhãn sua-tiep-3), phòng luyện Speaking:
 *   khung hình giữ sau đoạn đề lùi lại một chút (không lộ số cũ của đồng hồ video),
 *   hộp "tự đọc" không kéo trang cuộn trong phòng thi.
 * Chạy trong vm với DOM giả tối thiểu (khung giống sw-phong-noi-1.test.mjs).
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
async function until(cond, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => realSetTimeout(r, 2));
  }
  return true;
}
const sleep = (ms) => new Promise((r) => realSetTimeout(r, ms));
function deferred() {
  let resolve; let reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
const chunk = (n, v = 0.1) => new Float32Array(n).fill(v);

function fakeEl(name = 'el') {
  const listeners = {};
  const kids = new Map();
  const attrs = {};
  const el = {
    name, hidden: false, innerHTML: '', textContent: '', title: '', className: '', value: '', checked: false, disabled: false,
    style: {}, dataset: {}, offsetLeft: 0, offsetTop: 0, isConnected: true, open: false, muted: false,
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(ev, fn, opts) { (listeners[ev] ||= []).push({ fn, once: !!(opts && opts.once) }); },
    removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((l) => l.fn !== fn); },
    fire(ev, arg = {}) {
      for (const l of [...(listeners[ev] || [])]) {
        if (l.once) el.removeEventListener(ev, l.fn);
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
  return el;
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

/** IndexedDB giả vừa đủ cho khung khôi phục bản ghi (một kho, khoá `key`). */
function fakeIndexedDB() {
  const map = new Map();
  const later = (fn) => realSetTimeout(fn, 0);
  const request = (run) => {
    const req = {};
    later(() => { req.result = run(); if (req.onsuccess) req.onsuccess(); });
    return req;
  };
  const store = {
    put: (rec) => request(() => { map.set(rec.key, rec); return rec.key; }),
    delete: (key) => request(() => { map.delete(key); }),
    getAll: () => request(() => [...map.values()]),
    clear: () => request(() => { map.clear(); }),
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore() {},
    transaction() {
      const tx = { objectStore: () => store };
      realSetTimeout(() => later(() => { if (tx.oncomplete) tx.oncomplete(); }), 5);
      return tx;
    },
  };
  return {
    map,
    api: {
      open() {
        const req = {};
        later(() => { req.result = db; if (req.onsuccess) req.onsuccess(); });
        return req;
      },
    },
  };
}

const SW_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js',
];

function loadSw(extra, { timeoutShim = (ms) => ms, globals = {} } = {}) {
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
    Float32Array, Float64Array, Int32Array, ArrayBuffer, DataView, AbortController, DOMException, performance,
    setTimeout: (fn, ms, ...a) => realSetTimeout(fn, timeoutShim(Number(ms) || 0), ...a),
    clearTimeout, setInterval, clearInterval, console,
    ...globals,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of [...SW_FILES, ...extra]) vm.runInContext(read(rel), ctx, { filename: rel });
  const toasts = [];
  const navs = [];
  const confirms = [];
  win.TA.ui = {
    toast: (m, o) => toasts.push({ m, o }),
    confirm: async (o) => { confirms.push(o); return true; },
    announce() {},
  };
  win.TA.router = { navigate(p) { navs.push(p); } };
  return { TA: win.TA, win, winListeners, toasts, navs, confirms };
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

/** Bộ ghi giả. recordGate(n) trả lời hứa để giữ lần ghi thứ n (tính từ 1) đang chạy. */
function fakeSwRecorder({ recordGate, micState = 'ok' } = {}) {
  const recs = [];
  let calls = 0;
  class Recorder {
    constructor() { this.closed = false; this.ctx = {}; recs.push(this); }
    async init() {}
    onTick() { return () => {}; }
    setMic() {}
    async resume() {}
    async ready() { return this.closed ? 'closed' : ''; }
    close() { this.closed = true; }
    async recordWindow(_s, opts = {}) {
      calls += 1;
      const g = recordGate ? recordGate(calls) : null;
      if (g) {
        const sig = opts.signal;
        await Promise.race([g, new Promise((_, rej) => {
          if (sig) sig.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')), { once: true });
        })]);
      }
      return { samples: chunk(16000, 0.05), diag: { shortfall_s: 0 } };
    }
  }
  return {
    recs,
    get calls() { return calls; },
    api: {
      Recorder, TARGET_RATE: 16000,
      micCheckVerdict: () => 'ok', micLevelCheck: () => ({ state: micState, dbfs: micState === 'hot' ? -4.5 : -30 }), beep: async () => {}, countCaptureGlitches: () => 0,
      isSilent: () => false,
      encodeWav: () => new Blob([]), pageDiagnostics: () => ({ hiddenMs: 0, longTaskMs: 0 }),
    },
  };
}

const CFG = { structure: { info_reading_s: 45, repeated_question: 10 }, recording: { grace_s: 0 } };
const packItem = (q, over = {}) => ({ q, task: 'express_opinion', prep_s: 0, resp_s: 1, question_text: `Question ${q}?`, ...over });
const packExam = (items) => ({ kind: 'pack', title: 'Đề thử', data: { test_id: 'de-thu', items } });
const videoItem = (q, play, over = {}) => ({ q, task: q <= 2 ? 'read_aloud' : q <= 4 ? 'describe_picture' : 'express_opinion', play: [play], prep_s: 0, resp_s: 1, ...over });
const videoExam = (items) => ({ kind: 'video', title: 'Đề video', data: { items } });

function mountSpeaking({
  exam, query = { directions: '0' }, post, get, del, swRec, timeoutShim = (ms) => Math.min(ms, 5), globals,
}) {
  const env = loadSw(['js/features/sw-speaking-practice.js'], { timeoutShim, globals });
  const { TA } = env;
  TA.swRecorder = swRec.api;
  TA.sw.api.get = async (p, o) => {
    if (get) { const r = await get(p, o); if (r !== undefined) return r; }
    if (p === '/exam') return exam;
    if (p === '/config') return CFG;
    if (p === '/sessions') return [];
    return null;
  };
  TA.sw.api.post = post || (async (p) => (p === '/sessions' ? { session_id: 's1' } : {}));
  const dels = [];
  TA.sw.api.del = del || (async (p, opts) => { dels.push({ p, opts }); return {}; });
  const page = TA.registry.pages().find((p) => p.id === 'sw-speaking-practice');
  const ctx = fakePageCtx({ id: 'de-thu' }, query);
  const root = fakeEl('root');
  page.mount(root, ctx);
  return {
    ...env, page, ctx, root, dels,
    stage: root.querySelector('[data-sw-sp-stage]'),
    video: root.querySelector('[data-sw-sp-video]'),
    el: (sel) => root.querySelector(sel),
  };
}

async function begin(m) {
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)), 'có màn bắt đầu');
  if (m.ctx.query.preview !== '1' && !/Mic đã sẵn sàng/.test(m.stage.innerHTML)) {
    m.ctx.handlers['click [data-sw-sp-init-mic]']();
    assert.ok(await until(() => /Mic đã sẵn sàng/.test(m.stage.innerHTML)), 'mic sẵn sàng');
  }
  m.ctx.handlers['click [data-sw-sp-begin]']();
}

// ---------------------------------------------------------------------------------------------
// phong-speaking-7: xem thử không tạo bài làm, rời không bị doạ

// ---------------------------------------------------------------------------------------------
// Đồng hồ cũ của video không được đứng yên trên hình lúc app đếm chuẩn bị
// ---------------------------------------------------------------------------------------------
test('sua-tiep-3: sau đoạn đề, video giữ khung lùi 0,3 s (chưa tới số của đồng hồ video) trong lúc app đếm chuẩn bị', async () => {
  const m = mountSpeaking({
    exam: videoExam([videoItem(5, [5, 10], { task: 'respond_questions', prep_s: 3, resp_s: 1 })]),
    query: { preview: '1', directions: '0' }, swRec: fakeSwRecorder(), timeoutShim: (ms) => (ms >= 10000 ? ms : Math.min(ms, 5)),
  });
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.video.count('seeked') > 0));
  m.video.fire('seeked');
  assert.ok(await until(() => m.video.count('timeupdate') > 0), 'đang phát đề');
  m.video.currentTime = 10;
  m.video.fire('timeupdate');
  assert.ok(await until(() => /Chuẩn bị/.test(m.el('[data-sw-sp-phase]').textContent)), 'tới pha chuẩn bị');
  assert.ok(Math.abs(m.video.currentTime - 9.7) < 1e-6, `khung giữ lùi 0,3 s, đang ở ${m.video.currentTime}`);
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// Hộp "tự đọc" không kéo trang cuộn trong phòng thi
// ---------------------------------------------------------------------------------------------
async function noVoiceBox(live) {
  const synth = { getVoices: () => [{ lang: 'fr-FR' }], cancel() {}, speak() {} };
  const globals = { speechSynthesis: synth, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } } };
  const m = mountSpeaking({
    exam: packExam([packItem(1, { prep_s: 30 })]), query: {}, swRec: fakeSwRecorder(), globals,
    timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  if (live) m.el('[data-sw-sp-room]').classList.contains = (c) => c === 'is-live';
  const boxes = [];
  const scrolled = [];
  const origCreate = m.win.document.createElement;
  m.win.document.createElement = (tag) => { const e = origCreate(tag); e.scrollIntoView = () => scrolled.push(tag); boxes.push(e); return e; };
  await begin(m);
  assert.ok(await until(() => boxes.some((b) => /chưa có giọng đọc tiếng Anh/.test(b.innerHTML))));
  m.ctx.runCleanups();
  return scrolled;
}

test('sua-tiep-3: trong phòng thi (is-live) hộp "tự đọc" không gọi scrollIntoView', async () => {
  assert.deepEqual(await noVoiceBox(true), []);
});

test('sua-tiep-3: ngoài phòng thi hộp "tự đọc" vẫn được cuộn vào tầm nhìn', async () => {
  assert.ok((await noVoiceBox(false)).length >= 1);
});

// ---------------------------------------------------------------------------------------------
// Bước kiểm mic báo "quá to" (tiếng bị cắt đỉnh)
// ---------------------------------------------------------------------------------------------
function loadRecorder() {
  const window = { addEventListener() {} };
  const ctx = vm.createContext({
    window, console, Math, JSON, Date, setTimeout, clearTimeout, URL, Blob: class {}, Float32Array, Int16Array, DataView, ArrayBuffer, Uint8Array,
    navigator: { userAgent: 'Windows NT 10.0' }, document: { addEventListener() {}, visibilityState: 'visible' }, performance: { now: () => 0 },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js', 'js/features/sw-recorder.js']) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA.swRecorder;
}
const amp = (db) => 10 ** (db / 20);

test('sua-tiep-3: mức đo gần 0 dBFS (tiếng bị cắt đỉnh) là "hot"; giọng to bình thường vẫn "ok"', () => {
  const rec = loadRecorder();
  const speech = (loud) => Array.from({ length: 50 }, (_, i) => amp(i % 3 === 0 ? -65 : loud));
  assert.equal(rec.micLevelCheck(speech(-4.5)).state, 'hot');
  assert.equal(rec.micLevelCheck(speech(-7)).state, 'hot');
  assert.equal(rec.micLevelCheck(speech(-12)).state, 'ok', 'nói to nhưng chưa cắt đỉnh');
  assert.equal(rec.micLevelCheck(speech(-30)).state, 'ok');
  assert.equal(rec.micLevelCheck(speech(-47)).state, 'low');
});

test('sua-tiep-3: màn kiểm mic báo "Tiếng quá to", dặn giảm mức micro và vẫn bắt đầu được', async () => {
  const m = mountSpeaking({
    exam: packExam([packItem(1)]), query: { directions: '0' }, swRec: fakeSwRecorder({ micState: 'hot' }),
  });
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Tiếng quá to/.test(m.stage.innerHTML)), 'báo quá to');
  const html = m.stage.innerHTML;
  assert.match(html, /data-sw-sp-mic-hot/);
  assert.match(html, /giảm mức micro/i);
  assert.match(html, /Thử lại mic/);
  assert.doesNotMatch(html, /data-sw-sp-begin[^>]*disabled/, 'vẫn bắt đầu được');
  assert.doesNotMatch(html, /Mic đã sẵn sàng/);
  m.ctx.runCleanups();
});
