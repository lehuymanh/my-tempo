/**
 * v7-0 (docs/luu-tru/ke-hoach-v7.md mục 2.1, dòng 1–4): trang Nói & Viết, tab "Thư viện & Thêm đề" không làm mất dữ liệu khi
 * đổi tab con của #/sw, khi trang vẽ lại (store.update) hay khi rời trang rồi quay lại. Mỗi lần như vậy sw.js chạy dọn
 * dẹp của panel rồi gắn panel mới (DOM mới); test mô phỏng đúng việc đó: gỡ panel (chạy cleanup) rồi gắn lại với DOM mới
 * trong cùng vm (trạng thái cấp module còn nguyên, như trong trình duyệt).
 *   1. Tải video Speaking lên: không bị huỷ; quay lại thì thanh tiến độ gắn lại; ctx.guard hỏi khi rời lúc đang tải.
 *   2. Ô link YouTube, tên đề và hàng tệp Writing còn nguyên.
 *   3. Gửi link YouTube rồi rời trang trước khi có job_id: job_id vẫn được nhớ, quay lại thì theo dõi tiếp.
 *   4. Nhập đề Writing đang gửi rồi rời trang: toast "Đã thêm đề …" kèm lối tới đề.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const realSetTimeout = setTimeout;

const FILES = [
  'js/core/namespace.js',
  'js/core/utils.js',
  'js/core/html.js',
  'js/core/icons.js',
  'js/core/events.js',
  'js/core/registry.js',
  'js/core/router.js',
  'js/core/sw.js',
  'js/domain/sw.js',
  'js/domain/sw-queue.js',
  'js/features/sw.js',
  'js/features/sw-library.js',
];

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
  };
}

/** Phần tử DOM giả tối thiểu, có bắt sự kiện để "chọn tệp", "gửi form". */
function node(extra = {}) {
  const listeners = {};
  const attrs = {};
  return {
    innerHTML: '', textContent: '', value: '', hidden: false, disabled: false, readOnly: false, className: '',
    dataset: {}, style: {}, files: null,
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    removeAttribute(k) { delete attrs[k]; },
    focus() {}, select() {}, contains: () => false,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); },
    fire(ev, e = {}) { for (const fn of [...(listeners[ev] || [])]) fn({ preventDefault() {}, ...e }); },
    ...extra,
  };
}

class FakeTarget {
  constructor() { this._l = {}; }
  addEventListener(t, fn) { (this._l[t] ||= []).push(fn); }
  removeEventListener(t, fn) { this._l[t] = (this._l[t] || []).filter((f) => f !== fn); }
  _emit(t, e = {}) {
    if (typeof this[`on${t}`] === 'function') this[`on${t}`](e);
    for (const fn of [...(this._l[t] || [])]) fn(e);
  }
}

function fakeXhrClass(list) {
  return class FakeXHR extends FakeTarget {
    constructor() { super(); this.upload = new FakeTarget(); this.aborted = false; this.status = 0; this.responseText = ''; list.push(this); }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader() {}
    send(body) { this.body = body; }
    abort() { this.aborted = true; this._emit('abort'); }
    _progress(loaded, total) { this.upload._emit('progress', { lengthComputable: true, loaded, total }); }
    _respond(status, body) { this.status = status; this.responseText = JSON.stringify(body); this._emit('load'); }
  };
}

class FakeFormData {
  constructor() { this.entries = []; }
  append(k, v, name) { this.entries.push([k, v, name]); }
}

function load() {
  const xhrs = [];
  const doc = node({
    documentElement: {},
    title: '',
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    getElementById: () => null,
  });
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: doc,
    localStorage: makeStorage(),
    sessionStorage: makeStorage(),
    navigator: {},
    performance,
    scrollY: 0,
    scrollTo() {},
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    XMLHttpRequest: fakeXhrClass(xhrs),
    FormData: FakeFormData,
    URL, URLSearchParams, AbortController, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    // Thăm dò YouTube (800 ms) chạy nhanh cho test.
    setTimeout: (fn, ms, ...a) => realSetTimeout(fn, Math.min(Number(ms) || 0, 20), ...a),
    clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  const toasts = [];
  const navigations = [];
  win.TA.ui = { toast: (msg, opts) => toasts.push({ msg: String(msg), opts: opts || {} }), confirm: async () => true };
  win.TA.router.navigate = (to) => navigations.push(to);
  const calls = { get: [], post: [] };
  win.TA.sw.api.get = async (p) => {
    calls.get.push(p);
    if (p === '/videos/capabilities') return { max_upload_mb: 500, youtube: { available: true } };
    if (p === '/exams') return [];
    if (p.startsWith('/videos/jobs/')) return { state: 'downloading', progress: 0.25 };
    return {};
  };
  return { TA: win.TA, win, xhrs, toasts, navigations, calls };
}

