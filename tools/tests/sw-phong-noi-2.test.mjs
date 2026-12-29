/**
 * Phòng luyện Speaking, đợt sửa giọng đọc, đồng hồ, bố cục và micro (nhãn phong-noi-2):
 *   phong-speaking-5 (giọng đọc chưa phát: thử lại một lần, nói đúng lý do, nút Nghe lại),
 *   phong-speaking-10 (tài liệu dạng dữ liệu hiện bảng dễ đọc, không hiện mã), phong-speaking-11 (tệp âm thanh hoặc
 *   tranh hỏng thì báo và đọc thay), phong-speaking-12 (ô câu hỏi trống ở câu 5), phong-video-6 (chỉ một đồng hồ trên hình),
 *   phong-video-14 (đồng hồ trên thanh không còn số cũ, khung che không giữ số cũ, nhãn ô tắt tiếng),
 *   giao-dien-10 (báo pha, số câu, "còn 5 giây" qua vùng thông báo), giao-dien-19 d (hình loa theo trạng thái),
 *   micro-that-1 (mức "tiếng nhỏ" ở bước kiểm tra mic). Phần bố cục (thanh dính, chỗ ghi chú, khung gợi ý) đo bằng Playwright.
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
  const announces = [];
  win.TA.ui = {
    toast: (m, o) => toasts.push({ m, o }),
    confirm: async (o) => { confirms.push(o); return true; },
    announce: (t) => announces.push(String(t)),
  };
  win.TA.router = { navigate(p) { navs.push(p); } };
  return { TA: win.TA, win, winListeners, toasts, navs, confirms, announces };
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
      micCheckVerdict: () => 'ok', micLevelCheck: () => ({ state: micState, dbfs: micState === 'low' ? -47 : -30 }), beep: async () => {}, countCaptureGlitches: () => 0,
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
// Dụng cụ riêng của đợt này
// ---------------------------------------------------------------------------------------------
/** Giọng đọc giả: speak ghi lại câu; start(i) / end(i) do test điều khiển. */
function fakeSpeech({ auto = false } = {}) {
  const spoken = [];
  const synth = {
    getVoices: () => [{ lang: 'en-US', name: 'Giả' }],
    cancel() {},
    speak(u) {
      spoken.push(u);
      if (auto) realSetTimeout(() => { if (u.onstart) u.onstart(); if (u.onend) u.onend(); }, 1);
    },
  };
  return { spoken, globals: { speechSynthesis: synth, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } } } };
}

/** Theo dõi mọi lần gán `hidden` (và `textContent`) của một phần tử giả. */
function trace(el, prop = 'hidden', initial = true) {
  const log = [];
  let v = initial;
  Object.defineProperty(el, prop, { get: () => v, set: (x) => { v = x; log.push(x); }, configurable: true });
  return log;
}

