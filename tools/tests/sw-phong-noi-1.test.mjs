/**
 * Phòng luyện Speaking, đợt sửa luồng và khôi phục (nhãn phong-noi-1):
 *   phong-speaking-1 (lời rời phòng nói rõ bản ghi còn lại ở "Bài đã làm"; gợi ý chỉ luyện các câu còn thiếu),
 *   phong-speaking-2 (tải lại xong thì xoá bản lưu tạm; bản của bài đã nộp / đã xoá tự dọn),
 *   phong-speaking-3 + phong-video-10 (hộp "Làm lại câu này?" không huỷ nhầm câu sau),
 *   phong-speaking-4 (màn hướng dẫn không có nút Làm lại câu này), phong-speaking-7 (xem thử rời không bị doạ),
 *   phong-speaking-8 (thanh trên ở màn chưa tải lên được), phong-video-5 (nút tắt tiếng ở câu 1-4),
 *   phong-video-8 (Nhịp tắt giữa bài: chờ, tự tải lên, làm tiếp), phong-video-11 (video bị dừng từ ngoài),
 *   phong-video-12 (mốc nằm sau cuối video), giao-dien-5 (nút Thử lại và tự tải lại khi bộ máy khởi động).
 * Chạy trong vm với DOM giả tối thiểu.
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
test('phong-speaking-7: đang xem thử thì rời phòng không hỏi và không chặn đóng tab', async () => {
  const m = mountSpeaking({
    exam: packExam([packItem(1, { prep_s: 30 })]), query: { preview: '1', directions: '0' }, swRec: fakeSwRecorder(),
    timeoutShim: (ms) => ms,
  });
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.ctx.handlers['click [data-sw-sp-begin]']();
  await sleep(40);
  assert.equal(m.ctx.guardFn(), null, 'xem thử: rời luôn');
  let prevented = false;
  for (const fn of m.winListeners.beforeunload || []) fn({ preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-1: lời rời phòng nói thật; gợi ý luyện câu còn thiếu
// ---------------------------------------------------------------------------------------------
test('phong-speaking-1: hộp rời phòng nói rõ các câu đã ghi vẫn nằm ở "Bài đã làm" nhưng bài chưa nộp', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam: packExam([packItem(1), packItem(2, { prep_s: 30 })]), swRec, timeoutShim: (ms) => ms,
  });
  await begin(m);
  assert.ok(await until(() => swRec.calls >= 1));
  await sleep(60);
  const g = m.ctx.guardFn();
  assert.ok(g, 'đang chạy thì hỏi');
  assert.match(g.message, /Bài đã làm/, 'nói chỗ bản ghi được giữ');
  assert.match(g.message, /câu 1/i, 'nói số câu đã ghi');
  assert.match(g.message, /chưa (được )?nộp/, 'nói bài chưa nộp, chưa chấm được');
  assert.match(g.message, /Nộp phần đã nói/, 'nói cách chấm các câu đã ghi: nút ở trang xem lại');
  m.ctx.runCleanups();
});

test('phong-speaking-1: chưa ghi câu nào thì hộp rời phòng nói bài này sẽ bỏ, không nhắc "Bài đã làm"', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam: packExam([packItem(1, { prep_s: 30 })]), swRec, timeoutShim: (ms) => ms,
  });
  await begin(m);
  await sleep(60);
  const g = m.ctx.guardFn();
  assert.ok(g);
  assert.doesNotMatch(g.message, /Bài đã làm/);
  m.ctx.runCleanups();
});

test('phong-speaking-1: đề có lượt dở (đã ghi câu 1-2, thiếu 3-4) thì màn bắt đầu mời chỉ luyện các câu thiếu', async () => {
  const items = [1, 2, 3, 4].map((q) => packItem(q));
  const m = mountSpeaking({
    exam: packExam(items), swRec: fakeSwRecorder(),
    get: async (p) => {
      if (p === '/sessions') {
        return [
          { id: 'x1', test_id: 'khac', completed_at: null, recorded_count: 1, item_count: 4 },
          { id: 'old', test_id: 'de-thu', completed_at: null, recorded_count: 2, item_count: 4 },
        ];
      }
      if (p === '/sessions/old') {
        return { id: 'old', exam_id: 'de-thu', completed_at: null, items: [1, 2, 3, 4].map((q) => ({ q, has_audio: q <= 2 })) };
      }
      return undefined;
    },
  });
  assert.ok(await until(() => /data-sw-sp-resume-offer/.test(m.stage.innerHTML)), 'hiện lời mời');
  assert.match(m.stage.innerHTML, /Câu 3-4/);
  assert.match(m.stage.innerHTML, /#\/sw\/speaking\/de-thu\?q=3,4/);
  m.ctx.runCleanups();
});

test('phong-speaking-1: lượt đã nộp, hoặc chưa ghi gì, hoặc đã đủ câu thì không mời', async () => {
  const items = [1, 2].map((q) => packItem(q));
  const m = mountSpeaking({
    exam: packExam(items), swRec: fakeSwRecorder(),
    get: async (p) => {
      if (p === '/sessions') {
        return [
          { id: 'a', test_id: 'de-thu', completed_at: '2026-12-01', recorded_count: 1, item_count: 2 },
          { id: 'b', test_id: 'de-thu', completed_at: null, recorded_count: 0, item_count: 2 },
          { id: 'c', test_id: 'de-thu', completed_at: null, recorded_count: 2, item_count: 2 },
        ];
      }
      return undefined;
    },
  });
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  await sleep(40);
  assert.doesNotMatch(m.stage.innerHTML, /data-sw-sp-resume-offer/);
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-2: bản ghi lưu tạm
// ---------------------------------------------------------------------------------------------
test('phong-speaking-2: tải lại thành công ở màn "chưa tải lên được" thì xoá bản lưu tạm', async () => {
  const idb = fakeIndexedDB();
  let down = true;
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    if (/\/items\//.test(p) && down) { const e = new Error('Mất kết nối'); e.status = 0; throw e; }
    return {};
  };
  const m = mountSpeaking({
    exam: packExam([packItem(1)]), swRec: fakeSwRecorder(), post, globals: { indexedDB: idb.api },
  });
  m.TA.sw.status = async () => { throw new Error('tắt'); };
  await begin(m);
  assert.ok(await until(() => /data-sw-sp-retry-upload/.test(m.stage.innerHTML)), 'màn chưa tải lên được');
  assert.ok(await until(() => idb.map.size === 1), 'bản lưu tạm có mặt');
  down = false;
  m.stage.querySelector('[data-sw-sp-retry-upload]').fire('click');
  assert.ok(await until(() => m.navs.includes('/sw/review/s1')), 'nộp xong');
  assert.ok(await until(() => idb.map.size === 0), 'tải lại thành công thì bản lưu tạm phải được xoá');
});

test('phong-speaking-2: mở phòng thì bản lưu tạm của bài đã nộp hoặc đã xoá tự dọn, khung cảnh báo không hiện', async () => {
  const idb = fakeIndexedDB();
  const put = (sid, q) => idb.map.set(`${sid}:${q}`, { key: `${sid}:${q}`, sessionId: sid, q, examId: 'de-thu', meta: {}, mainBlob: new Blob([]), tailBlob: null, at: new Date().toISOString() });
  put('done', 6); put('gone', 6); put('open', 6);
  const m = mountSpeaking({
    exam: packExam([packItem(1)]), swRec: fakeSwRecorder(), globals: { indexedDB: idb.api },
    get: async (p) => (p === '/sessions'
      ? [{ id: 'done', completed_at: '2026-12-01', test_id: 'de-thu' }, { id: 'open', completed_at: null, test_id: 'de-thu' }]
      : undefined),
  });
  assert.ok(await until(() => idb.map.size === 1), 'chỉ còn bản của lượt chưa nộp');
  assert.ok(idb.map.has('open:6'));
  assert.ok(await until(() => /1 bản ghi/.test(m.el('[data-sw-sp-recovery]').innerHTML)), 'khung cảnh báo chỉ nói 1 bản ghi');
  m.ctx.runCleanups();
});

test('phong-speaking-2: bấm "Tải lên lại" gặp lỗi "bài đã nộp" thì dọn bản đó và nói đúng lý do', async () => {
  const idb = fakeIndexedDB();
  idb.map.set('done:6', { key: 'done:6', sessionId: 'done', q: 6, examId: 'de-thu', meta: {}, mainBlob: new Blob([]), tailBlob: null, at: new Date().toISOString() });
  const post = async (p) => {
    if (/\/items\//.test(p)) { const e = new Error('bài đã nộp, không ghi đè được'); e.status = 400; throw e; }
    return {};
  };
  const m = mountSpeaking({
    exam: packExam([packItem(1)]), swRec: fakeSwRecorder(), post, globals: { indexedDB: idb.api },
    get: async (p) => { if (p === '/sessions') throw new Error('chưa biết'); return undefined; },
  });
  assert.ok(await until(() => /data-sw-sp-recovery-upload/.test(m.el('[data-sw-sp-recovery]').innerHTML)));
  m.ctx.handlers['click [data-sw-sp-recovery-upload]']({}, m.el('[data-sw-sp-recovery-upload]'));
  assert.ok(await until(() => idb.map.size === 0), 'bản của bài đã nộp được dọn');
  assert.ok(await until(() => m.toasts.length > 0));
  const msg = m.toasts.map((t) => t.m).join(' ');
  assert.match(msg, /đã nộp/);
  assert.doesNotMatch(msg, /kiểm tra Nhịp còn mở/);
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-3 + phong-video-10: hộp "Làm lại câu này?"
// ---------------------------------------------------------------------------------------------
test('phong-speaking-3: hộp Làm lại ghi số câu; trả lời khi câu đó đã xong thì KHÔNG huỷ câu sau', async () => {
  const gate = deferred();
  const swRec = fakeSwRecorder({ recordGate: (n) => (n === 1 ? gate.promise : null) });
  const m = mountSpeaking({
    exam: packExam([packItem(1), packItem(2, { prep_s: 30 })]), swRec, timeoutShim: (ms) => ms,
  });
  const ask = deferred();
  m.TA.ui.confirm = async (o) => { m.confirms.push(o); return ask.promise; };
  await begin(m);
  assert.ok(await until(() => swRec.calls >= 1));
  const click = m.ctx.handlers['click [data-sw-sp-redo-current]']();
  await sleep(10);
  assert.match(m.confirms[0].title, /câu 1/i, 'hộp ghi rõ số câu');
  gate.resolve();
  assert.ok(await until(() => /Câu 2 \/ 11/.test(m.el('[data-sw-sp-heading]').textContent)), 'đã sang câu 2');
  ask.resolve(true);
  await click;
  await sleep(60);
  assert.doesNotMatch(m.stage.innerHTML, /Đã tạm dừng/, 'câu 2 không bị huỷ nhầm');
  assert.ok(m.toasts.some((t) => /câu 1/i.test(t.m)), 'báo câu 1 đã xong, không làm lại được trong lượt này');
  m.ctx.runCleanups();
});

test('phong-speaking-3: trả lời đúng lúc câu còn chạy thì huỷ đúng câu đó', async () => {
  const swRec = fakeSwRecorder({ recordGate: (n) => (n === 1 ? new Promise(() => {}) : null) });
  const m = mountSpeaking({ exam: packExam([packItem(1), packItem(2)]), swRec, timeoutShim: (ms) => ms });
  await begin(m);
  assert.ok(await until(() => swRec.calls >= 1));
  await m.ctx.handlers['click [data-sw-sp-redo-current]']();
  assert.ok(await until(() => /Đã tạm dừng ở câu 1/.test(m.stage.innerHTML)));
  assert.equal(m.el('[data-sw-sp-redo-current]').hidden, true, 'màn Tạm dừng ẩn nút Làm lại câu này');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-4: màn hướng dẫn
// ---------------------------------------------------------------------------------------------
test('phong-speaking-4: ở màn hướng dẫn nút Làm lại câu này ẩn và bấm cũng không bỏ qua hướng dẫn', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam: packExam([packItem(1), packItem(2, { task: 'read_aloud', reference_text: 'Hi' })]), query: {}, swRec, timeoutShim: (ms) => ms,
  });
  await begin(m);
  assert.ok(await until(() => /sw-directions/.test(m.stage.innerHTML)), 'màn hướng dẫn');
  assert.equal(m.el('[data-sw-sp-redo-current]').hidden, true);
  await m.ctx.handlers['click [data-sw-sp-redo-current]']();
  assert.equal(m.confirms.length, 0, 'không mở hộp hỏi');
  assert.match(m.stage.innerHTML, /sw-directions/, 'vẫn ở màn hướng dẫn');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-8: thanh trên ở màn chưa tải lên được
// ---------------------------------------------------------------------------------------------
test('phong-speaking-8: màn chưa tải lên được thì thanh trên ghi "Chưa tải lên được" và "Mic đã tắt"', async () => {
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    if (/\/items\//.test(p)) { const e = new Error('Tệp hỏng'); e.status = 422; throw e; }
    return {};
  };
  const m = mountSpeaking({ exam: packExam([packItem(1)]), swRec: fakeSwRecorder(), post });
  await begin(m);
  assert.ok(await until(() => /data-sw-sp-retry-upload/.test(m.stage.innerHTML)));
  assert.doesNotMatch(m.el('[data-sw-sp-sub]').textContent, /Đang lưu/);
  assert.match(m.el('[data-sw-sp-phase]').textContent, /Chưa tải lên/);
  assert.equal(m.el('[data-sw-sp-mic-label]').textContent, 'Mic đã tắt');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-video-5: nút tắt tiếng
// ---------------------------------------------------------------------------------------------
test('phong-video-5: muteClickAction chọn đúng việc cho từng lúc', () => {
  const env = loadSw(['js/features/sw-speaking-practice.js']);
  const f = env.TA.swSpeaking.muteClickAction;
  assert.equal(typeof f, 'function');
  assert.equal(f({ phase: 'prompt', task: 'describe_picture', q: 3, muteVisualTasks: true, userMuted: false }), 'unmute-visual');
  assert.equal(f({ phase: 'prep', task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: false }), 'blocked');
  assert.equal(f({ phase: 'response', task: 'describe_picture', q: 3, muteVisualTasks: true, userMuted: false }), 'blocked');
  assert.equal(f({ phase: 'prompt', task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: false }), 'toggle');
  assert.equal(f({ phase: 'prompt', task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: true }), 'toggle');
  assert.equal(f({ phase: 'prompt', task: 'describe_picture', q: 3, muteVisualTasks: false, userMuted: false }), 'toggle');
});

test('phong-video-5: bấm "Đang tắt tiếng" ở câu 3 thì bật tiếng thật và không tắt tiếng câu sau', async () => {
  const m = mountSpeaking({
    exam: videoExam([videoItem(3, [5, 10]), videoItem(5, [20, 25])]), query: { preview: '1', directions: '0' }, swRec: fakeSwRecorder(),
    timeoutShim: (ms) => (ms >= 10000 ? ms : Math.min(ms, 5)),
  });
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.video.count('seeked') > 0));
  m.video.fire('seeked');
  assert.ok(await until(() => m.video.count('timeupdate') > 0), 'đang phát câu 3');
  assert.equal(m.video.muted, true, 'câu 3 tự tắt tiếng');
  m.ctx.handlers['click [data-sw-sp-mute-toggle]']();
  assert.equal(m.video.muted, false, 'bấm thì bật tiếng thật');
  assert.equal(m.el('[data-sw-sp-mute-toggle]').querySelector('[data-sw-sp-mute-label]').textContent, 'Tắt tiếng');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-video-11: video bị dừng từ ngoài
// ---------------------------------------------------------------------------------------------
test('phong-video-11: video bị dừng từ ngoài thì tự phát tiếp một lần; dừng lần nữa thì báo "Video đang dừng" kèm nút Tiếp tục', async () => {
  const m = mountSpeaking({
    exam: videoExam([videoItem(3, [5, 10])]), query: { preview: '1', directions: '0' }, swRec: fakeSwRecorder(),
    timeoutShim: (ms) => (ms >= 10000 ? ms : Math.min(ms, 5)),
  });
  let plays = 0;
  m.video.play = () => { plays += 1; return Promise.resolve(); };
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.video.count('seeked') > 0));
  m.video.fire('seeked');
  assert.ok(await until(() => plays >= 1 && m.video.count('pause') > 0), 'đang phát và theo dõi sự kiện dừng');
  const before = plays;
  m.video.paused = true;
  m.video.fire('pause');
  assert.ok(await until(() => plays === before + 1), 'tự phát tiếp lần đầu');
  const note = m.el('[data-sw-sp-note]');
  assert.doesNotMatch(note.innerHTML, /Video đang dừng/);
  m.video.fire('pause');
  assert.ok(await until(() => /Video đang dừng/.test(note.innerHTML)), 'dừng lần hai thì báo');
  assert.match(note.innerHTML, /data-sw-sp-video-resume/);
  assert.equal(note.hidden, false);
  const again = plays;
  m.video.paused = false;
  m.ctx.handlers['click [data-sw-sp-video-resume]']();
  assert.equal(plays, again + 1, 'nút Tiếp tục phát lại');
  m.ctx.runCleanups();
});

test('phong-video-11: video bị phát lại trong lúc trả lời thì bị dừng ngay', async () => {
  const swRec = fakeSwRecorder({ recordGate: () => new Promise(() => {}) });
  const m = mountSpeaking({
    exam: videoExam([videoItem(3, [5, 10])]), query: { directions: '0' }, swRec,
    timeoutShim: (ms) => (ms >= 10000 ? ms : Math.min(ms, 5)),
  });
  await (async () => {
    assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
    m.ctx.handlers['click [data-sw-sp-init-mic]']();
    assert.ok(await until(() => /Mic đã sẵn sàng/.test(m.stage.innerHTML)));
  })();
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.video.count('seeked') > 0));
  m.video.fire('seeked');
  assert.ok(await until(() => m.video.count('timeupdate') > 0));
  m.video.currentTime = 10;
  m.video.fire('timeupdate');
  assert.ok(await until(() => swRec.calls >= 1), 'đang trả lời');
  let paused = 0;
  m.video.pause = () => { paused += 1; };
  m.video.fire('play');
  assert.ok(paused >= 1, 'bị phát lại trong lúc trả lời thì dừng lại');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-video-12: mốc nằm sau cuối video
// ---------------------------------------------------------------------------------------------
test('phong-video-12: marksBeyondEnd tìm đúng mốc vượt cuối video', () => {
  const env = loadSw(['js/features/sw-speaking-practice.js']);
  const f = env.TA.swSpeakingPractice.marksBeyondEnd;
  assert.equal(typeof f, 'function');
  assert.equal(f({ q: 11, play: [[900, 910]] }, 868), true);
  assert.equal(f({ q: 11, play: [[800, 870]] }, 868), false, 'chỉ phần cuối vượt thì video tự dừng, vẫn cho làm');
  assert.equal(f({ q: 11, play: [[800, 810]], prep_video_start: 900 }, 868), true);
  assert.equal(f({ q: 11, play: [[800, 810]], reading_video_start: 900 }, 868), true);
  assert.equal(f({ q: 11, play: [[900, 910]] }, NaN), false, 'chưa biết độ dài thì không chặn');
});

test('phong-video-12: chọn câu có mốc sau cuối video thì không bắt đầu, nói rõ lý do kèm đường dẫn trang đánh dấu', async () => {
  const posts = [];
  const m = mountSpeaking({
    exam: videoExam([videoItem(11, [900, 910])]), swRec: fakeSwRecorder(),
    post: async (p) => { posts.push(p); return { session_id: 's1' }; },
  });
  m.video.duration = 868;
  await begin(m);
  assert.ok(await until(() => /sau khi video đã hết|sau cuối video/.test(m.stage.innerHTML)), 'có lời báo');
  assert.match(m.stage.innerHTML, /#\/sw\/marker\/de-thu\?q=11/);
  assert.match(m.stage.innerHTML, /Câu 11/);
  assert.equal(posts.length, 0, 'chưa tạo phiên');
  assert.match(m.stage.innerHTML, /data-sw-sp-begin/, 'vẫn ở màn bắt đầu, chọn câu khác được');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// giao-dien-5: lỗi tải đề
// ---------------------------------------------------------------------------------------------
test('giao-dien-5: tải đề lỗi có nút Thử lại; bấm thì tải lại được', async () => {
  let fail = true;
  const exam = packExam([packItem(1)]);
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam, swRec,
    get: async (p) => {
      if (p === '/exam' && fail) { const e = new Error('Không tìm thấy đề'); e.status = 404; e.code = 'http_404'; throw e; }
      return undefined;
    },
  });
  assert.ok(await until(() => /Không tải được đề Speaking/.test(m.stage.innerHTML)));
  assert.match(m.stage.innerHTML, /data-sw-sp-reload/);
  fail = false;
  m.ctx.handlers['click [data-sw-sp-reload]']();
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)), 'tải lại được');
  m.ctx.runCleanups();
});

test('giao-dien-5: bộ máy đang khởi động thì trang chờ và tự tải đề khi bộ máy sẵn sàng', async () => {
  let starting = true;
  let asked = 0;
  const m = mountSpeaking({
    exam: packExam([packItem(1)]), swRec: fakeSwRecorder(),
    get: async (p) => {
      if (p === '/exam' && starting) { const e = new Error('Bộ máy Nói & Viết không trả lời.'); e.status = 503; e.code = 'starting'; throw e; }
      return undefined;
    },
  });
  m.TA.sw.status = async () => { asked += 1; return { state: starting ? 'starting' : 'ready' }; };
  assert.ok(await until(() => asked >= 2), 'hỏi trạng thái đều đặn');
  assert.match(m.stage.innerHTML, /khởi động/);
  assert.doesNotMatch(m.stage.innerHTML, /data-sw-sp-begin/);
  starting = false;
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)), 'tự tải đề khi sẵn sàng');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-video-8: Nhịp tắt giữa bài
// ---------------------------------------------------------------------------------------------
test('phong-video-8: Nhịp tắt giữa bài video: nói đúng lý do, tự tải bản ghi lên khi Nhịp chạy lại, cho làm tiếp từ câu bị dừng', async () => {
  const idb = fakeIndexedDB();
  let down = false;
  const uploaded = [];
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    const mm = /\/items\/(\d+)$/.exec(p);
    if (mm) {
      if (down) { const e = new Error('Mất kết nối tới bộ máy'); e.status = 0; throw e; }
      uploaded.push(Number(mm[1]));
    }
    return {};
  };
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam: videoExam([videoItem(3, [5, 10]), videoItem(11, [20, 25])]), query: { directions: '0' }, swRec, post, globals: { indexedDB: idb.api },
    get: async (p) => {
      if (p === '/sessions/s1') return { id: 's1', completed_at: null, items: [{ q: 3, has_audio: uploaded.includes(3) }, { q: 11, has_audio: uploaded.includes(11) }] };
      return undefined;
    },
  });
  m.TA.sw.status = async () => { if (down) throw new Error('tắt'); return { state: 'ready' }; };
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Mic đã sẵn sàng/.test(m.stage.innerHTML)));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  // Câu 3: tua, phát, hết đoạn, ghi âm; ngay sau đó Nhịp tắt
  assert.ok(await until(() => m.video.count('seeked') > 0));
  m.video.fire('seeked');
  assert.ok(await until(() => m.video.count('timeupdate') > 0));
  down = true;
  m.video.currentTime = 10;
  m.video.fire('timeupdate');
  // Sang câu 11: video không tua được vì Nhịp tắt
  assert.ok(await until(() => m.video.count('seeked') > 0 && swRec.calls >= 1), 'câu 3 đã ghi, câu 11 đang tua');
  m.video.fire('error');
  assert.ok(await until(() => /data-sw-sp-wait-engine/.test(m.stage.innerHTML)), 'màn chờ Nhịp chạy lại');
  assert.match(m.stage.innerHTML, /Nhịp/);
  assert.doesNotMatch(m.stage.innerHTML, /Kiểm tra tệp video/, 'không đổ lỗi cho tệp video');
  assert.equal(idb.map.size, 1, 'bản ghi câu 3 vẫn được giữ');
  assert.equal(m.ctx.guardFn() != null, true, 'còn bản ghi chưa lên máy thì rời phòng phải hỏi');
  down = false;
  assert.ok(await until(() => uploaded.includes(3)), 'Nhịp chạy lại thì tự tải bản ghi lên');
  assert.ok(await until(() => /data-sw-sp-continue/.test(m.stage.innerHTML)), 'mời làm tiếp');
  assert.match(m.stage.innerHTML, /câu 11/);
  assert.ok(await until(() => idb.map.size === 0), 'tải lên xong thì xoá bản lưu tạm');
  // Làm tiếp: video được nạp lại rồi chạy câu 11
  m.stage.querySelector('[data-sw-sp-continue]').fire('click');
  await sleep(30);
  m.video.fire('loadedmetadata');
  // video giả đã đứng sẵn ở giây 20 (lần tua bị ngắt), nên không cần tua lại: chờ chạy đoạn câu 11
  assert.ok(await until(() => m.video.count('timeupdate') > 0), 'chạy lại đoạn câu 11');
  m.video.currentTime = 25;
  m.video.fire('timeupdate');
  assert.ok(await until(() => m.navs.includes('/sw/review/s1')), 'xong thì nộp và sang màn xem lại');
  assert.deepEqual(uploaded.sort((a, b) => a - b), [3, 11]);
});

test('phong-video-8: bài không còn làm tiếp được (đã nộp ở nơi khác) thì nói bản ghi còn ở "Bài đã làm" và không mời làm tiếp', async () => {
  let down = false;
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    if (/\/items\//.test(p) && down) { const e = new Error('Mất kết nối'); e.status = 0; throw e; }
    return {};
  };
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam: videoExam([videoItem(3, [5, 10]), videoItem(11, [20, 25])]), query: { directions: '0' }, swRec, post,
    get: async (p) => {
      if (p === '/sessions/s1') return { id: 's1', completed_at: '2026-12-25', items: [] };
      return undefined;
    },
  });
  m.TA.sw.status = async () => { if (down) throw new Error('tắt'); return { state: 'ready' }; };
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Mic đã sẵn sàng/.test(m.stage.innerHTML)));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.video.count('seeked') > 0));
  m.video.fire('seeked');
  assert.ok(await until(() => m.video.count('timeupdate') > 0));
  down = true;
  m.video.currentTime = 10;
  m.video.fire('timeupdate');
  assert.ok(await until(() => m.video.count('seeked') > 0 && swRec.calls >= 1));
  m.video.fire('error');
  assert.ok(await until(() => /data-sw-sp-wait-engine/.test(m.stage.innerHTML)));
  down = false;
  assert.ok(await until(() => /Bài đã làm/.test(m.stage.innerHTML) && !/data-sw-sp-wait-engine/.test(m.stage.innerHTML)), 'nói chỗ bản ghi còn lại');
  assert.match(m.stage.innerHTML, /đã nộp/);
  assert.doesNotMatch(m.stage.innerHTML, /data-sw-sp-continue/);
  m.ctx.runCleanups();
});
