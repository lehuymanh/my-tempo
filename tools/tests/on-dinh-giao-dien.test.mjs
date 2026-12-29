/**
 * Ổn định giao diện (rà soát dọn mã chết, 2026-12-10): các luồng bất đồng bộ trên trang không được kẹt,
 * rò mic, hay mất bản ghi khi người học rời trang giữa chừng.
 *   1. Phòng luyện Speaking: màn "N câu chưa tải lên được" vẫn chặn rời trang / đóng tab (bản ghi chỉ còn trong trang).
 *   2. Chép chính tả, Đọc theo: rời trang trong lúc trình duyệt hỏi quyền mic thì tắt mic, không tạo MediaRecorder mồ côi;
 *      bấm đúp "Ghi âm" chỉ xin mic một lần; bản ghi đang phát lại dừng khi rời trang.
 *   3. Phòng luyện Speaking: bấm đúp "Cho phép & kiểm tra mic" chỉ mở một Recorder; init() hỏng thì đóng Recorder.
 *   4. Khối chấm điểm: onDone (tải lại bài) lỗi thì báo lỗi, không im lặng.
 *   5. Phòng luyện Speaking video: tua video lỗi / không phản hồi thì báo lỗi; "Làm lại câu này" huỷ được lúc đang tua.
 *   6. Đánh mốc video: rời trang khi đang vẽ khung che thì gỡ trình nghe phím Esc (capture) khỏi document.
 * Chạy trong vm với DOM giả tối thiểu (không cần trình duyệt).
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

/** Recorder giả cho phòng luyện Speaking (TA.swRecorder). */
function fakeSwRecorder({ init } = {}) {
  const recs = [];
  class Recorder {
    constructor() { this.closed = false; this.ctx = {}; recs.push(this); }
    init() { return init ? init(this) : Promise.resolve(); }
    onTick() { return () => {}; }
    setMic() {}
    async resume() {}
    close() { this.closed = true; }
    async recordWindow() { return { samples: new Float32Array(1600), diag: { shortfall_s: null } }; }
  }
  return {
    recs,
    api: {
      Recorder, TARGET_RATE: 16000,
      micCheckVerdict: () => 'ok', beep: async () => {}, countCaptureGlitches: () => 0,
      encodeWav: () => new Blob([]), pageDiagnostics: () => ({ hiddenMs: 0, longTaskMs: 0 }),
    },
  };
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const PACK_EXAM = {
  kind: 'pack', title: 'Đề thử',
  data: { items: [{ q: 11, task: 'express_opinion', prep_s: 1, resp_s: 1, question_text: 'Do you agree?' }] },
};
const VIDEO_EXAM = {
  kind: 'video', title: 'Đề video thử',
  data: { items: [{ q: 1, task: 'read_aloud', play: [[5, 10]], prep_s: 0, resp_s: 1 }] },
};
const CFG = { structure: { info_reading_s: 45, repeated_question: 10 }, recording: { grace_s: 0 } };

function mountSpeaking({ exam, query, post, swRec, timeoutShim }) {
  const env = loadSw(['js/features/sw-speaking-practice.js'], { timeoutShim });
  const { TA } = env;
  TA.swRecorder = swRec.api;
  TA.sw.api.get = async (p) => (p === '/exam' ? exam : p === '/config' ? CFG : null);
  TA.sw.api.post = post || (async () => ({}));
  const page = TA.registry.pages().find((p) => p.id === 'sw-speaking-practice');
  const ctx = fakePageCtx({ id: 'de-thu' }, query);
  const root = fakeEl('root');
  page.mount(root, ctx);
  return { ...env, page, ctx, root, stage: root.querySelector('[data-sw-sp-stage]'), video: root.querySelector('[data-sw-sp-video]') };
}

// ============================================================================
// 1. Speaking: câu chưa tải lên vẫn được bảo vệ khỏi rời trang / đóng tab
// ============================================================================

test('1. Speaking: màn "câu chưa tải lên được" vẫn chặn rời trang và đóng tab; tải lại đủ thì thôi chặn', async () => {
  const swRec = fakeSwRecorder();
  let failUpload = true;
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    if (/\/items\//.test(p)) {
      if (failUpload) { const e = new Error('Bộ máy chưa nhận bản ghi'); e.status = 400; throw e; }
      return {};
    }
    return {};
  };
  const m = mountSpeaking({ exam: PACK_EXAM, query: { speed: '1000', directions: '0' }, post, swRec, timeoutShim: (ms) => Math.min(ms, 5) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => /chưa tải lên được/.test(m.stage.innerHTML)), 'tới màn "câu chưa tải lên được"');

  assert.ok(m.ctx.guardFn(), 'Thoát / chuyển trang phải hỏi lại: bản ghi chỉ còn trong trang');
  let prevented = false;
  for (const fn of m.winListeners.beforeunload || []) fn({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'đóng / tải lại tab phải hỏi lại');

  failUpload = false;
  m.stage.querySelector('[data-sw-sp-retry-upload]').fire('click');
  assert.ok(await until(() => m.ctx.guardFn() == null), 'tải lại đủ và nộp xong thì thôi chặn');
});

// ============================================================================
// 3. Speaking: initMic không mở hai Recorder, init() hỏng thì đóng Recorder
// ============================================================================

test('3. Speaking: bấm đúp "Cho phép & kiểm tra mic" lúc chờ quyền chỉ mở một Recorder', async () => {
  const gate = deferred();
  const swRec = fakeSwRecorder({ init: () => gate.promise });
  const m = mountSpeaking({ exam: PACK_EXAM, query: {}, swRec, timeoutShim: (ms) => Math.min(ms, 5) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  const click = m.ctx.handlers['click [data-sw-sp-init-mic]'];
  click();
  click();
  await tick();
  assert.equal(swRec.recs.length, 1, 'lần bấm thứ hai trong lúc chờ quyền mic không tạo Recorder thứ hai');
  gate.resolve();
  assert.ok(await until(() => /Mic đã sẵn sàng/.test(m.stage.innerHTML)));
  assert.equal(swRec.recs[0].closed, false);
  click();
  assert.ok(await until(() => swRec.recs.length === 2), 'bấm "Thử lại mic" sau khi xong vẫn mở lại được');
  assert.equal(swRec.recs[0].closed, true, 'Recorder cũ được đóng khi thử lại');
});

test('3. Speaking: Recorder.init() lỗi sau khi đã xin mic thì đóng Recorder (không để mic sống)', async () => {
  const swRec = fakeSwRecorder({ init: async () => { throw new Error('Không nạp được AudioWorklet'); } });
  const m = mountSpeaking({ exam: PACK_EXAM, query: {}, swRec });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Không nạp được AudioWorklet/.test(m.stage.innerHTML)), 'báo lỗi mic');
  assert.equal(swRec.recs.length, 1);
  assert.equal(swRec.recs[0].closed, true, 'Recorder hỏng được đóng (tắt luồng mic đã mở)');
});

// ============================================================================
// 5. Speaking video: tua lỗi / không phản hồi thì báo lỗi; huỷ được lúc đang tua
// ============================================================================

test('5. Speaking video: video lỗi trong lúc tua thì báo lỗi cho người học thay vì treo mãi', async () => {
  const swRec = fakeSwRecorder();
  // Hẹn giờ ≥ 10 giây (giới hạn chờ tua) giữ nguyên: lỗi phải đến từ sự kiện 'error', không phải hết giờ
  const m = mountSpeaking({ exam: VIDEO_EXAM, query: { preview: '1', speed: '1000' }, swRec, timeoutShim: (ms) => (ms >= 10000 ? ms : Math.min(ms, 5)) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.video.count('seeked') > 0), 'đang chờ tua video');
  m.video.fire('error');
  assert.ok(await until(() => /Không tiếp tục được phiên Speaking/.test(m.stage.innerHTML)), 'hiện lỗi thay vì treo');
  assert.equal(m.video.count('seeked'), 0, 'gỡ trình nghe seeked');
});

test('5. Speaking video: video không phản hồi khi tua thì hết giờ chờ và báo lỗi', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({ exam: VIDEO_EXAM, query: { preview: '1', speed: '1000' }, swRec, timeoutShim: (ms) => Math.min(ms, 5) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => /Không tiếp tục được phiên Speaking/.test(m.stage.innerHTML)), 'hết giờ chờ tua thì báo lỗi');
});