/** Gắn panel thư viện với DOM mới (như sw.js mountTab); unmount chạy dọn dẹp như khi đổi tab con / vẽ lại / rời trang. */
function mountLibrary(env) {
  const nodes = new Map();
  const root = {
    querySelector(sel) {
      if (!nodes.has(sel)) nodes.set(sel, node());
      return nodes.get(sel);
    },
    querySelectorAll: () => [],
  };
  const handlers = new Map();
  const cleanups = [];
  const ctx = {
    query: {},
    guardFn: null,
    cleanup(fn) { cleanups.push(fn); },
    on(event, selector, fn) { handlers.set(`${event}:${selector}`, fn); },
    guard(fn) { ctx.guardFn = fn; },
  };
  env.TA.sw.sections().find((s) => s.id === 'library').mount(root, ctx);
  return {
    el: (sel) => root.querySelector(sel),
    handler: (key) => handlers.get(key),
    ctx,
    unmount: () => cleanups.splice(0).forEach((fn) => fn()),
  };
}

const until = async (cond, ms = 2000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('hết thời gian chờ');
    await new Promise((r) => realSetTimeout(r, 5));
  }
};
const settle = () => new Promise((r) => realSetTimeout(r, 30));

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

test('v7-0 #1: tải video Speaking lên không bị huỷ khi đổi tab con; quay lại thì gắn lại tiến độ; ctx.guard hỏi khi rời', async () => {
  const env = load();
  const MB = 1048576;
  const a = mountLibrary(env);
  await settle(); // nạp giới hạn tải lên (capabilities)
  const input = a.el('[data-sw-video-file]');
  input.files = [{ name: 'de-speaking.mp4', size: 10 * MB, type: 'video/mp4' }];
  input.fire('change');
  assert.equal(env.xhrs.length, 1, 'phải bắt đầu một lượt tải lên');
  const xhr = env.xhrs[0];
  xhr._progress(5 * MB, 10 * MB);
  assert.match(a.el('[data-sw-video-status]').textContent, /50%/);

  a.unmount(); // đổi sang tab con "Bài đã làm"
  assert.equal(xhr.aborted, false, 'đổi tab con không được huỷ lượt tải lên');
  xhr._progress(6 * MB, 10 * MB); // tiến độ vẫn chạy khi panel không hiện

  const b = mountLibrary(env); // quay lại tab "Thư viện & Thêm đề"
  const bar = b.el('[data-sw-video-progress]');
  assert.equal(bar.hidden, false, 'thanh tiến độ phải hiện lại');
  assert.ok(Math.abs(bar.value - 0.6) < 1e-9, `tiến độ phải là 60%, nhận ${bar.value}`);
  assert.match(b.el('[data-sw-video-status]').textContent, /60%/);
  assert.equal(b.el('[data-sw-video-cancel]').hidden, false, 'nút Huỷ phải hiện lại');
  xhr._progress(8 * MB, 10 * MB);
  assert.match(b.el('[data-sw-video-status]').textContent, /80%/, 'panel mới nhận tiếp tiến độ');
  assert.equal(typeof b.ctx.guardFn, 'function', 'phải đặt ctx.guard');
  assert.match(String(b.ctx.guardFn('/vocab') || ''), /đang tải lên/i, 'rời #/sw lúc đang tải phải hỏi lại');

  xhr._respond(200, { exam_id: 'video:de', title: 'Đề Speaking', auto_marks: { status: 'saved', message: 'Đã tự đánh dấu mốc xong.' } });
  await settle();
  assert.match(b.el('[data-sw-video-status]').textContent, /Đã thêm "Đề Speaking"/);
  assert.equal(b.el('[data-sw-video-progress]').hidden, true);
  assert.equal(b.ctx.guardFn('/vocab'), null, 'tải xong thì không hỏi nữa');
  b.unmount();
});

