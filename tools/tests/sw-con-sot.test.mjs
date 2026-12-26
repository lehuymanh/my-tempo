/**
 * Bốn việc nhỏ còn sót ở phòng luyện Nói & Viết:
 *   danh-moc-17  mở đường phòng luyện Speaking của đề video chưa có mốc: câu thường + nút sang trang đánh dấu;
 *   phong-writing-14  "Khôi phục nháp" dùng lại đúng lượt dở thay vì để thêm một lượt "Đang làm";
 *   giao-dien-17  Directions của phòng Writing: tên nút, bản tiếng Việt gập, lề khung ví dụ, đầu email hai cột;
 *   giao-dien-10  trình đọc màn hình được báo câu/phần mới và mốc còn 5 phút, 1 phút.
 * Chạy trong vm với DOM giả và đồng hồ giả (không chờ thật).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ---- bộ giả của phòng Speaking ----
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
function fakeSwRecorder({ recordGate } = {}) {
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
      micCheckVerdict: () => 'ok', beep: async () => {}, countCaptureGlitches: () => 0,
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


// ---- bộ giả của phòng Writing ----
const W_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/features/sw-writing-practice.js',
];
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

function makeNode(name, kind) {
  const listeners = {};
  let html = '';
  let cache = new Map();
  const attrs = {};
  const n = {
    name, hidden: false, textContent: '', value: '', className: '', dataset: {}, style: {}, disabled: false, checked: false,
    isConnected: true, readOnly: false, classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(ev, fn, opts) { (listeners[ev] ||= []).push({ fn, once: !!(opts && opts.once) }); },
    removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((l) => l.fn !== fn); },
    fire(ev, arg = {}) {
      const e = { preventDefault() { e.defaultPrevented = true; }, defaultPrevented: false, ...arg };
      for (const l of [...(listeners[ev] || [])]) { if (l.once) n.removeEventListener(ev, l.fn); l.fn(e); }
      return e;
    },
    focus() { n.focused = true; }, select() {}, contains: () => true, closest: () => null,
    get innerHTML() { return html; },
    set innerHTML(v) { html = String(v); cache = new Map(); },
    querySelector(sel) {
      if (kind !== 'box') return null;
      const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
      if (!m || !html.includes(m[1])) return null;
      if (!cache.has(sel)) {
        let node;
        if (m[1] === 'data-sw-wr-textarea') {
          node = makeArea();
          const body = /data-sw-wr-textarea\s*>([\s\S]*?)<\/textarea>/.exec(html);
          node.value = body ? body[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : '';
        } else node = makeNode(sel);
        cache.set(sel, node);
      }
      return cache.get(sel);
    },
    querySelectorAll(sel) {
      if (kind !== 'box') return [];
      const m = /^\[([\w-]+)\]$/.exec(sel);
      if (!m) return [];
      const re = new RegExp(`${m[1]}="([^"]*)"`, 'g');
      const out = [];
      let x;
      while ((x = re.exec(html))) {
        const key = `${sel}#${out.length}`;
        if (!cache.has(key)) {
          const b = makeNode(key);
          b.dataset[m[1].replace(/^data-/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase())] = x[1];
          cache.set(key, b);
        }
        out.push(cache.get(key));
      }
      return out;
    },
  };
  return n;
}

/** Ô viết giả: giữ chữ, vùng chọn, setRangeText. */
function makeArea() {
  const a = makeNode('textarea', 'leaf');
  a.selectionStart = 0;
  a.selectionEnd = 0;
  a.setSelectionRange = (s, e) => { a.selectionStart = s; a.selectionEnd = e; };
  a.setRangeText = (txt, s, e, mode) => {
    a.value = a.value.slice(0, s) + txt + a.value.slice(e);
    if (mode === 'end') { a.selectionStart = a.selectionEnd = s + txt.length; }
  };
  a.scrollTop = 0;
  a.scrollHeight = 100;
  a.type = (text) => { // gõ như người: ghi vào chỗ con trỏ rồi bắn input
    a.value = a.value.slice(0, a.selectionStart) + text + a.value.slice(a.selectionEnd);
    a.selectionStart = a.selectionEnd = a.selectionStart + text.length;
    a.fire('input', { inputType: 'insertText', data: text });
  };
  a.nativeCut = () => { // Ctrl X của trình duyệt: xoá vùng chọn rồi bắn input
    a.value = a.value.slice(0, a.selectionStart) + a.value.slice(a.selectionEnd);
    a.selectionEnd = a.selectionStart;
    a.fire('input', { inputType: 'deleteByCut' });
  };
  return a;
}