test('5. Speaking video: "Làm lại câu này" huỷ được lúc video đang tua', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({ exam: VIDEO_EXAM, query: { preview: '1', speed: '1000' }, swRec, timeoutShim: (ms) => (ms >= 10000 ? ms : Math.min(ms, 5)) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.video.count('seeked') > 0), 'đang chờ tua video');
  m.ctx.handlers['click [data-sw-sp-redo-current]']();
  assert.ok(await until(() => /Đã tạm dừng ở câu 1/.test(m.stage.innerHTML)), 'huỷ câu đang tua, hiện màn làm lại');
  m.ctx.runCleanups();
});

// ============================================================================
// 4. Khối chấm điểm: onDone lỗi thì báo lỗi
// ============================================================================

test('4. Khối chấm: "Kiểm tra lại điểm" khi bộ máy tắt thì báo lỗi, không im lặng hay bỏ lửng promise', async () => {
  const { TA, toasts } = loadSw(['js/features/sw-grade.js']);
  TA.sw.api.get = async () => { throw new Error('offline'); };
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const container = fakeEl('grade');
    TA.swGrade.mountGradeBlock(container, {
      kind: 'speaking', sessionId: 's1', ctx: { cleanup() {} },
      onDone: () => Promise.reject(new Error('Không kết nối được bộ máy Nói & Viết')),
    });
    container.querySelector('[data-sw-grade-refresh]').fire('click');
    await new Promise((r) => realSetTimeout(r, 20));
    const err = toasts.find((t) => t.o && t.o.type === 'error');
    assert.ok(err, 'có thông báo lỗi');
    assert.match(err.m, /Không kết nối được bộ máy Nói & Viết/);
    assert.equal(unhandled.length, 0, 'không có promise bị từ chối mà không ai xử lý');
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

// ============================================================================
// 6. Đánh mốc video: rời trang khi đang vẽ khung che thì gỡ Esc
// ============================================================================

test('6. Đánh mốc video: rời trang khi đang vẽ khung che thì gỡ trình nghe Esc khỏi document', async () => {
  const { TA, win } = loadSw(['js/domain/sw-marker.js', 'js/features/sw-marker.js']);
  TA.sw.api.get = async () => { throw new Error('offline'); };
  const page = TA.registry.pages().find((p) => p.id === 'sw-marker');
  const ctx = fakePageCtx({ id: 'de-video' }, {});
  const root = fakeEl('root');
  page.mount(root, ctx);
  await tick();
  const before = win.document.count('keydown');
  ctx.handlers['click [data-mk-mask-draw-btn]']();
  assert.equal(win.document.count('keydown'), before + 1, 'đang vẽ: có trình nghe Esc');
  ctx.handlers['click [data-mk-mask-draw-btn]']();
  assert.equal(win.document.count('keydown'), before + 1, 'bấm vẽ lần nữa không chồng thêm trình nghe');
  ctx.runCleanups();
  assert.equal(win.document.count('keydown'), 0, 'rời trang: không còn trình nghe phím nào trên document');
});

// ============================================================================
// 2. Chép chính tả, Đọc theo: xin mic an toàn
// ============================================================================

const DICT_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dictation-engine.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js',
];

function loadDictation() {
  const mic = { calls: 0, pending: [], recorders: [], audios: [] };
  class MediaRecorder {
    constructor(stream) { this.stream = stream; this.state = 'inactive'; mic.recorders.push(this); }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
  }
  class Audio {
    constructor(src) { this.src = src; this.paused = true; mic.audios.push(this); }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
  }
  const window = { addEventListener() {}, TA_CONTENT: null };
  const vmctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {}, Float32Array,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' },
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
    navigator: {
      mediaDevices: {
        getUserMedia() { mic.calls += 1; const d = deferred(); mic.pending.push(d); return d.promise; },
      },
    },
    MediaRecorder, Audio,
  });
  for (const f of DICT_FILES) vm.runInContext(read(f), vmctx, { filename: f });
  const T = window.TA;
  T.ui = { toast() {}, announce() {}, canSpeak: () => true, confirm: async () => true };
  const st = T.store.defaults();
  T.store.get = () => st;
  T.store.update = (fn) => fn(st);
  const rec = T.dictations.add(st, { title: 'Bài đọc theo', source: { kind: 'tts' }, media: { kind: 'tts', tts: true },
    segments: [{ text: 'The shipment was delayed by two days.' }] });
  T.dictationPage.run = { id: rec.id, phase: 'done', recordings: {}, recording: null, shadow: true, first: { 0: true }, speed: 1 };
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const handlers = {};
  const ctx = {
    params: { id: rec.id }, query: { i: '0' }, get state() { return st; },
    on(ev, sel, fn) { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, rerender() {}, navigate() {}, setQuery() {},
  };
  page.mount({ querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} }, ctx);
  return { T, page, handlers, mic };
}

