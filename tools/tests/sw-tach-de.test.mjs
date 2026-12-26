/**
 * Tách đề và trang đánh dấu chỗ bắt đầu câu:
 *   - Thư viện > Tách đề: ghi kết quả vào bản MỚI NHẤT của tệp, không đè bản cũ đã đọc lúc bắt đầu.
 *   - Trang đánh dấu: tự lưu không làm mất ảnh/chữ do việc tách đề (hoặc người khác) vừa điền; không đưa lại chữ vừa xoá.
 *   - Bỏ "tuỳ chỉnh thời gian" thì số giây về giá trị bộ máy chấp nhận; báo rõ trước khi gửi.
 *   - Tách đề lần đầu: nói rằng đang tải mô hình nghe.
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

// ============================================================================
// Thư viện > Tách đề
// ============================================================================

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

const DONE_JOB = {
  state: 'done', job_id: 'j1', done: 2, total: 2,
  items: [
    { q: 1, text: { reference_text: 'Chữ máy chép cho câu 1' } },
    { q: 5, text: { question_text: 'Chữ máy chép cho câu 5' } },
  ],
};

test('Tách đề: ghi vào bản mới nhất của tệp, không đè tên và chữ người học vừa sửa trong lúc tách', async () => {
  const { TA, server } = loadLibrary();
  const v1 = timingFile(TA, { title: 'Tên cũ' });
  const v2 = timingFile(TA, { title: 'Tên người học vừa đổi' });
  v2.items[0].text = { reference_text: 'Chữ người học vừa gõ' };   // câu 1: máy cũng định điền
  v2.items[3].image = 'anh-vua-chup.png';                         // câu 4: không liên quan tới kết quả tách
  v2.items[1].play = [[21, 26]];                                   // chỗ bắt đầu câu 2 vừa kéo
  server.file = (n) => ({ exists: true, data: n === 1 ? v1 : v2 });
  server.split = [{ ...DONE_JOB }];

  await TA.swLibrary.runSplitJob('de-video');

  assert.equal(server.puts.length, 1, 'ghi đúng một lần');
  const body = server.puts[0];
  assert.equal(body.title, 'Tên người học vừa đổi', 'giữ tên mới');
  assert.deepEqual(body.items[0].text, { reference_text: 'Chữ người học vừa gõ' }, 'không đè chữ người học vừa gõ');
  assert.equal(body.items[3].image, 'anh-vua-chup.png', 'giữ ảnh mới');
  assert.deepEqual(body.items[1].play, [[21, 26]], 'giữ chỗ bắt đầu vừa kéo');
  assert.deepEqual(body.items[4].text, { question_text: 'Chữ máy chép cho câu 5' }, 'điền phần còn trống');
  const st = TA.swLibrary.splitJobState('de-video');
  assert.match(st.message, /điền thêm 1 mục/, 'đếm đúng: chỉ câu 5 được điền, câu 1 đã có chữ');
});

test('Tách đề: tệp không còn hoặc không đọc được thì báo rõ và không ghi lại bản cũ', async () => {
  for (const latest of [{ exists: false, data: null }, { exists: true, data: null }, new Error('Không tìm thấy đề')]) {
    const { TA, server } = loadLibrary();
    const v1 = timingFile(TA);
    server.file = (n) => (n === 1 ? { exists: true, data: v1 } : latest);
    server.split = [{ ...DONE_JOB }];
    await TA.swLibrary.runSplitJob('de-video');
    assert.equal(server.puts.length, 0, 'không ghi bản cũ đè lên');
    const st = TA.swLibrary.splitJobState('de-video');
    assert.equal(st.running, false);
    assert.equal(st.tone, 'error', 'báo lỗi, không báo thành công');
    assert.ok(/[À-ỹ]/.test(st.message), 'lời báo bằng tiếng Việt');
  }
});

test('Tách đề: các ô đã được điền sẵn trong bản mới nhất thì không ghi và báo "điền thêm 0 mục"', async () => {
  const { TA, server } = loadLibrary();
  const v1 = timingFile(TA);
  const v2 = timingFile(TA);
  v2.items[0].text = { reference_text: 'Đã có' };
  v2.items[4].text = { question_text: 'Đã có' };
  server.file = (n) => ({ exists: true, data: n === 1 ? v1 : v2 });
  server.split = [{ ...DONE_JOB }];
  await TA.swLibrary.runSplitJob('de-video');
  assert.equal(server.puts.length, 0, 'không có gì để điền thì không ghi');
  assert.match(TA.swLibrary.splitJobState('de-video').message, /điền thêm 0 mục/);
});

test('Tách đề: đang chép lời mà mô hình nghe chưa có thì nói rõ đang tải; có rồi thì không nói thêm', async () => {
  const downloading = { model: 'm', ready: false, downloading: true, total_mb: 484, done_mb: 120 };
  const seen = [];
  const { TA, server } = loadLibrary();
  server.file = () => ({ exists: true, data: timingFile(TA) });
  server.asr = downloading;
  server.split = [
    { state: 'running', job_id: 'j1', done: 2, total: 10, step: 'Câu 5: chép lời câu hỏi' },
    { ...DONE_JOB },
  ];
  server.onSplitPoll = () => seen.push(JSON.stringify(TA.swLibrary.splitJobState('de-video')));
  await TA.swLibrary.runSplitJob('de-video');
  assert.ok(seen[1].includes('120/484 MB') && seen[1].includes('Đang tải mô hình nghe'), `dòng tiến độ phải nêu việc tải mô hình: ${seen[1]}`);

  // đã có mô hình: không thêm lời nào
  const ready = loadLibrary();
  ready.server.file = () => ({ exists: true, data: timingFile(ready.TA) });
  ready.server.asr = { model: 'm', ready: true, downloading: false, total_mb: 484, done_mb: 484 };
  ready.server.split = [
    { state: 'running', job_id: 'j1', done: 2, total: 10, step: 'Câu 5: chép lời câu hỏi' },
    { ...DONE_JOB },
  ];
  const seen2 = [];
  ready.server.onSplitPoll = () => seen2.push(JSON.stringify(ready.TA.swLibrary.splitJobState('de-video')));
  await ready.TA.swLibrary.runSplitJob('de-video');
  assert.ok(seen2[1].includes('chép lời câu hỏi') && !seen2[1].includes('mô hình nghe'), 'đã sẵn sàng thì không nhắc');

  // chưa tới bước chép lời (chụp ảnh): không nhắc dù mô hình chưa có
  const early = loadLibrary();
  early.server.file = () => ({ exists: true, data: timingFile(early.TA) });
  early.server.asr = downloading;
  early.server.split = [
    { state: 'running', job_id: 'j1', done: 1, total: 10, step: 'Câu 3: chụp ảnh tranh' },
    { ...DONE_JOB },
  ];
  const seen3 = [];
  early.server.onSplitPoll = () => seen3.push(JSON.stringify(early.TA.swLibrary.splitJobState('de-video')));
  await early.TA.swLibrary.runSplitJob('de-video');
  assert.ok(seen3[1].includes('chụp ảnh') && !seen3[1].includes('mô hình nghe'), 'bước chụp ảnh chưa cần mô hình nghe');
});

test('Tách đề: không gọi được trạng thái mô hình thì việc tách vẫn chạy tới cùng', async () => {
  const { TA, server } = loadLibrary();
  server.file = () => ({ exists: true, data: timingFile(TA) });
  server.asrFails = true;
  server.split = [
    { state: 'running', job_id: 'j1', done: 2, total: 10, step: 'Câu 5: chép lời câu hỏi' },
    { ...DONE_JOB },
  ];
  await TA.swLibrary.runSplitJob('de-video');
  assert.equal(server.puts.length, 1);
  assert.equal(TA.swLibrary.splitJobState('de-video').tone, '');
});

// ============================================================================
// Trang đánh dấu chỗ bắt đầu câu
// ============================================================================

async function mountMarker(mutate) {
  const env = loadSw(['js/domain/sw-marker.js', 'js/features/sw-marker.js']);
  const { TA } = env;
  const file = timingFile(TA);
  if (mutate) mutate(file);
  const server = { file, puts: [], refused: [], reads: 0, readFails: false, order: [] };
  TA.sw.api.get = async (p) => {
    if (p === '/config') return { structure: null };
    if (p === '/exams') return [{ id: 'de-video', title: 'Đề thử' }];
    if (p === '/exam/timing') {
      server.reads += 1;
      server.order.push('get');
      if (server.readFails && server.reads > 1) throw new Error('mất kết nối');
      return { exists: true, video: 'de.mp4', data: clone(server.file) };
    }
    throw new Error(`GET lạ ${p}`);
  };
  TA.sw.api.put = async (p, body) => {
    server.order.push('put');
    const bad = engineRefusal(TA, body);
    if (bad.length) {
      server.refused.push(bad);
      throw Object.assign(new Error('Chỗ bắt đầu câu chưa hợp lệ'), { errors: bad });
    }
    server.puts.push(clone(body));
    server.file = clone(body);
    return { saved: true, warnings: [] };
  };
  const page = TA.registry.pages().find((x) => x.id === 'sw-marker');
  const ctx = fakePageCtx({ id: 'de-video' }, {});
  const root = fakeEl('root');
  const editor = root.querySelector('[data-mk-editor]');
  let editorHtml = '';
  const box = { writes: 0 };
  Object.defineProperty(editor, 'innerHTML', { get: () => editorHtml, set(v) { box.writes += 1; editorHtml = v; } });
  const custom = root.querySelector('[data-mk-custom]');
  const errors = root.querySelector('[data-mk-errors]');
  page.mount(root, ctx);
  assert.ok(await until(() => box.writes > 0), 'trang đã nạp xong');
  await tick();
  const h = ctx.handlers;
  return {
    TA, env, ctx, server, editor, box, custom, errors, root,
    save: () => h['click [data-mk-save]'](),
    undo: () => h['click [data-mk-undo]'](),
    redo: () => h['click [data-mk-redo]'](),
    selectQ: (q) => h['click [data-mk-q]']({}, { dataset: { mkQ: String(q) } }),
    type(key, value) {
      const area = { dataset: { mkText: key }, value };
      h['focusin [data-mk-text]']({}, area);
      h['input [data-mk-text]']({}, area);
      return area;
    },
    setSeconds(kind, value) { h[`change [data-mk-${kind}-s]`]({}, { value: String(value) }); },
    tick(on) { custom.checked = on; h['change [data-mk-custom]'](); },
    done() { ctx.runCleanups(); },
  };
}

const payloadItem = (body, q) => body.items.find((i) => i.q === q);

test('Trang đánh dấu: tự lưu giữ ảnh và chữ mà việc tách đề vừa điền vào tệp trong lúc trang mở', async () => {
  const m = await mountMarker();
  // việc tách đề (thư viện, tách tự động sau khi nhập video, hay MCP) ghi thêm vào tệp trong lúc trang mở
  m.server.file.items[2].image = 'q3.png';
  m.server.file.items[4].text = { question_text: 'Chữ máy vừa chép câu 5' };
  m.type('reference_text', 'Chữ người học gõ ở câu 1');
  assert.equal(await m.save(), true);
  assert.equal(m.server.puts.length, 1);
  const body = m.server.puts[0];
  assert.equal(payloadItem(body, 3).image, 'q3.png', 'ảnh vừa điền không bị bỏ');
  assert.deepEqual(payloadItem(body, 5).text, { question_text: 'Chữ máy vừa chép câu 5' }, 'chữ vừa điền không bị bỏ');
  assert.deepEqual(payloadItem(body, 1).text, { reference_text: 'Chữ người học gõ ở câu 1' }, 'chữ vừa gõ vẫn được lưu');
  m.done();
});

test('Trang đánh dấu: chữ người học đã xoá trên trang không bị đưa lại, kể cả khi tệp bên ngoài đổi chữ đó', async () => {
  const m = await mountMarker((f) => { f.items[0].text = { reference_text: 'Chữ cũ của câu 1' }; });
  m.type('reference_text', '');                                   // xoá có chủ ý
  m.server.file.items[0].text = { reference_text: 'Chữ máy sửa lại' };
  m.server.file.items[2].image = 'q3.png';
  assert.equal(await m.save(), true);
  const body = m.server.puts[0];
  assert.equal(payloadItem(body, 1).text, undefined, 'chữ đã xoá không quay lại');
  assert.equal(payloadItem(body, 3).image, 'q3.png');
  m.done();
});

test('Trang đánh dấu: chữ đã nhận từ tệp rồi bị xoá ở lần sau cũng không quay lại', async () => {
  const m = await mountMarker();
  m.server.file.items[1].text = { question_text: 'Câu 2 do máy chép' };
  m.type('reference_text', 'gõ cái gì đó');
  await m.save();
  assert.deepEqual(payloadItem(m.server.puts[0], 2).text, { question_text: 'Câu 2 do máy chép' });
  await m.selectQ(2);
  m.type('question_text', '');
  await m.save();
  assert.equal(payloadItem(m.server.puts[1], 2).text, undefined, 'đã xoá thì lưu là đã xoá');
  m.done();
});

test('Trang đánh dấu: hoàn tác sau khi nhận chữ từ tệp không làm mất chữ đó', async () => {
  const m = await mountMarker();
  m.type('reference_text', 'A');
  m.server.file.items[1].text = { question_text: 'Câu 2 do máy chép' };
  await m.save();
  m.undo();                  // quay về trước khi gõ chữ A
  await m.save();
  const last = m.server.puts[m.server.puts.length - 1];
  assert.deepEqual(payloadItem(last, 2).text, { question_text: 'Câu 2 do máy chép' }, 'hoàn tác không làm mất chữ vừa nhận');
  assert.equal(payloadItem(last, 1).text, undefined, 'phần hoàn tác vẫn có tác dụng');
  m.done();
});

test('Trang đánh dấu: nhận chữ mới từ tệp không vẽ lại ô đang gõ', async () => {
  const m = await mountMarker();
  const area = m.type('reference_text', 'đang gõ dở');
  m.env.win.document.activeElement = Object.assign(area, { matches: () => true });
  m.server.file.items[0].image = 'q1.png';
  m.server.file.items[4].text = { question_text: 'chữ máy' };
  const before = m.box.writes;
  await m.save();
  assert.equal(m.box.writes, before, 'khung soạn không bị vẽ lại khi người học đang gõ');
  m.done();
});

test('Trang đánh dấu: tên đổi từ thư viện trong lúc trang mở không bị đè bởi tên cũ', async () => {
  const m = await mountMarker();
  m.server.file.title = 'Tên mới từ thư viện';
  m.type('reference_text', 'gõ');
  await m.save();
  assert.equal(m.server.puts[0].title, 'Tên mới từ thư viện');
  m.done();
});

test('Trang đánh dấu: không đọc lại được tệp thì vẫn lưu như trước', async () => {
  const m = await mountMarker();
  m.server.readFails = true;
  m.type('reference_text', 'gõ');
  assert.equal(await m.save(), true);
  assert.deepEqual(payloadItem(m.server.puts[0], 1).text, { reference_text: 'gõ' });
  m.done();
});

test('Trang đánh dấu: hai lần lưu chồng nhau, lần sau vẫn đủ ảnh và chữ mới', async () => {
  const m = await mountMarker();
  m.server.file.items[2].image = 'q3.png';
  m.type('reference_text', 'a');
  const first = m.save();
  m.type('reference_text', 'ab');
  const second = m.save();
  await Promise.all([first, second]);
  const last = m.server.puts[m.server.puts.length - 1];
  assert.equal(payloadItem(last, 3).image, 'q3.png');
  assert.deepEqual(payloadItem(last, 1).text, { reference_text: 'ab' });
  m.done();
});

test('Trang đánh dấu: bỏ "tuỳ chỉnh thời gian" thì số giây về chuẩn, lưu được; hoàn tác trả lại số tuỳ chỉnh', async () => {
  const m = await mountMarker();
  m.tick(true);
  m.setSeconds('prep', 20);
  m.setSeconds('resp', 25);
  m.tick(false);
  assert.equal(await m.save(), true, 'bỏ tuỳ chỉnh rồi thì lưu được');
  assert.equal(m.server.refused.length, 0, `bộ máy không từ chối: ${JSON.stringify(m.server.refused)}`);
  const q1 = payloadItem(m.server.puts[0], 1);
  assert.equal(q1.prep_s, 45);
  assert.equal(q1.resp_s, 45);
  assert.equal(m.server.puts[0].custom_timing, undefined);

  m.undo();                   // một bước hoàn tác lấy lại cả dấu tick lẫn số giây tuỳ chỉnh
  assert.equal(m.custom.checked, true);
  assert.equal(await m.save(), true);
  const back = payloadItem(m.server.puts[m.server.puts.length - 1], 1);
  assert.equal(m.server.puts[m.server.puts.length - 1].custom_timing, true);
  assert.equal(back.prep_s, 20);
  assert.equal(back.resp_s, 25);

  m.redo();
  assert.equal(m.custom.checked, false);
  await m.save();
  assert.equal(payloadItem(m.server.puts[m.server.puts.length - 1], 1).resp_s, 45);
  assert.equal(m.server.refused.length, 0);
  m.done();
});

test('Trang đánh dấu: dấu tick lệch với bản nháp cũng không đưa số giây tuỳ chỉnh lên khi chưa bật tuỳ chỉnh', async () => {
  const m = await mountMarker();
  m.tick(true);
  m.setSeconds('resp', 25);
  m.custom.checked = false;   // ô tick đổi mà chưa kịp báo sự kiện
  await m.save();
  assert.equal(m.server.refused.length, 0, `bộ máy không từ chối: ${JSON.stringify(m.server.refused)}`);
  m.done();
});

test('Trang đánh dấu: tệp nạp lên đã lệch số giây mà không bật tuỳ chỉnh thì báo rõ ngay', async () => {
  const m = await mountMarker((f) => { f.items[2].prep_s = 20; });
  assert.match(m.errors.innerHTML, /Câu 3/, 'nêu câu nào');
  assert.match(m.errors.innerHTML, /chuẩn bị/i, 'nêu là thời gian chuẩn bị');
  m.done();
});

test('swMarker.validateDraft: số giây khác chuẩn mà không bật tuỳ chỉnh là lỗi chặn lưu, bật rồi thì không; prep_s 0 vẫn được', () => {
  const { TA } = loadSw(['js/domain/sw-marker.js']);
  const M = TA.swMarker;
  const mk = () => M.createDraft(M.DEFAULT_STRUCTURE, timingFile(TA), 'x');
  const d = mk();
  assert.equal(M.validateDraft(d, M.DEFAULT_STRUCTURE).ok, true);
  d.items['4'].resp_s = 20;
  d.items['5'].prep_s = 0;
  const v = M.validateDraft(d, M.DEFAULT_STRUCTURE);
  assert.equal(v.ok, false);
  assert.equal(v.errors.length, 1, 'chỉ câu 4 lệch; prep_s 0 vẫn được');
  assert.match(v.errors[0], /Câu 4/);
  assert.match(v.errors[0], /trả lời/i);
  assert.ok(/[À-ỹ]/.test(v.errors[0]));
  d.custom_timing = true;
  assert.equal(M.validateDraft(d, M.DEFAULT_STRUCTURE).ok, true);
});

test('Trang đánh dấu: tách đề lần đầu nói rõ đang tải mô hình nghe; mô hình sẵn sàng thì không nói thêm', async () => {
  for (const [asr, expectNote] of [
    [{ model: 'm', ready: false, downloading: true, total_mb: 484, done_mb: 200 }, true],
    [{ model: 'm', ready: true, downloading: false, total_mb: 484, done_mb: 484 }, false],
    [null, false],   // không gọi được trạng thái: không nói gì, việc tách vẫn chạy
  ]) {
    const m = await mountMarker();
    const note = m.root.querySelector('[data-mk-split-asr]');
    const stepEl = m.root.querySelector('[data-mk-split-step]');
    const get = m.TA.sw.api.get;
    const polls = [
      { state: 'running', job_id: 'j', done: 2, total: 10, step: 'Câu 5: chép lời câu hỏi' },
      { state: 'done', job_id: 'j', done: 10, total: 10, items: [] },
    ];
    const seen = [];
    m.TA.sw.api.get = async (p, o) => {
      if (p === '/asr') { if (!asr) throw new Error('lỗi'); return asr; }
      if (p.startsWith('/exam/split/')) { seen.push({ step: stepEl.textContent, note: note.textContent, hidden: note.hidden }); return polls.shift(); }
      return get(p, o);
    };
    m.TA.sw.api.post = async () => ({ state: 'running', job_id: 'j', done: 0, total: 10, step: 'Câu 3: chụp ảnh tranh' });
    m.env.win.setTimeout = (fn) => setImmediate(fn);
    await m.ctx.handlers['click [data-mk-split]']();
    const atTranscribe = seen[1];
    assert.match(atTranscribe.step, /chép lời câu hỏi/);
    if (expectNote) {
      assert.match(atTranscribe.note, /Đang tải mô hình nghe/);
      assert.match(atTranscribe.note, /200\/484 MB/);
      assert.equal(atTranscribe.hidden, false);
    } else {
      assert.equal(atTranscribe.note, '');
    }
    assert.equal(seen[0].note, '', 'bước chụp ảnh chưa cần mô hình nghe');
    m.done();
  }
});

test('swMarker: mergeLatest nhận ô tệp có thêm, giữ ô người học đã sửa hoặc xoá; applyAdopted vá bản chụp cũ', () => {
  const { TA } = loadSw(['js/domain/sw-marker.js']);
  const M = TA.swMarker;
  const file = timingFile(TA);
  file.items[0].text = { reference_text: 'cũ 1' };
  file.items[1].text = { question_text: 'cũ 2' };
  const base = M.fieldMap(file);
  const draft = M.createDraft(M.DEFAULT_STRUCTURE, file, 'x');
  draft.items['1'].text.reference_text = 'tôi sửa';       // người học sửa
  delete draft.items['2'].text.question_text;             // người học xoá
  const latest = clone(file);
  latest.items[0].text.reference_text = 'máy sửa';
  latest.items[1].text.question_text = 'máy sửa 2';
  latest.items[2].image = 'q3.png';
  latest.title = 'Tên mới';
  const snap = JSON.stringify(draft);
  const r = M.mergeLatest(base, latest, draft);
  assert.equal(JSON.stringify(draft), snap, 'không đổi đầu vào');
  assert.deepEqual([...r.adopted.map((a) => a.path)].sort(), ['3.image', 'title']);
  assert.equal(r.draft.items['1'].text.reference_text, 'tôi sửa');
  assert.equal(r.draft.items['2'].text.question_text, undefined);
  assert.equal(r.draft.items['3'].image, 'q3.png');
  assert.equal(r.draft.title, 'Tên mới');

  const none = M.mergeLatest(base, file, draft);
  assert.equal(none.adopted.length, 0);
  assert.equal(none.draft, draft, 'không có gì để nhận thì giữ nguyên bản nháp');

  const old = M.createDraft(M.DEFAULT_STRUCTURE, file, 'x');   // bản chụp cũ: chưa có ảnh
  const patched = M.applyAdopted(old, r.adopted);
  assert.equal(patched.items['3'].image, 'q3.png');
  const touched = M.createDraft(M.DEFAULT_STRUCTURE, file, 'x');
  touched.items['3'].image = 'khac.png';
  assert.equal(M.applyAdopted(touched, r.adopted).items['3'].image, 'khac.png', 'bản chụp có giá trị khác thì không đè');
});

test('swMarker.setCustomTiming: tắt thì về chuẩn (giữ prep_s 0), bật thì giữ số đang có; history.mapAll không đổi số bước', () => {
  const { TA } = loadSw(['js/domain/sw-marker.js']);
  const M = TA.swMarker;
  const d = M.createDraft(M.DEFAULT_STRUCTURE, timingFile(TA), 'x');
  d.custom_timing = true;
  d.items['1'].prep_s = 20; d.items['1'].resp_s = 25;
  d.items['2'].prep_s = 0;
  d.items['5'].prep_s = 10;
  const off = M.setCustomTiming(d, false, M.DEFAULT_STRUCTURE);
  assert.equal(off.custom_timing, false);
  assert.equal(off.items['1'].prep_s, 45);
  assert.equal(off.items['1'].resp_s, 45);
  assert.equal(off.items['2'].prep_s, 0, 'prep_s 0 là giá trị hợp lệ (video tự chạy phần chuẩn bị), không đổi');
  assert.equal(off.items['5'].prep_s, 3);
  assert.equal(M.validateDraft(off, M.DEFAULT_STRUCTURE).ok, true);
  assert.equal(d.items['1'].prep_s, 20, 'không đổi đầu vào');
  const on = M.setCustomTiming(d, true, M.DEFAULT_STRUCTURE);
  assert.equal(on.items['1'].prep_s, 20);

  const h = M.createHistory(5);
  h.push({ a: 1 }); h.push({ a: 2 });
  h.undo({ a: 3 });
  h.mapAll((s) => ({ ...s, b: 1 }));
  assert.deepEqual(JSON.parse(JSON.stringify(h.redo({ a: 2, b: 1 }))), { a: 3, b: 1 }, 'cả bản làm lại cũng được vá');
  assert.deepEqual(JSON.parse(JSON.stringify(h.undo({ a: 3, b: 1 }))), { a: 2, b: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(h.undo({ a: 2, b: 1 }))), { a: 1, b: 1 }, 'bản chụp hoàn tác cũng được vá');
});

// ============================================================================
// Vòng soát thứ hai
// ============================================================================

test('Trang đánh dấu: lần lưu trước còn chạy mà người học đã xoá chữ vừa lưu thì chữ đó không quay lại', async () => {
  const m = await mountMarker();
  const put = m.TA.sw.api.put;
  const gate = deferred();
  const started = deferred();
  let first = true;
  m.TA.sw.api.put = async (p, body, o) => {
    if (!first) return put(p, body, o);
    first = false;
    const r = await put(p, body, o);   // tệp đã nhận chữ, phản hồi thì chưa về
    started.resolve();
    await gate.promise;
    return r;
  };
  m.type('reference_text', 'X');
  const a = m.save();
  await started.promise;
  m.type('reference_text', '');
  const b = m.save();
  await tick();
  gate.resolve();
  await Promise.all([a, b]);
  const last = m.server.puts[m.server.puts.length - 1];
  assert.equal(payloadItem(last, 1).text, undefined, 'chữ đã xoá không quay lại');
  m.done();
});

test('Trang đánh dấu: tệp chưa có tên, tên đổi ở thư viện sau đó vẫn được nhận', async () => {
  const m = await mountMarker((f) => { delete f.title; });
  m.server.file.title = 'Tên mới từ thư viện';
  m.type('reference_text', 'gõ');
  await m.save();
  assert.equal(m.server.puts[0].title, 'Tên mới từ thư viện');
  m.done();
});

test('Trang đánh dấu: sửa số giây chuẩn bị không vẽ lại khung soạn (để phím Tab sang được ô kế tiếp)', async () => {
  const m = await mountMarker();
  m.tick(true);
  const before = m.box.writes;
  const input = { value: '200' };
  m.ctx.handlers['change [data-mk-prep-s]']({}, input);
  assert.equal(m.box.writes, before, 'khung soạn không bị vẽ lại');
  assert.equal(input.value, '120', 'ô hiện đúng số đã chặn trong khoảng');
  assert.equal(await m.save(), true);
  assert.equal(payloadItem(m.server.puts[0], 1).prep_s, 120);
  m.done();
});

test('Trang đánh dấu: chép lời bằng Whisper nói rõ đang tải mô hình nghe; mô hình sẵn sàng hoặc hỏi lỗi thì không nói', async () => {
  for (const [asr, expectNote] of [
    [{ model: 'm', ready: false, downloading: true, total_mb: 484, done_mb: 100 }, true],
    [{ model: 'm', ready: true, downloading: false, total_mb: 484, done_mb: 484 }, false],
    [null, false],
  ]) {
    const m = await mountMarker();
    const notes = m.root.querySelector('[data-mk-notes]');
    let html = '';
    Object.defineProperty(notes, 'innerHTML', { get: () => html, set(v) { html = v; } });
    const get = m.TA.sw.api.get;
    m.TA.sw.api.get = async (p, o) => {
      if (p === '/asr') { if (!asr) throw new Error('lỗi'); return asr; }
      return get(p, o);
    };
    const gate = deferred();
    m.TA.sw.api.post = async (p) => {
      if (p !== '/exam/transcribe') throw new Error(`POST lạ ${p}`);
      await gate.promise;
      return { text: 'Chữ chép' };
    };
    const run = m.ctx.handlers['click [data-mk-transcribe]']({}, { dataset: { mkTranscribe: 'prompt' } });
    await until(() => expectNote ? /mô hình nghe/.test(html) : true, 1000);
    await tick();
    if (expectNote) assert.match(html, /Đang tải mô hình nghe[^<]*100\/484 MB/, `phải nói đang tải mô hình: ${html}`);
    else assert.ok(!/mô hình nghe/.test(html), `không được nhắc mô hình: ${html}`);
    gate.resolve();
    await run;
    m.done();
  }
});

test('swMarker.splitAsrNoter: hỏi lỗi hoặc quá chậm thì bỏ dòng cũ, không đứng việc tách', async () => {
  const { TA } = loadSw(['js/domain/sw-marker.js'], { timeoutShim: () => 0 });
  const M = TA.swMarker;
  const dl = { ready: false, downloading: true, total_mb: 484, done_mb: 120 };
  let mode = 'ok';
  const noter = M.splitAsrNoter(() => (mode === 'ok' ? Promise.resolve(dl) : mode === 'fail' ? Promise.reject(new Error('x')) : new Promise(() => {})));
  assert.match(await noter('Câu 5: chép lời câu hỏi'), /120\/484 MB/);
  mode = 'fail';
  assert.equal(await noter('Câu 5: chép lời câu hỏi'), '', 'lỗi thì không giữ chữ cũ');
  mode = 'ok';
  await noter('Câu 5: chép lời câu hỏi');
  mode = 'hang';
  assert.equal(await noter('Câu 5: chép lời câu hỏi'), '', 'treo thì bỏ qua, không đợi mãi');
});

test('Tách đề: đọc lại tệp hỏng thoáng qua thì thử lại, vẫn ghi được kết quả', async () => {
  const { TA, server } = loadLibrary();
  const v1 = timingFile(TA);
  server.file = (n) => (n === 2 ? new Error('bộ máy bận') : { exists: true, data: v1 });
  server.split = [{ ...DONE_JOB }];
  await TA.swLibrary.runSplitJob('de-video');
  assert.equal(server.puts.length, 1, 'đã ghi sau khi thử lại');
  assert.equal(TA.swLibrary.splitJobState('de-video').tone, '');
});