function wSetup({ query = {}, items, storageSeed = {}, clipboard, execCommand, sessionGet, postId = 'S1' } = {}) {
  const store = new Map(Object.entries(storageSeed));
  const timers = [];
  let t = 1000;
  let seq = 0;
  const doc = {
    documentElement: {}, title: '', activeElement: null,
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    querySelectorAll: () => [], getElementById: () => null,
    addEventListener() {}, removeEventListener() {},
    execCommand: execCommand || (() => false),
  };
  const winListeners = {};
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: doc,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    navigator: { clipboard },
    performance: { now: () => t },
    scrollY: 0, scrollTo() {},
    addEventListener(ev, fn) { (winListeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn); },
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl, AbortController, console,
    setInterval: (fn, ms) => { const id = ++seq; timers.push({ id, fn, every: ms, due: t + ms }); return id; },
    clearInterval: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
    setTimeout: (fn, ms) => { const id = ++seq; timers.push({ id, fn, every: 0, due: t + (ms || 0) }); return id; },
    clearTimeout: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const vmctx = vm.createContext(win);
  for (const rel of W_FILES) vm.runInContext(read(rel), vmctx, { filename: rel });
  const TA = win.TA;
  const confirms = [];
  const toasts = [];
  const announces = [];
  TA.ui = { toast: (m) => toasts.push(String(m)), confirm: async (o) => { confirms.push(o); return true; }, announce: (m) => announces.push(String(m)) };
  TA.router = { navigate() {} };
  const exam = {
    kind: 'writing', title: 'Đề thử',
    data: {
      items: items || Array.from({ length: 8 }, (_, i) => ({
        q: i + 1,
        task: i < 5 ? 'write_sentence' : i < 7 ? 'respond_email' : 'opinion_essay',
        words: ['a', 'b'], image: `p${i + 1}.png`, email: { subject: 'S', body: 'B' }, directions: 'D', question: 'Q?',
      })),
    },
  };
  const calls = { put: [], del: [], post: [], get: [] };
  TA.sw.api.get = async (p) => {
    if (p === '/exam') return exam;
    if (sessionGet && p.startsWith('/writing/sessions/')) { calls.get.push(p); return sessionGet(p); }
    return {};
  };
  TA.sw.api.post = async (p, body) => { calls.post.push([p, body]); return p === '/writing/sessions' ? { session_id: postId } : { finished: true }; };
  TA.sw.api.put = async (p, body) => { calls.put.push({ p, body }); return { saved_at: 'x' }; };
  TA.sw.api.del = async (p) => { calls.del.push(p); return { deleted: true }; };

  const page = TA.registry.pages().find((p) => p.id === 'sw-writing-practice');
  const plain = new Map();
  const stage = makeNode('stage', 'box');
  const nav = makeNode('nav', 'box');
  const root = {
    querySelector(sel) {
      if (sel === '[data-sw-wr-stage]') return stage;
      if (sel === '[data-sw-wr-nav]') return nav;
      if (!plain.has(sel)) plain.set(sel, makeNode(sel, 'leaf'));
      return plain.get(sel);
    },
    querySelectorAll: () => [],
  };
  const handlers = new Map();
  const cleanups = [];
  const ctx = {
    params: { id: 'writing:w1' }, query: { directions: '0', ...query }, state: {},
    on(ev, sel, fn) { handlers.set(`${ev}:${sel}`, fn); },
    guard() {}, cleanup(fn) { cleanups.push(fn); },
  };
  page.mount(root, ctx);

  async function advance(ms) {
    const end = t + ms;
    while (t < end) {
      t = Math.min(end, t + 100);
      for (const tm of [...timers].sort((x, y) => x.due - y.due)) {
        if (tm.due <= t && timers.includes(tm)) {
          if (tm.every) tm.due += tm.every; else timers.splice(timers.indexOf(tm), 1);
          tm.fn();
        }
      }
      await flush();
    }
  }
  const api = {
    TA, win, store, calls, confirms, toasts, announces, stage, nav, root, advance, winListeners,
    el: (sel) => root.querySelector(sel),
    html: () => String(stage.innerHTML),
    navHtml: () => String(nav.innerHTML),
    area: () => stage.querySelector('[data-sw-wr-textarea]'),
    click: (sel) => handlers.get(`click:${sel}`)({}, makeNode(sel)),
    change: (sel, checked) => { const n = makeNode(sel); n.checked = checked; handlers.get(`change:${sel}`)({}, n); },
    navClick: (sel) => { const b = nav.querySelector(sel); assert.ok(b, `không có nút ${sel}`); b.fire('click'); },
    tool: (action) => { const b = stage.querySelectorAll('[data-sw-wr-tool]').find((x) => x.dataset.swWrTool === action); b.fire('click'); },
    unmount: () => cleanups.forEach((fn) => fn()),
    now: () => t,
  };
  return api;
}