const track = () => { const t = { stopped: false, stop() { t.stopped = true; } }; return t; };

test('2. Đọc theo: rời trang trong lúc trình duyệt hỏi quyền mic thì tắt mic, không tạo MediaRecorder, không lỗi', async () => {
  const { page, handlers, mic } = loadDictation();
  const press = handlers['click [data-shadow-rec]'];
  const p1 = press({}, { dataset: { shadowRec: '0' } });
  const p2 = press({}, { dataset: { shadowRec: '0' } });
  assert.equal(mic.calls, 1, 'bấm đúp "Ghi âm" chỉ xin mic một lần');
  page.unmount();   // rời trang khi hộp hỏi quyền mic còn mở (lượt đã xong nên run = null)
  const t = track();
  mic.pending[0].resolve({ getTracks: () => [t] });
  const res = await Promise.allSettled([p1, p2]);
  assert.deepEqual(res.map((r) => r.status), ['fulfilled', 'fulfilled'], 'không ném lỗi run.recording');
  assert.equal(mic.recorders.length, 0, 'không tạo MediaRecorder mồ côi');
  assert.equal(t.stopped, true, 'tắt luồng mic vừa được cấp');
});

test('2. Đọc theo: vẫn ghi âm bình thường khi còn ở trang; bản ghi đang phát lại dừng khi rời trang', async () => {
  const { T, page, handlers, mic } = loadDictation();
  const p = handlers['click [data-shadow-rec]']({}, { dataset: { shadowRec: '0' } });
  const t = track();
  mic.pending[0].resolve({ getTracks: () => [t] });
  await p;
  assert.equal(mic.recorders.length, 1);
  assert.equal(mic.recorders[0].state, 'recording');
  assert.equal(T.dictationPage.run.recording, 0);

  T.dictationPage.run.recordings[0] = 'blob:ban-ghi';
  handlers['click [data-shadow-listen]']({}, { dataset: { shadowListen: '0' } });
  assert.equal(mic.audios.length, 1);
  assert.equal(mic.audios[0].paused, false);
  page.unmount();
  assert.equal(mic.recorders[0].state, 'inactive', 'rời trang dừng ghi');
  assert.equal(t.stopped, true, 'rời trang tắt mic');
  assert.equal(mic.audios[0].paused, true, 'rời trang dừng bản ghi đang phát lại');
});