test('v7-0 #2: ô link YouTube, tên đề và hàng tệp Writing còn sau khi đổi tab con / vẽ lại / quay lại', async () => {
  const env = load();
  const a = mountLibrary(env);
  a.el('[data-sw-yt-url]').value = 'https://www.youtube.com/watch?v=abc123';
  a.el('[data-sw-yt-quality]').value = 'best';
  a.el('[data-sw-writing-title]').value = 'Đề Writing tháng 12';
  const wInput = a.el('[data-sw-writing-file]');
  wInput.files = [{ name: 'de-writing.docx', type: '', size: 100 }, { name: 'tranh-q1.png', type: 'image/png', size: 50 }];
  wInput.fire('change');
  assert.match(a.el('[data-sw-writing-files]').innerHTML, /de-writing\.docx/);
  a.unmount();

  for (let round = 0; round < 2; round++) { // đổi tab con rồi quay lại; rồi trang vẽ lại lần nữa
    const b = mountLibrary(env);
    assert.equal(b.el('[data-sw-yt-url]').value, 'https://www.youtube.com/watch?v=abc123', 'link YouTube đang dán phải còn');
    assert.equal(b.el('[data-sw-yt-quality]').value, 'best', 'chất lượng đã chọn phải còn');
    assert.equal(b.el('[data-sw-writing-title]').value, 'Đề Writing tháng 12', 'tên đề Writing phải còn');
    const list = b.el('[data-sw-writing-files]');
    assert.equal(list.hidden, false, 'hàng tệp Writing phải hiện');
    assert.match(list.innerHTML, /de-writing\.docx/);
    assert.match(list.innerHTML, /tranh-q1\.png/);
    assert.equal(b.el('[data-sw-writing-submit]').disabled, false, 'nút Tạo đề phải bấm được');
    b.unmount();
  }
});

test('v7-0 #3: gửi link YouTube rồi rời trang trước khi có job_id → job_id vẫn được nhớ, quay lại thì theo dõi tiếp', async () => {
  const env = load();
  const pending = deferred();
  env.TA.sw.api.post = (p, body) => {
    env.calls.post.push({ p, body });
    return p === '/videos/import-youtube' ? pending.promise : Promise.resolve({});
  };
  const a = mountLibrary(env);
  a.el('[data-sw-yt-url]').value = 'https://www.youtube.com/watch?v=abc123';
  a.el('[data-sw-yt-form]').fire('submit');
  assert.equal(env.calls.post.length, 1, 'phải gửi link cho bộ máy');
  a.unmount(); // rời trang khi máy chủ chưa trả job_id

  pending.resolve({ job_id: 'job-42' });
  await settle();
  assert.equal(env.win.sessionStorage.getItem('nhip.sw.ytJob'), 'job-42', 'job_id phải được lưu ngay cả khi đã rời trang');

  const b = mountLibrary(env); // quay lại
  await until(() => env.calls.get.includes('/videos/jobs/job-42'));
  await until(() => /25%/.test(b.el('[data-sw-video-status]').textContent));
  assert.equal(b.el('[data-sw-yt-cancel]').hidden, false, 'nút Huỷ lượt tải YouTube phải hiện');
  assert.equal(b.el('[data-sw-yt-submit]').disabled, true, 'không cho gửi trùng khi lượt cũ còn chạy');
  b.unmount();
});

test('v7-0 #4: nhập đề Writing đang gửi rồi rời trang → toast "Đã thêm đề …" kèm lối tới đề', async () => {
  const env = load();
  const pending = deferred();
  env.TA.sw.api.post = (p) => (p === '/writing/import' ? pending.promise : Promise.resolve({}));
  const a = mountLibrary(env);
  a.el('[data-sw-writing-title]').value = 'Đề tháng 12';
  const wInput = a.el('[data-sw-writing-file]');
  wInput.files = [{ name: 'de-writing.docx', type: '', size: 100 }];
  wInput.fire('change');
  a.handler('click:[data-sw-writing-submit]')({}, a.el('[data-sw-writing-submit]'));
  a.unmount(); // rời trang khi bộ máy còn đang dựng bản nháp

  pending.resolve({ exam_id: 'writing:de-thang-12', ok: false, errors: [] });
  await settle();
  const t = env.toasts.find((x) => /Đã thêm đề/.test(x.msg));
  assert.ok(t, `phải báo bằng toast, nhận: ${JSON.stringify(env.toasts.map((x) => x.msg))}`);
  assert.match(t.msg, /Đề tháng 12/);
  assert.deepEqual(env.navigations, [], 'không tự kéo người học sang trang khác khi đã rời trang');
  assert.ok(t.opts.action && typeof t.opts.action.run === 'function', 'toast phải có lối tới đề');
  t.opts.action.run();
  assert.deepEqual(env.navigations, ['/sw/writing/writing%3Ade-thang-12/edit']);

  const b = mountLibrary(env); // quay lại: tệp đã gửi thành đề không còn treo trong hàng chờ
  assert.equal(b.el('[data-sw-writing-files]').hidden, true);
  assert.equal(b.el('[data-sw-writing-title]').value, '');
  b.unmount();
});