async function wBegin(env) {
  await flush();
  assert.match(env.html(), /data-sw-wr-begin/);
  env.click('[data-sw-wr-begin]');
  await flush();
}

const heading = (env) => env.el('[data-sw-wr-heading]').textContent;

// =============================================================================================
// danh-moc-17: đề video chưa có mốc
// =============================================================================================
function timingError(message) {
  const e = new Error(message);
  e.status = 422; e.code = 'http_422'; e.userMessage = message;
  return e;
}

test('danh-moc-17: đề video chưa có mốc: câu thường, nút sang trang đánh dấu, không lời kỹ thuật', async () => {
  const m = mountSpeaking({
    exam: videoExam([videoItem(1, [0, 5])]), swRec: fakeSwRecorder(),
    get: async (p) => { if (p === '/exam') throw timingError('File mốc thời gian 3.timing.json không hợp lệ: 3.timing.json: không tìm thấy file'); return undefined; },
  });
  assert.ok(await until(() => /chưa đánh dấu câu/.test(m.stage.innerHTML)), `thấy: ${m.stage.innerHTML}`);
  assert.match(m.stage.innerHTML, /Video này chưa đánh dấu câu nên chưa luyện được\./);
  assert.match(m.stage.innerHTML, /href="#\/sw\/marker\/de-thu"/, 'nút sang trang đánh dấu của đúng đề');
  assert.doesNotMatch(m.stage.innerHTML, /timing\.json|File mốc|không tìm thấy file/);
  m.ctx.runCleanups();
});

test('danh-moc-17: lỗi tải khác vẫn hiện như cũ, không có nút đánh dấu', async () => {
  const m = mountSpeaking({
    exam: packExam([packItem(1)]), swRec: fakeSwRecorder(),
    get: async (p) => { if (p === '/exam') { const e = new Error('Không tìm thấy đề'); e.status = 404; throw e; } return undefined; },
  });
  assert.ok(await until(() => /Không tải được đề Speaking/.test(m.stage.innerHTML)));
  assert.doesNotMatch(m.stage.innerHTML, /marker/);
  m.ctx.runCleanups();
});

// =============================================================================================
// phong-writing-14: khôi phục nháp dùng lại lượt dở
// =============================================================================================
const DRAFT_KEY = 'nhip-sw-writing-draft:writing:w1';
const seedDraft = (d) => ({ [DRAFT_KEY]: JSON.stringify({ updatedAt: new Date().toISOString(), ...d }) });
const openSession = (qs, answers = {}) => async () => ({
  id: 'OLD', completed_at: null, questions: qs,
  answers: qs.map((q) => ({ q, answer: answers[q] || '', active_s: 12 })),
});

test('phong-writing-14: nháp có mã lượt, lượt còn dở cùng bộ câu: dùng lại, không tạo lượt mới', async () => {
  const env = wSetup({
    query: { q: '8' }, postId: 'NEW',
    storageSeed: seedDraft({ answers: { 8: 'Long essay text' }, attempt: { id: 'OLD', qs: [8] } }),
    sessionGet: openSession([8], { 8: 'Long essay text' }),
  });
  await wBegin(env);
  assert.deepEqual(env.calls.post.filter(([p]) => p === '/writing/sessions'), [], 'không POST lượt mới');
  assert.ok(env.calls.get.includes('/writing/sessions/OLD'));
  assert.equal(env.area().value, 'Long essay text');
  env.area().type(' more');
  await env.advance(6000);
  assert.ok(env.calls.put.some((c) => c.p === '/writing/sessions/OLD/answers/8' && /more/.test(c.body.answer)), `PUT: ${JSON.stringify(env.calls.put.map((c) => c.p))}`);
  env.unmount();
  await flush();
  assert.deepEqual(env.calls.del, [], 'lượt có chữ không bị xoá');
});