// ============================================================================
// 7. Đợt kiểm thử sâu 29/12/2026 (D-luyen-noi.md): rút mic lúc kiểm, tiêu điểm sau khi kiểm, máy khựng nhẹ giữa lượt thi
// ============================================================================

test('D-03: mic bị rút trong lúc kiểm tra thì báo mic bị ngắt và không mở nút Bắt đầu', async () => {
  const swRec = fakeSwRecorder({ init: async (r) => { r.ready = async () => 'mic_ended'; } });
  const m = mountSpeaking({ exam: PACK_EXAM, query: {}, swRec, timeoutShim: (ms) => Math.min(ms, 5) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Mic đã bị ngắt/.test(m.stage.innerHTML)), 'nói rõ mic bị ngắt');
  assert.doesNotMatch(m.stage.innerHTML, /Mic đã sẵn sàng/);
  assert.match(m.stage.innerHTML, /data-sw-sp-begin disabled/);
  assert.equal(swRec.recs[0].closed, true);
});

test('D-12: nhãn mic ở thanh trên nói đúng kết quả vừa kiểm, không ghi "Mic sẵn sàng" khi mic chưa nghe được', async () => {
  const swRec = fakeSwRecorder();
  swRec.api.micLevelCheck = () => ({ state: 'quiet' });
  const m = mountSpeaking({ exam: PACK_EXAM, query: {}, swRec, timeoutShim: (ms) => Math.min(ms, 5) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Mic không nghe thấy tiếng/.test(m.stage.innerHTML)));
  assert.equal(m.root.querySelector('[data-sw-sp-mic-label]').textContent, 'Mic không nghe thấy tiếng');
});

test('D-10: kiểm mic xong thì tiêu điểm vào nút Bắt đầu, không rơi về đầu trang', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({ exam: PACK_EXAM, query: {}, swRec, timeoutShim: (ms) => Math.min(ms, 5) });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  let vao = 0;
  m.stage.querySelector('[data-sw-sp-begin]').focus = () => { vao += 1; };
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Mic đã sẵn sàng/.test(m.stage.innerHTML)));
  assert.equal(vao, 1);
});

for (const [thieu, dung] of [[0.35, false], [1.4, true]]) {
  test(`D-08: máy khựng làm thiếu ${thieu} giây tiếng thì ${dung ? 'dừng hỏi làm lại' : 'không ngắt lượt thi, câu vẫn được nộp'}`, async () => {
    const swRec = fakeSwRecorder();
    swRec.api.isSilent = () => false;
    swRec.api.Recorder.prototype.recordWindow = async () => ({ samples: new Float32Array(16000), diag: { shortfall_s: thieu } });
    const nop = [];
    const post = async (p) => { nop.push(p); return p === '/sessions' ? { session_id: 's1' } : {}; };
    const m = mountSpeaking({ exam: PACK_EXAM, query: { directions: '0' }, post, swRec, timeoutShim: (ms) => Math.min(ms, 5) });
    await until(() => /Bắt đầu/.test(m.stage.innerHTML));
    m.ctx.handlers['click [data-sw-sp-begin]']();
    const hoi = await until(() => /Làm lại câu này/.test(m.stage.innerHTML), 2500);
    assert.equal(hoi, dung);
    if (!dung) assert.ok(await until(() => nop.some((p) => /submit|finish/.test(p))), `đã nộp: ${nop.join(' ')}`);
    m.ctx.runCleanups();
  });
}
