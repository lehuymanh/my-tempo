/**
 * Lỗi do kiểm thử khám phá theo vai (persona) tìm ra ở phòng luyện Speaking, 2026-12-10:
 *   W4-S1. AudioContext bị tạm dừng (tai nghe Bluetooth ngủ / đổi thiết bị) giữa RESPONSE TIME: bộ ghi thử chạy lại;
 *          không chạy lại được thì kết thúc lượt ghi, báo người học và cho làm lại câu (không treo "Đang thu âm").
 *   W4-S2. Mic ngắt giữa lúc trả lời (track 'ended') hoặc bản ghi hoàn toàn không có tiếng: báo và cho làm lại,
 *          lần ghi sau mở lại mic; không lưu im lặng như một câu trả lời bình thường.
 *   W3-S2. Nộp bài (POST finish) hoặc tạo phiên (POST /sessions) lỗi: tắt mic, cho thử nộp lại / thử lại.
 *   W3-S6. "Bỏ chọn hết" / "Chọn cả 11 câu" không đóng khung chọn câu đang mở.
 *   W3-S8. Rời phòng luyện khi chưa ghi câu nào: xoá phiên rỗng thay vì để "Đang làm 0/11" trong Bài đã làm.
 *   W2-S2. Màn xem lại bài chưa có bản ghi nào không mời chấm điểm.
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

function fakeEl(name = 'el') {
  const listeners = {};
  const kids = new Map();
  const attrs = {};
  return {
    name, hidden: false, innerHTML: '', textContent: '', title: '', className: '', value: '', checked: false, disabled: false,
    style: {}, dataset: {}, offsetLeft: 0, offsetTop: 0, isConnected: true, open: false,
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
  win.TA.ui = { toast: (m, o) => toasts.push({ m, o }), confirm: async () => true, announce() {} };
  win.TA.router = { navigate(p) { navs.push(p); } };
  return { TA: win.TA, win, winListeners, toasts, navs };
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

// ============================================================================
// Bộ ghi thật (TA.swRecorder.Recorder) trên AudioContext / mic giả
// ============================================================================

function fakeAudioGlobals() {
  const ctxs = [];
  const nodes = [];
  const tracks = [];
  class FakeTrack {
    constructor() { this.readyState = 'live'; this.enabled = true; this.l = {}; tracks.push(this); }
    addEventListener(ev, fn) { (this.l[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this.l[ev] = (this.l[ev] || []).filter((f) => f !== fn); }
    stop() { this.readyState = 'ended'; }
    unplug() { this.readyState = 'ended'; for (const f of this.l.ended || []) f({ type: 'ended' }); }
  }
  class FakeCtx {
    constructor(opts) {
      this.sampleRate = (opts && opts.sampleRate) || 48000;
      this.state = 'running';
      this.l = {};
      this.currentTime = 0;
      this.destination = {};
      this.audioWorklet = { addModule: async () => {} };
      this.resumeWorks = true;
      this.resumeCalls = 0;
      ctxs.push(this);
    }
    addEventListener(ev, fn) { (this.l[ev] ||= []).push(fn); }
    removeEventListener(ev, fn) { this.l[ev] = (this.l[ev] || []).filter((f) => f !== fn); }
    setState(s) { this.state = s; for (const f of this.l.statechange || []) f({ type: 'statechange' }); }
    resume() {
      this.resumeCalls += 1;
      if (this.resumeWorks && this.state !== 'closed') return Promise.resolve().then(() => this.setState('running'));
      return new Promise(() => {}); // thiết bị âm thanh không quay lại: lời hứa treo như trên Chrome
    }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createMediaStreamSource() { return { connect: (n) => n }; }
    createGain() { return { gain: { value: 1 }, connect: (n) => n }; }
  }
  class FakeNode {
    constructor() {
      const posted = [];
      this.port = { posted, postMessage: (m) => posted.push(m), onmessage: null };
      nodes.push(this);
    }
    connect(n) { return n; }
    emit(data) { this.port.onmessage({ data }); }
  }
  const globals = {
    AudioContext: FakeCtx,
    AudioWorkletNode: FakeNode,
    URL: Object.assign(Object.create(URL), { createObjectURL: () => 'blob:x', revokeObjectURL() {} }),
  };
  const navigator = {
    userAgent: 'test',
    mediaDevices: { getUserMedia: async () => { const t = new FakeTrack(); return { getAudioTracks: () => [t], getTracks: () => [t] }; } },
  };
  return { globals: { ...globals, navigator }, ctxs, nodes, tracks };
}

async function openRecorder({ timeoutShim } = {}) {
  const audio = fakeAudioGlobals();
  const env = loadSw(['js/features/sw-recorder.js'], { globals: audio.globals, timeoutShim });
  const rec = new env.TA.swRecorder.Recorder({ mode: 'context16k' });
  await rec.init();
  return { ...env, ...audio, rec, ctx: audio.ctxs[0], node: audio.nodes[0], track: audio.tracks[0] };
}

const chunk = (n, v = 0.1) => new Float32Array(n).fill(v);

test('W4-S1: AudioContext tạm dừng giữa lượt ghi mà không chạy lại được thì kết thúc lượt ghi và báo "audio_suspended"', async () => {
  const r = await openRecorder({ timeoutShim: (ms) => Math.min(ms, 20) });
  let settled = null;
  const p = r.rec.recordWindow(1, {}).then((v) => { settled = v; });
  r.node.emit({ type: 'opened', waited: 0, toneSeen: false });
  r.node.emit({ type: 'chunk', data: chunk(4000) });
  r.ctx.resumeWorks = false;
  r.ctx.setState('suspended');
  assert.ok(r.ctx.resumeCalls >= 1, 'bộ ghi thử chạy lại AudioContext ngay khi bị tạm dừng');
  assert.ok(await until(() => settled !== null, 2000), 'lượt ghi không được treo mãi khi AudioContext không chạy lại');
  await p;
  assert.equal(settled.diag.interrupted, 'audio_suspended');
  assert.equal(settled.samples.length, 4000, 'giữ phần đã ghi được');
  assert.ok(r.node.port.posted.some((m) => m.type === 'cancel'), 'báo worklet huỷ lượt ghi');
});

test('W4-S1: AudioContext tạm dừng rồi chạy lại được thì lượt ghi tiếp tục (không ngắt), có ghi lại thời gian bị dừng', async () => {
  const r = await openRecorder({ timeoutShim: (ms) => Math.min(ms, 20) });
  let settled = null;
  r.rec.recordWindow(0.5, {}).then((v) => { settled = v; });
  r.node.emit({ type: 'opened', waited: 0, toneSeen: false });
  r.node.emit({ type: 'chunk', data: chunk(4000) });
  r.ctx.setState('suspended');
  await tick();
  await tick();
  assert.equal(r.ctx.state, 'running', 'bộ ghi tự chạy lại AudioContext');
  await new Promise((res) => realSetTimeout(res, 60));
  assert.equal(settled, null, 'chạy lại được thì không ngắt lượt ghi');
  r.node.emit({ type: 'chunk', data: chunk(4000) });
  r.node.emit({ type: 'done', recorded: 8000 });
  assert.ok(await until(() => settled !== null));
  assert.equal(settled.diag.interrupted, undefined);
  assert.equal(typeof settled.diag.audio_suspended_ms, 'number');
});

test('W4-S2: mic ngắt (track ended) giữa lượt ghi thì kết thúc ngay và báo "mic_ended"; ready() báo mic hỏng', async () => {
  const r = await openRecorder();
  let settled = null;
  r.rec.recordWindow(45, {}).then((v) => { settled = v; });
  r.node.emit({ type: 'opened', waited: 0, toneSeen: false });
  r.node.emit({ type: 'chunk', data: chunk(1600) });
  r.track.unplug();
  assert.ok(await until(() => settled !== null, 500), 'không chờ hết 45 giây im lặng');
  assert.equal(settled.diag.interrupted, 'mic_ended');
  assert.equal(await r.rec.ready(), 'mic_ended', 'ready() cho phòng luyện biết phải mở lại mic');
  // Lượt ghi sau trên mic đã chết kết thúc ngay, không ghi im lặng
  const again = await r.rec.recordWindow(45, {});
  assert.equal(again.diag.interrupted, 'mic_ended');
});

test('W4-S2: isSilent nhận ra bản ghi hoàn toàn không có tiếng, tiếng ồn phòng vẫn là có tiếng', async () => {
  const r = await openRecorder();
  const { isSilent } = r.TA.swRecorder;
  assert.equal(isSilent(new Float32Array(16000)), true);
  const room = new Float32Array(16000).map((_, i) => 0.003 * Math.sin(i));
  assert.equal(isSilent(room), false);
});

// ============================================================================
// Phòng luyện Speaking (sw-speaking-practice.js) với Recorder giả
// ============================================================================

function fakeSwRecorder({ results = [], readyQueue = [], init } = {}) {
  const recs = [];
  class Recorder {
    constructor() { this.closed = false; this.ctx = {}; recs.push(this); }
    init() { return init ? init(this) : Promise.resolve(); }
    onTick() { return () => {} ; }
    setMic() {}
    async resume() {}
    async ready() { return this.closed ? 'closed' : (readyQueue.length ? readyQueue.shift() : ''); }
    close() { this.closed = true; }
    async recordWindow() {
      const next = results.length ? results.shift() : null;
      return next || { samples: chunk(16000, 0.05), diag: { shortfall_s: 0 } };
    }
  }
  return {
    recs,
    api: {
      Recorder, TARGET_RATE: 16000,
      micCheckVerdict: () => 'ok', beep: async () => {}, countCaptureGlitches: () => 0,
      isSilent: (s) => !s.some((x) => Math.abs(x) > 0.0005),
      encodeWav: () => new Blob([]), pageDiagnostics: () => ({ hiddenMs: 0, longTaskMs: 0 }),
    },
  };
}

const CFG = { structure: { info_reading_s: 45, repeated_question: 10 }, recording: { grace_s: 0 } };
const quickExam = (prep = 0) => ({
  kind: 'pack', title: 'Đề thử',
  data: { items: [{ q: 11, task: 'express_opinion', prep_s: prep, resp_s: 1, question_text: 'Do you agree?' }] },
});

function mountSpeaking({ exam = quickExam(), query = { directions: '0' }, post, del, swRec, timeoutShim = (ms) => Math.min(ms, 5) }) {
  const env = loadSw(['js/features/sw-speaking-practice.js'], { timeoutShim });
  const { TA } = env;
  TA.swRecorder = swRec.api;
  TA.sw.api.get = async (p) => (p === '/exam' ? exam : p === '/config' ? CFG : null);
  TA.sw.api.post = post || (async (p) => (p === '/sessions' ? { session_id: 's1' } : {}));
  const dels = [];
  TA.sw.api.del = del || (async (p, opts) => { dels.push({ p, opts }); return {}; });
  const page = TA.registry.pages().find((p) => p.id === 'sw-speaking-practice');
  const ctx = fakePageCtx({ id: 'de-thu' }, query);
  const root = fakeEl('root');
  page.mount(root, ctx);
  return { ...env, page, ctx, root, dels, stage: root.querySelector('[data-sw-sp-stage]') };
}

async function begin(m) {
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  m.ctx.handlers['click [data-sw-sp-begin]']();
}

test('W4-S2: mic ngắt giữa lúc trả lời → hỏi làm lại; làm lại thì mở lại mic rồi ghi lại câu đó', async () => {
  const swRec = fakeSwRecorder({
    results: [{ samples: chunk(4000, 0.05), diag: { shortfall_s: 0, interrupted: 'mic_ended' } }],
    readyQueue: ['', 'mic_ended'],
  });
  const uploads = [];
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    if (/\/items\//.test(p)) uploads.push(p);
    return {};
  };
  const m = mountSpeaking({ post, swRec });
  await begin(m);
  assert.ok(await until(() => /có vấn đề/.test(m.stage.innerHTML)), 'hiện hộp "Bản ghi câu có vấn đề"');
  assert.match(m.stage.innerHTML, /mic bị ngắt/i);
  assert.equal(m.root.querySelector('[data-sw-sp-phase]').textContent, 'Đã dừng ghi', 'thanh trên cùng không kẹt ở "Đang ghi âm" (M37)');
  assert.equal(m.root.querySelector('[data-sw-sp-mic-label]').textContent, 'Mic đang tắt');
  const recsBefore = swRec.recs.length;
  m.stage.querySelector('[data-sw-redo-yes]').fire('click');
  assert.ok(await until(() => m.navs.length > 0), 'làm lại xong thì nộp bài');
  assert.equal(swRec.recs.length, recsBefore + 1, 'mic chết thì mở Recorder mới trước khi ghi lại');
  assert.equal(swRec.recs[0].closed, true, 'Recorder cũ (mic đã ngắt) được đóng');
  assert.equal(uploads.length, 2, 'bản ghi lại ghi đè câu đó');
});

test('W4-S2: bản ghi hoàn toàn không có tiếng thì hỏi làm lại thay vì lưu như câu trả lời bình thường', async () => {
  const swRec = fakeSwRecorder({ results: [{ samples: new Float32Array(16000), diag: { shortfall_s: 0 } }] });
  const m = mountSpeaking({ swRec });
  await begin(m);
  assert.ok(await until(() => /có vấn đề/.test(m.stage.innerHTML)), 'hiện hộp "Bản ghi câu có vấn đề"');
  assert.match(m.stage.innerHTML, /không có tiếng/);
});

test('W4-S1: AudioContext tạm dừng không chạy lại được → hỏi làm lại với lời giải thích về thiết bị âm thanh', async () => {
  const swRec = fakeSwRecorder({ results: [{ samples: chunk(5000, 0.05), diag: { shortfall_s: 0, interrupted: 'audio_suspended' } }] });
  const m = mountSpeaking({ swRec });
  await begin(m);
  assert.ok(await until(() => /có vấn đề/.test(m.stage.innerHTML)));
  assert.match(m.stage.innerHTML, /âm thanh của máy bị tạm dừng/);
});

test('W3-S2: nộp bài (finish) lỗi tạm thời → tắt mic, cho "Thử nộp lại"; nộp lại được thì sang màn xem lại', async () => {
  const swRec = fakeSwRecorder();
  let failFinish = true;
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    if (/\/finish$/.test(p) && failFinish) { const e = new Error('Bộ máy đang khởi động lại'); e.status = 503; throw e; }
    return {};
  };
  const m = mountSpeaking({ post, swRec });
  await begin(m);
  assert.ok(await until(() => /data-sw-sp-retry-finish/.test(m.stage.innerHTML)), 'hiện nút Thử nộp lại');
  assert.equal(swRec.recs[0].closed, true, 'mic được tắt khi phiên dừng ở màn lỗi');
  assert.match(m.stage.innerHTML, /#\/sw\/review\/s1/, 'có đường mở bài làm (bản ghi đã lưu)');
  failFinish = false;
  m.stage.querySelector('[data-sw-sp-retry-finish]').fire('click');
  assert.ok(await until(() => m.navs.includes('/sw/review/s1')), 'nộp lại được thì chuyển sang màn xem lại');
});

test('M39: Nhịp tắt rồi chạy lại: bản ghi tự tải lên và bài tự nộp, không phải bấm; lỗi do yêu cầu (4xx) thì chờ bấm', async () => {
  const swRec = fakeSwRecorder();
  let down = true;
  let asked = 0;
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's1' };
    if (down) { const e = new Error('Mất kết nối tới bộ máy'); e.status = 0; throw e; }
    return {};
  };
  const m = mountSpeaking({ post, swRec });
  m.TA.sw.status = async () => { asked += 1; if (down) throw new Error('tắt'); return { state: 'ready' }; };
  await begin(m);
  assert.ok(await until(() => /data-sw-sp-retry-upload/.test(m.stage.innerHTML)), 'hiện màn chưa tải lên được');
  assert.ok(await until(() => asked >= 3), 'hỏi lại đều đặn khi Nhịp còn tắt');
  assert.equal(m.navs.length, 0);
  down = false;
  assert.ok(await until(() => m.navs.includes('/sw/review/s1')), 'Nhịp chạy lại thì tự tải lên rồi nộp');

  const m2 = mountSpeaking({ swRec: fakeSwRecorder(), post: async (p) => { if (p === '/sessions') return { session_id: 's2' }; const e = new Error('Tệp hỏng'); e.status = 422; throw e; } });
  let asked2 = 0;
  m2.TA.sw.status = async () => { asked2 += 1; return { state: 'ready' }; };
  await begin(m2);
  assert.ok(await until(() => /data-sw-sp-retry-upload/.test(m2.stage.innerHTML)));
  await new Promise((res) => realSetTimeout(res, 60));
  assert.equal(asked2, 0, 'gửi lại vô ích thì không tự thử');
});

test('W3-S2: tạo phiên (POST /sessions) lỗi → tắt mic, có nút Thử lại đưa về màn bắt đầu', async () => {
  const swRec = fakeSwRecorder();
  let fail = true;
  const post = async (p) => {
    if (p === '/sessions' && fail) { const e = new Error('Không kết nối được bộ máy'); e.status = 0; throw e; }
    if (p === '/sessions') return { session_id: 's2' };
    return {};
  };
  const m = mountSpeaking({ post, swRec });
  await begin(m);
  assert.ok(await until(() => /Không tiếp tục được phiên Speaking/.test(m.stage.innerHTML)));
  assert.equal(swRec.recs[0].closed, true, 'mic được tắt khi không tạo được phiên');
  assert.match(m.stage.innerHTML, /data-sw-sp-restart/);
  assert.equal(m.ctx.guardFn(), null, 'không còn gì để mất: rời trang không cần hỏi');
  fail = false;
  m.ctx.handlers['click [data-sw-sp-restart]']();
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)), 'về màn bắt đầu');
  m.ctx.handlers['click [data-sw-sp-begin]']();
  assert.ok(await until(() => m.navs.includes('/sw/review/s2')), 'bắt đầu lại được');
});

test('W3-S6: "Bỏ chọn hết" / "Chọn cả 11 câu" giữ khung chọn câu đang mở', async () => {
  const swRec = fakeSwRecorder();
  const exam = {
    kind: 'pack', title: 'Đề đủ',
    data: { items: Array.from({ length: 11 }, (_, i) => ({ q: i + 1, task: 'read_aloud', prep_s: 45, resp_s: 45 })) },
  };
  const m = mountSpeaking({ exam, query: {}, swRec });
  await until(() => /Bắt đầu/.test(m.stage.innerHTML));
  const detailsOpen = () => /<details class="sw-picker" data-sw-sp-picker\s+open/.test(m.stage.innerHTML);
  assert.equal(detailsOpen(), false, 'mặc định (đủ 11 câu) khung chọn đóng');
  m.stage.querySelector('[data-sw-sp-picker]').open = true; // người học mở khung
  m.ctx.handlers['click [data-sw-sp-pick-clear]']();
  assert.equal(detailsOpen(), true, 'Bỏ chọn hết không đóng khung');
  m.ctx.handlers['click [data-sw-sp-pick-all]']();
  assert.equal(detailsOpen(), true, 'Chọn cả 11 câu không đóng khung');
  m.stage.querySelector('[data-sw-sp-picker]').open = false; // người học tự đóng
  m.ctx.handlers['click [data-sw-sp-pick-all]']();
  assert.equal(detailsOpen(), false);
});

test('W3-S8: rời phòng luyện khi chưa ghi câu nào thì xoá phiên rỗng; đã ghi thì giữ', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({ exam: quickExam(30), query: { directions: '0' }, swRec });
  await begin(m);
  assert.ok(await until(() => m.ctx.guardFn() != null), 'đang chạy phiên');
  await tick();
  m.ctx.runCleanups();
  assert.ok(await until(() => m.dels.length === 1), 'xoá phiên rỗng');
  assert.equal(m.dels[0].p, '/sessions/s1');

  // Đã có câu được ghi (tải lên) thì không xoá
  const swRec2 = fakeSwRecorder();
  let finishGate = null;
  const post = async (p) => {
    if (p === '/sessions') return { session_id: 's9' };
    if (/\/finish$/.test(p)) { await new Promise((r) => { finishGate = r; }); }
    return {};
  };
  const m2 = mountSpeaking({ post, swRec: swRec2 });
  await begin(m2);
  assert.ok(await until(() => finishGate !== null));
  m2.ctx.runCleanups();
  await tick();
  assert.equal(m2.dels.length, 0, 'không xoá phiên đã có bản ghi');
});

test('W3-S8: đóng tab khi chưa ghi câu nào thì xoá phiên rỗng bằng yêu cầu keepalive', async () => {
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({ exam: quickExam(30), query: { directions: '0' }, swRec });
  await begin(m);
  assert.ok(await until(() => m.ctx.guardFn() != null));
  await tick();
  for (const fn of m.winListeners.pagehide || []) fn({});
  assert.ok(await until(() => m.dels.length === 1));
  assert.equal(m.dels[0].p, '/sessions/s1');
  assert.equal(m.dels[0].opts && m.dels[0].opts.keepalive, true);
  m.ctx.runCleanups();
  assert.equal(m.dels.length, 1, 'không xoá hai lần');
});

// ============================================================================
// Màn xem lại (sw-review.js): bài chưa có bản ghi nào
// ============================================================================

function mountReview(session) {
  const env = loadSw(['js/features/sw-review.js']);
  const { TA } = env;
  const gradeMounts = [];
  TA.swGrade = { mountGradeBlock: (host, opts) => { gradeMounts.push(opts); return { update() {}, setBlocked() {}, destroy() {} }; } };
  TA.sw.api.get = async (p) => {
    if (/\/exam$/.test(p)) return { exam_id: 'pack:mock-001', kind: 'pack', data: { items: [] } };
    if (/\/analysis$/.test(p)) return { items: [], queue: { queued: [], running: null } };
    if (/\/grades$/.test(p)) return { grades: [], summary: null };
    if (/\/sessions\/[^/]+$/.test(p)) return session;
    return {};
  };
  const page = TA.registry.pages().find((p) => p.id === 'sw-review');
  const ctx = fakePageCtx({ id: session.id }, {});
  const root = fakeEl('root');
  page.mount(root, ctx);
  return { ...env, root, gradeMounts, summary: root.querySelector('[data-sw-rev-summary]') };
}

test('W2-S2: bài bỏ dở chưa có bản ghi nào không mời chấm điểm, chỉ đường làm lại', async () => {
  const session = {
    id: '20261210-025803-05bd40', exam_id: 'pack:mock-001', exam_title: 'Mock 1', status: 'in_progress',
    completed_at: null, created_at: '2026-12-10T02:58:03Z', practice: true, questions: [1],
    items: [{ q: 1, task: 'read_aloud', has_audio: false, duration_s: null, flags: [] }],
  };
  const r = mountReview(session);
  assert.ok(await until(() => /Đã ghi 0\/1 câu/.test(r.summary.innerHTML)));
  assert.equal(r.gradeMounts.length, 0, 'không dựng khối chấm điểm cho bài không có bản ghi');
  assert.match(r.summary.innerHTML, /chưa có bản ghi/i);
  assert.match(r.summary.innerHTML, /#\/sw\/speaking\/pack%3Amock-001/);

  // Bài có bản ghi vẫn có khối chấm điểm như cũ
  const r2 = mountReview({ ...session, items: [{ q: 1, task: 'read_aloud', has_audio: true, duration_s: 45, flags: [] }] });
  assert.ok(await until(() => r2.gradeMounts.length === 1));
});