test('phong-writing-14: câu nào nháp trống mà lượt cũ có chữ thì giữ chữ của lượt cũ', async () => {
  const env = wSetup({
    query: { q: '6,7' },
    storageSeed: seedDraft({ answers: { 6: 'Draft six' }, attempt: { id: 'OLD', qs: [6, 7] } }),
    sessionGet: openSession([6, 7], { 6: 'Server six', 7: 'Server seven' }),
  });
  await wBegin(env);
  assert.equal(env.area().value, 'Draft six');
  await env.advance(1000);
  env.navClick('[data-sw-wr-complete]');
  await env.advance(1000);
  assert.equal(env.area().value, 'Server seven', 'chữ có ở lượt cũ không bị mất');
  env.unmount();
  await flush();
  assert.deepEqual(env.calls.del, []);
});

for (const [name, get] of [
  ['lượt đã nộp', async () => ({ id: 'OLD', completed_at: '2026-01-01', questions: [8], answers: [{ q: 8, answer: 'x', active_s: 1 }] })],
  ['lượt khác bộ câu', openSession([1, 2, 3, 4, 5])],
  ['lượt đã bị xoá (404)', async () => { const e = new Error('Không tìm thấy bài'); e.status = 404; throw e; }],
  ['không hỏi được bộ máy', async () => { throw new Error('mạng'); }],
]) {
  test(`phong-writing-14: ${name}: tạo lượt mới như trước và không xoá lượt cũ`, async () => {
    const env = wSetup({
      query: { q: '8' }, postId: 'NEW',
      storageSeed: seedDraft({ answers: { 8: 'Long essay text' }, attempt: { id: 'OLD', qs: [8] } }),
      sessionGet: get,
    });
    await wBegin(env);
    assert.equal(env.calls.post.filter(([p]) => p === '/writing/sessions').length, 1);
    assert.equal(env.area().value, 'Long essay text', 'chữ trong nháp vẫn khôi phục');
    env.area().type('!');
    await env.advance(6000);
    assert.ok(env.calls.put.some((c) => c.p === '/writing/sessions/NEW/answers/8'));
    env.unmount();
    await flush();
    assert.equal(env.calls.del.includes('/writing/sessions/OLD'), false, 'không xoá lượt cũ');
    env.unmount();
  });
}

test('phong-writing-14: nháp của bản 2.9.0 (không có mã lượt) vẫn khôi phục, không hỏi lượt nào', async () => {
  const env = wSetup({
    query: { q: '8' }, postId: 'NEW',
    storageSeed: seedDraft({ answers: { 8: 'Old draft' } }),
    sessionGet: async () => { throw new Error('không được hỏi'); },
  });
  await wBegin(env);
  assert.deepEqual(env.calls.get, []);
  assert.equal(env.calls.post.filter(([p]) => p === '/writing/sessions').length, 1);
  assert.equal(env.area().value, 'Old draft');
  env.unmount();
});

test('phong-writing-14: lượt mới ghi mã lượt và bộ câu vào nháp', async () => {
  const env = wSetup({ query: { q: '1,2' }, postId: 'NEW' });
  await wBegin(env);
  env.area().type('A man');
  await env.advance(6000);
  const d = JSON.parse(env.store.get(DRAFT_KEY));
  assert.deepEqual(d.attempt, { id: 'NEW', qs: [1, 2] });
  assert.equal(d.answers[1], 'A man');
  env.unmount();
});

// =============================================================================================
// giao-dien-17: Directions của phòng Writing
// =============================================================================================
test('giao-dien-17: Directions không còn "Back and Next", có bản tiếng Việt gập cho từng Part', async () => {
  for (const [q, vi] of [['1,2,3,4,5', /8 phút/], ['6,7', /10 phút/], ['8', /30 phút/]]) {
    const env = wSetup({ query: { q, directions: '1' } });
    await wBegin(env);
    const out = env.html();
    assert.doesNotMatch(out, /Back and Next/, `Q${q}`);
    const m = /<details lang="vi" class="sw-directions__vi"><summary>Xem bản tiếng Việt<\/summary>([\s\S]*?)<\/details>/.exec(out);
    assert.ok(m, `Q${q}: có mục gập tiếng Việt`);
    assert.match(m[1], vi, `Q${q}: nói đúng giờ của phần`);
    assert.doesNotMatch(m[1], /<details[^>]*\sopen/, 'gập sẵn');
    env.unmount();
  }
});