// ---------------------------------------------------------------------------------------------
// phong-speaking-5: giọng đọc chưa phát được
// ---------------------------------------------------------------------------------------------
test('phong-speaking-5: giọng đọc không bắt đầu thì thử lại một lần, rồi nói đúng "chưa phát được" kèm nút Nghe lại', async () => {
  const speech = fakeSpeech();
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam: packExam([packItem(1, { prep_s: 30 })]), query: {}, swRec, globals: speech.globals,
    timeoutShim: (ms) => (ms === 4000 ? 20 : ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  const boxes = [];
  const origCreate = m.win.document.createElement;
  m.win.document.createElement = (tag) => { const e = origCreate(tag); boxes.push(e); return e; };
  await begin(m);
  assert.ok(await until(() => speech.spoken.length >= 2), 'thử đọc lại một lần');
  assert.ok(await until(() => boxes.some((b) => /Giọng đọc chưa phát được/.test(b.innerHTML))), 'nói đúng lý do');
  const box = boxes.find((b) => /Giọng đọc chưa phát được/.test(b.innerHTML));
  assert.doesNotMatch(box.innerHTML, /chưa có giọng đọc tiếng Anh/, 'máy có giọng nên không nói là chưa có giọng');
  assert.match(box.innerHTML, /data-sw-read-again/, 'có nút Nghe lại');
  const before = speech.spoken.length;
  box.querySelector('[data-sw-read-again]').fire('click');
  assert.ok(await until(() => speech.spoken.length > before), 'Nghe lại thì đọc lại');
  m.ctx.runCleanups();
});

test('phong-speaking-5: máy thật sự không có giọng tiếng Anh thì giữ lời báo cũ', async () => {
  const synth = { getVoices: () => [{ lang: 'fr-FR' }], cancel() {}, speak() {} };
  const globals = { speechSynthesis: synth, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } } };
  const m = mountSpeaking({
    exam: packExam([packItem(1, { prep_s: 30 })]), query: {}, swRec: fakeSwRecorder(), globals,
    timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  const boxes = [];
  const origCreate = m.win.document.createElement;
  m.win.document.createElement = (tag) => { const e = origCreate(tag); boxes.push(e); return e; };
  await begin(m);
  assert.ok(await until(() => boxes.some((b) => /chưa có giọng đọc tiếng Anh/.test(b.innerHTML))));
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-10: tài liệu dạng dữ liệu
// ---------------------------------------------------------------------------------------------
test('phong-speaking-10: tài liệu câu 8-10 chỉ có dữ liệu thì hiện bảng dễ đọc, không hiện mã JSON hay tên kỹ thuật', async () => {
  const data = {
    title: 'Conference schedule',
    registration_fee: '$120',
    schedule: [{ time: '9:00', session: 'Opening' }, { time: '10:30', session: 'Workshop' }],
    speakers: ['Ann', 'Bo'],
    contact: { phone: '555-0100', email_address: 'a@b.c' },
  };
  const swRec = fakeSwRecorder();
  const m = mountSpeaking({
    exam: packExam([8, 9, 10].map((q) => ({ q, task: 'respond_info', prep_s: 3, resp_s: 3, question_text: `Q${q}?`, document_data: data }))),
    query: { directions: '0' }, swRec, globals: fakeSpeech().globals, timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  await begin(m);
  assert.ok(await until(() => /sw-sp-doc-table/.test(m.stage.innerHTML)), 'có bảng tài liệu');
  const out = m.stage.innerHTML;
  assert.doesNotMatch(out, /\[\{|\{&quot;|\{"/, 'không còn mã JSON');
  assert.doesNotMatch(out, /registration_fee|email_address/, 'không còn tên kỹ thuật');
  assert.match(out, /Registration fee/);
  assert.match(out, /\$120/);
  assert.match(out, /Opening/);
  assert.match(out, /10:30/);
  assert.match(out, /Ann, Bo/);
  assert.match(out, /555-0100/);
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-11: tệp âm thanh / tranh hỏng
// ---------------------------------------------------------------------------------------------
test('phong-speaking-11: tệp âm thanh câu hỏi hỏng thì báo và đọc câu hỏi bằng giọng máy', async () => {
  const speech = fakeSpeech({ auto: true });
  class BadAudio {
    constructor(src) { this.src = src; this.l = {}; }
    addEventListener(ev, fn) { (this.l[ev] ||= []).push(fn); }
    removeEventListener() {}
    pause() {}
    play() { realSetTimeout(() => (this.l.error || []).forEach((f) => f()), 1); return Promise.resolve(); }
  }
  const m = mountSpeaking({
    exam: packExam([packItem(9, { task: 'respond_questions', question_audio: 'q9.mp3', question_text: 'Why did you move?', prep_s: 20 })]),
    query: { directions: '0' }, swRec: fakeSwRecorder(), globals: { ...speech.globals, Audio: BadAudio },
    timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  const notes = [];
  const note = m.el('[data-sw-sp-note]');
  const tl = trace(note, 'textContent', '');
  await begin(m);
  assert.ok(await until(() => speech.spoken.some((u) => u.text === 'Why did you move?')), 'đọc thay bằng giọng máy');
  assert.ok(tl.some((t) => /Không phát được âm thanh/.test(t)), `có lời báo, thấy: ${JSON.stringify(tl)}`);
  void notes;
  m.ctx.runCleanups();
});

test('phong-speaking-11: tranh câu 3 không tải được thì báo thay vì để im', async () => {
  const m = mountSpeaking({
    exam: packExam([packItem(3, { task: 'describe_picture', image: 'p3.png', prep_s: 20 })]),
    query: { directions: '0' }, swRec: fakeSwRecorder(), timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  const note = m.el('[data-sw-sp-note]');
  const tl = trace(note, 'textContent', '');
  await begin(m);
  assert.ok(await until(() => /sw-sp-picture/.test(m.stage.innerHTML)));
  const img = m.stage.querySelector('.sw-sp-picture');
  assert.ok(img.count('error') > 0, 'theo dõi lỗi tải ảnh');
  img.fire('error');
  assert.ok(tl.some((t) => /tranh/i.test(t) && /câu 3/i.test(t)), `có lời báo, thấy: ${JSON.stringify(tl)}`);
  m.ctx.runCleanups();
});

test('phong-speaking-11 (noi-trang): ảnh tài liệu câu 8-10 không tải được thì báo như tranh câu 3', async () => {
  const m = mountSpeaking({
    exam: packExam([8, 9, 10].map((q) => ({ q, task: 'respond_info', prep_s: 3, resp_s: 3, question_text: `Q${q}?`, document_image: 'doc.png' }))),
    query: { directions: '0' }, swRec: fakeSwRecorder(), globals: fakeSpeech().globals, timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  const note = m.el('[data-sw-sp-note]');
  const tl = trace(note, 'textContent', '');
  await begin(m);
  assert.ok(await until(() => /sw-sp-doc-img/.test(m.stage.innerHTML)));
  const img = m.stage.querySelector('.sw-sp-doc-img');
  assert.ok(img.count('error') > 0, 'theo dõi lỗi tải ảnh tài liệu');
  img.fire('error');
  assert.ok(tl.some((t) => /tài liệu/i.test(t) && /câu 8/i.test(t)), `có lời báo, thấy: ${JSON.stringify(tl)}`);
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-speaking-12: ô câu hỏi trống ở câu 5
// ---------------------------------------------------------------------------------------------
test('phong-speaking-12: lúc nghe tình huống câu 5 thì ô câu hỏi ẩn, nghe xong mới hiện', async () => {
  const speech = fakeSpeech();
  const items = [5, 6, 7].map((q) => packItem(q, { task: 'respond_questions', context: 'You are talking to a friend.', question_text: `Question ${q}?` }));
  const m = mountSpeaking({
    exam: packExam(items), query: { directions: '0' }, swRec: fakeSwRecorder(), globals: speech.globals,
    timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  await begin(m);
  assert.ok(await until(() => speech.spoken.length >= 1), 'đang đọc tình huống');
  assert.match(m.stage.innerHTML, /data-sw-sp-qtext\s+hidden/, 'ô câu hỏi còn ẩn');
  const qEl = m.stage.querySelector('[data-sw-sp-qtext]');
  const u = speech.spoken[0];
  u.onstart(); u.onend();
  assert.ok(await until(() => qEl.textContent === 'Question 5?'));
  assert.equal(qEl.hidden, false, 'hiện ô câu hỏi khi đã có chữ');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// phong-video-6 / phong-video-14: đồng hồ trên hình và trên thanh
// ---------------------------------------------------------------------------------------------
async function runVideoPreview({ mask, items }) {
  const exam = { kind: 'video', title: 'Đề video', data: { items, ...(mask ? { timer_mask: mask } : {}) } };
  const m = mountSpeaking({
    exam, query: { preview: '1', directions: '0' }, swRec: fakeSwRecorder(),
    timeoutShim: (ms) => (ms >= 10000 ? ms : Math.min(ms, 5)),
  });
  m.video.play = () => Promise.resolve();
  const clock = m.el('[data-sw-sp-video-clock]');
  const clockLog = trace(clock);
  const mk = m.el('[data-sw-sp-timer-mask]');
  const maskText = trace(mk, 'textContent', '');
  const box = m.el('[data-sw-sp-clock-box]');
  const boxLog = trace(box);
  const phase = m.el('[data-sw-sp-phase]');
  const snaps = [];
  let ph = '';
  Object.defineProperty(phase, 'textContent', {
    get: () => ph,
    set: (v) => { ph = v; queueMicrotask(() => snaps.push({ phase: v, clockHidden: box.hidden, maskText: mk.textContent })); },
    configurable: true,
  });
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.video.currentTime = 0;
  m.ctx.handlers['click [data-sw-sp-begin]']();
  // đẩy video qua từng đoạn: tua xong, rồi chạy tới cuối đoạn
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) {
    if (m.video.count('seeked') > 0) m.video.fire('seeked');
    if (m.video.count('timeupdate') > 0) { m.video.currentTime = 999; m.video.fire('timeupdate'); }
    await sleep(8);
    if (snaps.filter((x) => x.phase === 'Xem đề').length >= items.length && snaps.some((x) => /Chuẩn bị/.test(x.phase))) {
      await sleep(80);
      break;
    }
  }
  m.ctx.runCleanups();
  return { m, clockLog, boxLog, maskText, snaps };
}
const vItems = [
  { q: 3, task: 'describe_picture', play: [[5, 10]], prep_s: 2, resp_s: 1 },
  { q: 4, task: 'describe_picture', play: [[20, 25]], prep_s: 2, resp_s: 1 },
];

test('phong-video-6: đề video không vẽ khung che thì không hiện đồng hồ thứ hai trên hình (chỉ đồng hồ trên thanh)', async () => {
  const { clockLog } = await runVideoPreview({ mask: null, items: vItems });
  assert.equal(clockLog.includes(false), false, 'đồng hồ của Nhịp không được chồng lên hình');
});

test('phong-video-14: lúc "Xem đề" thanh trên không còn đồng hồ cũ, khung che không giữ số cũ', async () => {
  const { snaps, maskText } = await runVideoPreview({ mask: { x: 0.4, y: 0.8, w: 0.2, h: 0.1 }, items: vItems });
  const xem = snaps.filter((x) => x.phase === 'Xem đề');
  assert.ok(xem.length >= 2, `có hai lần Xem đề, thấy ${JSON.stringify(snaps)}`);
  for (const x of xem) {
    assert.equal(x.clockHidden, true, 'Xem đề: đồng hồ trên thanh ẩn');
    assert.equal(x.maskText, '', 'Xem đề: khung che không giữ số cũ');
  }
  assert.ok(maskText.some((t) => /\d\d:\d\d/.test(t)), 'khung che vẫn hiện số khi đang đếm');
});

test('phong-video-14: ô tắt tiếng nói đúng việc nó làm, hình loa theo trạng thái (giao-dien-19 d)', () => {
  const src = read('js/features/sw-speaking-practice.js');
  assert.doesNotMatch(src, /Tắt tiếng video ở câu nhìn đề \(Q1–4\) &amp; pha chuẩn bị/, 'nhãn cũ nói sai việc nó làm');
  assert.match(src, /Tắt tiếng video ở câu nhìn đề \(Câu 1-4\)/);
  assert.match(src, /luôn tắt tiếng/, 'nói rõ lúc đọc, chuẩn bị, trả lời video luôn tắt tiếng');
  const css = read('css/sw.css');
  assert.match(css, /\[data-sw-sp-mute-toggle\]\[aria-pressed="true"\][^{]*\{/, 'hình loa đổi khi đang tắt tiếng');
});

// ---------------------------------------------------------------------------------------------
// giao-dien-10: báo cho trình đọc màn hình
// ---------------------------------------------------------------------------------------------
test('giao-dien-10: đổi pha báo kèm số câu; còn 5 giây báo một lần; không có gì tự đọc thành tiếng', async () => {
  const m = mountSpeaking({
    exam: packExam([packItem(1, { prep_s: 12, resp_s: 1 })]), query: { directions: '0', speed: '4' }, swRec: fakeSwRecorder(),
    timeoutShim: (ms) => (ms >= 8000 ? 6000 : Math.min(ms, 5)),
  });
  await begin(m);
  assert.ok(await until(() => m.announces.some((t) => /Còn 5 giây/.test(t)), 5000), `báo còn 5 giây, thấy ${JSON.stringify(m.announces)}`);
  assert.ok(m.announces.some((t) => /^Câu 1: Chuẩn bị/.test(t)), 'báo pha kèm số câu');
  assert.equal(m.announces.filter((t) => /Còn 5 giây/.test(t)).length, 1, 'chỉ báo một lần');
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// micro-that-1: mức "tiếng nhỏ"
// ---------------------------------------------------------------------------------------------
function loadRecorder(extra = {}) {
  const window = { addEventListener() {}, ...extra };
  const ctx = vm.createContext({
    window, console, Math, JSON, Date, setTimeout, clearTimeout, URL, Blob: class {}, Float32Array, Int16Array, DataView, ArrayBuffer, Uint8Array,
    navigator: { userAgent: 'Windows NT 10.0' }, document: { addEventListener() {}, visibilityState: 'visible' }, performance: { now: () => 0 },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js', 'js/features/sw-recorder.js']) vm.runInContext(read(f), ctx, { filename: f });
  loadRecorder.TA = window.TA;
  return window.TA.swRecorder;
}
const amp = (db) => 10 ** (db / 20);

test('micro-that-1: mức tiếng đo trên phần đang nói; dưới -42 dBFS là "nhỏ", micro câm vẫn là "quiet"', () => {
  const rec = loadRecorder();
  assert.equal(typeof rec.micLevelCheck, 'function');
  // 2,5 giây ở nhịp 50 ms: nền -65 dBFS, nói ở -47
  const speech = (loud) => Array.from({ length: 50 }, (_, i) => amp(i % 3 === 0 ? -65 : loud));
  const low = rec.micLevelCheck(speech(-47));
  assert.equal(low.state, 'low');
  assert.ok(low.dbfs > -50 && low.dbfs < -44, `mức đo ${low.dbfs}`);
  assert.equal(rec.micLevelCheck(speech(-30)).state, 'ok');
  assert.equal(rec.micLevelCheck(speech(-42.5)).state, 'low');
  assert.equal(rec.micLevelCheck(speech(-40)).state, 'ok');
  assert.equal(rec.micLevelCheck([0, 0, 1e-6]).state, 'quiet');
  assert.equal(rec.micLevelCheck([]).state, 'quiet');
  // một tiếng gõ rất to một khung không được làm mic nhỏ thành "ổn"
  const click = speech(-48);
  click[10] = amp(-6);
  assert.equal(rec.micLevelCheck(click).state, 'low');
  // hàm cũ giữ nguyên
  assert.equal(rec.micCheckVerdict([0.0008, 0.001]), 'ok');
});

test('micro-that-1: màn kiểm mic nói rõ giọng nhỏ, dặn cách chỉnh, có Thử lại mic và vẫn bắt đầu được', async () => {
  const m = mountSpeaking({
    exam: packExam([packItem(1)]), query: { directions: '0' }, swRec: fakeSwRecorder({ micState: 'low' }),
  });
  assert.ok(await until(() => /data-sw-sp-begin/.test(m.stage.innerHTML)));
  m.ctx.handlers['click [data-sw-sp-init-mic]']();
  assert.ok(await until(() => /Giọng nghe còn nhỏ/.test(m.stage.innerHTML)), 'báo giọng nhỏ');
  const html = m.stage.innerHTML;
  assert.match(html, /ngồi gần/i);
  assert.match(html, /mức micro|mức thu/i);
  assert.match(html, /tai nghe/i);
  assert.match(html, /Thử lại mic/);
  assert.doesNotMatch(html, /data-sw-sp-begin[^>]*disabled/, 'vẫn bắt đầu được');
  assert.doesNotMatch(html, /Mic đã sẵn sàng/);
  m.ctx.runCleanups();
});

test('micro-that-1: mic ổn thì không có lời báo giọng nhỏ; và không bật tự chỉnh âm lượng', async () => {
  const m = mountSpeaking({ exam: packExam([packItem(1)]), query: { directions: '0' }, swRec: fakeSwRecorder({ micState: 'ok' }) });
  await begin(m);
  assert.doesNotMatch(m.stage.innerHTML, /Giọng nghe còn nhỏ/);
  assert.match(read('js/features/sw-recorder.js'), /autoGainControl:\s*false/);
  m.ctx.runCleanups();
});

// ---------------------------------------------------------------------------------------------
// Bố cục (đã đo bằng Playwright, xem báo cáo); đây chỉ giữ các quy tắc CSS không bị gỡ nhầm
// ---------------------------------------------------------------------------------------------
test('css: thanh trên phòng Speaking dính; ghi chú và đồng hồ giữ chỗ bằng visibility, không bằng [hidden]; khung gợi ý video không ép cao', () => {
  const css = read('css/sw.css');
  const bar = /\.sw-room--speaking \.sw-room__bar \{([^}]*)\}/.exec(css);
  assert.ok(bar && /position:\s*sticky/.test(bar[1]) && /top:\s*var\(--header-h\)/.test(bar[1]));
  assert.match(css, /\.sw-room--speaking\.is-live \.sw-room__note\.is-quiet \{\s*visibility:\s*hidden/);
  assert.match(css, /\.sw-room--speaking\.is-live \.sw-clock\.is-quiet \{\s*visibility:\s*hidden/);
  assert.doesNotMatch(css, /\.sw-room__note\[hidden\]\s*\{[^}]*display:\s*block/, 'base.css đặt [hidden] là display:none !important, nên quy tắc này vô tác dụng');
  assert.match(css, /\.sw-room:has\(> \.sw-video-stage:not\(\[hidden\]\)\) \.sw-room__stage \{\s*min-height:\s*0/);
  assert.match(css, /\.sw-room--speaking \.sw-clock \{\s*white-space:\s*nowrap/);
});

test('D-09: chỉ có tiếng ồn đều (không có giọng nói) khi kiểm mic là "noise", không phải "ok"', () => {
  const rec = loadRecorder();
  const deu = (db) => Array.from({ length: 50 }, (_, i) => amp(db + (i % 5) * 0.4));
  assert.equal(rec.micLevelCheck(deu(-23)).state, 'noise', 'quạt, máy lạnh, đám đông');
  assert.equal(rec.micLevelCheck(deu(-58)).state, 'noise', 'phòng yên, chưa ai nói');
  // nói liền không nghỉ: âm tiết lên xuống hơn 6 dB
  assert.equal(rec.micLevelCheck(Array.from({ length: 50 }, (_, i) => amp(-20 - (i % 4) * 4))).state, 'ok');
});

test('D-13: hai cửa sổ cùng mở micro thì cả hai được báo; cửa sổ không dùng mic thì im', () => {
  const kenh = [];
  class Kenh {
    constructor() { kenh.push(this); }
    postMessage(data) { for (const k of kenh) if (k !== this && k.onmessage) k.onmessage({ data }); }
  }
  const cua = () => {
    const rec = loadRecorder({ BroadcastChannel: Kenh });
    const bao = [];
    loadRecorder.TA.ui = { toast: (m) => bao.push(m) };
    return { rec, bao };
  };
  const a = cua(), b = cua(), c = cua();
  const r1 = new a.rec.Recorder();
  r1.announce();
  assert.deepEqual([a.bao.length, b.bao.length], [0, 0]);
  new b.rec.Recorder().announce();
  assert.match(a.bao[0], /cửa sổ Nhịp khác/);
  assert.deepEqual([a.bao.length, b.bao.length, c.bao.length], [1, 1, 0]);
  r1.close();
  new c.rec.Recorder().announce();
  assert.equal(a.bao.length, 1, 'đã đóng mic thì không báo nữa');
});