test('giao-dien-17: bản tiếng Việt của Part 1 gọi đúng tên nút Câu trước / Câu tiếp; luyện một câu thì không nhắc nút', async () => {
  const full = wSetup({ query: { directions: '1' } });
  await wBegin(full);
  assert.match(full.html(), /Câu trước \/ Câu tiếp/);
  full.unmount();
  const one = wSetup({ query: { q: '3', directions: '1' } });
  await wBegin(one);
  const out = one.html();
  assert.match(out, /1 phút 36 giây/);
  assert.doesNotMatch(/<details[\s\S]*<\/details>/.exec(out)[0], /Câu trước/);
  one.unmount();
});

test('giao-dien-17: css có lề cho khung ví dụ và đầu email hai cột, dd không lề mặc định', () => {
  const css = read('css/sw.css');
  const rule = (sel) => {
    const m = new RegExp(`(?:^|\\n)${sel.replace(/[.\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
    return m ? m[1] : '';
  };
  assert.match(rule('.sw-w-example'), /padding:/);
  assert.match(rule('.sw-wr-email__head'), /display:\s*grid/);
  assert.match(rule('.sw-wr-email__head'), /grid-template-columns:/);
  assert.match(rule('.sw-wr-email__head dd'), /margin:\s*0/);
});

// =============================================================================================
// giao-dien-10: báo cho trình đọc màn hình
// =============================================================================================
test('giao-dien-10: báo câu mới, còn 5 phút, còn 1 phút, mỗi mốc đúng một lần', async () => {
  const env = wSetup({ query: { q: '6,7' } });
  await wBegin(env);
  assert.ok(env.announces.some((t) => /^Câu 6/.test(t)), `báo câu 6: ${JSON.stringify(env.announces)}`);
  const count = (re) => env.announces.filter((t) => re.test(t)).length;
  await env.advance(290 * 1000);
  assert.equal(count(/Còn 5 phút/), 0, 'chưa tới mốc');
  await env.advance(15 * 1000);
  assert.equal(count(/Còn 5 phút/), 1);
  await env.advance(230 * 1000);
  assert.equal(count(/Còn 1 phút/), 0);
  await env.advance(10 * 1000);
  assert.equal(count(/Còn 1 phút/), 1);
  const before = env.announces.length;
  await env.advance(40 * 1000);
  assert.equal(env.announces.length, before, 'không báo từng giây');
  await env.advance(15 * 1000);
  assert.ok(env.announces.some((t) => /^Câu 7/.test(t)), 'báo sang Câu 7');
  assert.equal(count(/Còn 5 phút/), 1, 'câu 7 chưa tới mốc');
  env.unmount();
});

test('giao-dien-10: báo từng câu khi chuyển trong Câu 1–5 và báo khi vào Part có Directions', async () => {
  const env = wSetup({ query: { q: '5,6', directions: '1' } });
  await wBegin(env);
  assert.ok(env.announces.some((t) => /^Phần 1/.test(t)), JSON.stringify(env.announces));
  await env.advance(1000);
  env.navClick('[data-sw-wr-continue]');
  await flush();
  assert.ok(env.announces.some((t) => /^Câu 5/.test(t)));
  env.unmount();
  const e2 = wSetup({ query: { q: '1,2', directions: '0' } });
  await wBegin(e2);
  await e2.advance(1000);
  e2.navClick('[data-sw-wr-next]');
  await e2.advance(300);
  assert.ok(e2.announces.some((t) => /^Câu 2/.test(t)), JSON.stringify(e2.announces));
  e2.unmount();
});

test('giao-dien-10: làm tiếp từ nháp còn dưới 5 phút thì không báo "Còn 5 phút", vẫn báo "Còn 1 phút"', async () => {
  const env = wSetup({
    query: { q: '6' },
    storageSeed: seedDraft({ answers: { 6: 'x' }, left: { 6: 200 } }),
  });
  await wBegin(env);
  await env.advance(145 * 1000);
  assert.equal(env.announces.filter((t) => /Còn 5 phút/.test(t)).length, 0);
  assert.equal(env.announces.filter((t) => /Còn 1 phút/.test(t)).length, 1);
  env.unmount();
});
