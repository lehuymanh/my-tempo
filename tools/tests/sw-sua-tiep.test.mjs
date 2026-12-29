/**
 * Sửa tiếp (đợt 2, vòng 2): bản dở cũ không đè lên tệp đã đổi ở nơi khác; xoá/đổi mã đề thì bỏ bản dở; hoàn tác lúc vừa khôi phục;
 * lời báo xuất gói đề; tiêu điểm khi đổi ô giây.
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
const clone = (x) => JSON.parse(JSON.stringify(x));
const KEY = 'nhip-sw-marker-draft:de-video';

function fakeEl(name = 'el') {
  const listeners = {};
  const kids = new Map();
  const attrs = {};
  return {
    name, hidden: false, innerHTML: '', textContent: '', title: '', className: '', value: '', checked: false, disabled: false,
    style: {}, dataset: {}, offsetLeft: 0, offsetTop: 0, isConnected: true, tagName: 'DIV',
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    hasAttribute(k) { return k in attrs; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(ev, fn, opts) { (listeners[ev] ||= []).push({ fn, once: !!(opts && opts.once) }); },
    removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((l) => l.fn !== fn); },
    fire(ev, arg = {}) {
      for (const l of [...(listeners[ev] || [])]) {
        if (l.once) this.removeEventListener(ev, l.fn);
        l.fn(arg);
      }
    },
    querySelector(sel) { if (!kids.has(sel)) kids.set(sel, fakeEl(sel)); return kids.get(sel); },
    querySelectorAll() { return []; },
    appendChild() {}, contains: () => true, focus() {}, blur() { this.blurred = true; }, closest: () => null,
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

function loadSw(extra, { timeoutShim = (ms) => ms, store = new Map(), setItemFails = false } = {}) {
  const winListeners = {};
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: fakeDocument(),
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { if (setItemFails) throw new Error('đầy'); store.set(k, String(v)); },
      removeItem: (k) => store.delete(k),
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
  return { TA: win.TA, win, winListeners, toasts, store };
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

function timingFile(TA) {
  const S = TA.swMarker.DEFAULT_STRUCTURE.questions;
  const items = [];
  for (let q = 1; q <= 11; q++) {
    items.push({ q, task: S[q].task, play: [[q * 10, q * 10 + 5]], prep_s: S[q].prep_s, resp_s: S[q].resp_s });
  }
  return { video: 'de.mp4', title: 'Đề thử', items };
}

/** Mở trang đánh dấu. file: null = video chưa có mốc. */
async function mountMarker({ file = 'full', store, timeoutShim, setItemFails, putImpl, extraGet } = {}) {
  const env = loadSw(['js/domain/sw-marker.js', 'js/features/sw-marker.js'], { store, timeoutShim, setItemFails });
  const { TA } = env;
  const server = { file: file === 'full' ? timingFile(TA) : file, puts: [], warnings: [] };
  TA.sw.api.get = async (p, o) => {
    if (extraGet) { const r = await extraGet(p, o); if (r !== undefined) return r; }
    if (p === '/config') return { structure: null };
    if (p === '/exams') return [{ id: 'de-video', title: 'Đề thử', video: 'de.mp4' }];
    if (p === '/exam/timing') {
      return server.file ? { exists: true, video: 'de.mp4', data: clone(server.file) } : { exists: false, video: 'de.mp4', data: null };
    }
    throw new Error(`GET lạ ${p}`);
  };
  TA.sw.api.put = putImpl ? (p, body) => putImpl(server, p, body) : async (p, body) => {
    server.puts.push(clone(body));
    server.file = clone(body);
    return { saved: true, warnings: server.warnings };
  };
  const page = TA.registry.pages().find((x) => x.id === 'sw-marker');
  const ctx = fakePageCtx({ id: 'de-video' }, {});
  const root = fakeEl('root');
  const editor = root.querySelector('[data-mk-editor]');
  let editorHtml = '';
  const box = { writes: 0 };
  Object.defineProperty(editor, 'innerHTML', { get: () => editorHtml, set(v) { box.writes += 1; editorHtml = v; } });
  const html = (sel) => {
    const el = root.querySelector(sel);
    let v = '';
    Object.defineProperty(el, 'innerHTML', { get: () => v, set(x) { v = String(x); } });
    return el;
  };
  const notes = html('[data-mk-notes]');
  const errorsBox = html('[data-mk-errors]');
  const restore = html('[data-mk-restore]');
  const video = root.querySelector('[data-mk-video]');
  video.currentTime = 0;
  page.mount(root, ctx);
  assert.ok(await until(() => box.writes > 0), 'trang đã nạp xong');
  await tick();
  const h = ctx.handlers;
  const status = root.querySelector('[data-mk-save-status]');
  return {
    TA, env, ctx, server, root, box, notes, errorsBox, restore, video, status, editor,
    h, store: env.store,
    save: () => h['click [data-mk-save]'](),
    undo: () => h['click [data-mk-undo]'](),
    mark(kind, from, to) {
      video.currentTime = from;
      h['click [data-mk-seg-start]']({}, { dataset: { mkSegStart: kind } });
      video.currentTime = to;
      h['click [data-mk-seg-end]']({}, { dataset: { mkSegEnd: kind } });
    },
    selectQ: (q) => h['click [data-mk-q]']({}, { dataset: { mkQ: String(q) } }),
    type(key, value) {
      const area = { dataset: { mkText: key }, value };
      h['focusin [data-mk-text]']({}, area);
      h['input [data-mk-text]']({}, area);
    },
    done() { ctx.runCleanups(); },
  };
}

// ============================================================================
// 2. Bản dở được giữ trên máy
// ============================================================================

// ============================================================================
// Bản dở cũ không đè lên tệp đã đổi ở nơi khác
// ============================================================================

test('Bản dở cũ: tệp đã đổi ở nơi khác (tách đề, đổi tên, sửa đoạn) thì không tự đè lên, hỏi người học', async () => {
  const store = new Map();
  const a = await mountMarker({ store });
  a.selectQ(6);
  a.mark('play', 61, 62);            // chồng lên đoạn cũ: bản nháp sai, giữ trên máy
  assert.ok(store.has(KEY));
  const kept = JSON.parse(store.get(KEY));
  a.done();

  // Nơi khác sửa tệp: ảnh câu 3, đổi tên, đổi cuối đoạn câu 1, chữ câu 6
  const edited = clone(a.server.file);
  edited.title = 'Tên đã đổi nơi khác';
  edited.items[0].play = [[10, 15.5]];
  edited.items[2].image = 'dem_assets/q3-aaaa1111.png';
  edited.items[5].text = { question_text: 'Chữ mới' };
  const b = await mountMarker({ store, file: edited });
  assert.match(b.restore.innerHTML, /đã được sửa ở nơi khác/, 'nói rõ vì sao chưa tự lấy lại');
  assert.ok(b.h['click [data-mk-take-draft]'], 'có nút lấy lại bản dở');
  assert.ok(b.h['click [data-mk-discard-draft]'], 'có nút bỏ bản dở');
  // Chưa chọn thì không được ghi gì vào tệp
  await tick();
  assert.equal(b.server.puts.length, 0, 'chưa tự lưu đè');
  assert.ok(store.has(KEY), 'bản dở vẫn còn trên máy cho tới khi người học chọn');
  assert.ok(kept.from !== undefined, 'bản dở ghi kèm dấu của tệp mà nó dựa vào');

  // Bỏ là mất hẳn (chưa vào lịch sử hoàn tác): phải hỏi; trả lời Huỷ thì bản dở còn nguyên
  const hoi = [];
  b.TA.ui.confirm = async (o) => { hoi.push(o); return false; };
  b.h['click [data-mk-discard-draft]']();
  await tick(); await tick();
  assert.equal(hoi.length, 1, 'hỏi trước khi bỏ');
  assert.ok(hoi[0].danger);
  assert.ok(store.has(KEY), 'Huỷ thì bản dở còn nguyên');
  assert.match(b.restore.innerHTML, /data-mk-take-draft/, 'vẫn còn đường lấy lại');
  b.TA.ui.confirm = async () => true;
  // Bỏ: giữ nguyên tệp mới
  b.h['click [data-mk-discard-draft]']();
  await tick(); await tick();
  assert.equal(store.has(KEY), false);
  assert.equal(b.restore.innerHTML, '');
  assert.equal(b.server.puts.length, 0);
  b.done();
});

test('Bản dở cũ: người học chọn lấy lại thì phần tệp mới (tên, ảnh) vẫn được giữ cùng phần người học sửa', async () => {
  const store = new Map();
  const a = await mountMarker({ store });
  a.selectQ(6);
  a.mark('play', 66, 68);            // người học chủ ý sửa câu 6
  const keptPlay = JSON.parse(store.get(KEY)).draft.items['6'].play;
  a.done();
  const edited = clone(a.server.file);
  edited.title = 'Tên đã đổi nơi khác';
  edited.items[2].image = 'dem_assets/q3-aaaa1111.png';
  const b = await mountMarker({ store, file: edited });
  assert.ok(b.h['click [data-mk-take-draft]'], 'có nút lấy lại');
  b.h['click [data-mk-take-draft]']();
  assert.equal(await b.save(), true);
  const put = b.server.puts.at(-1);
  assert.equal(put.title, 'Tên đã đổi nơi khác');
  assert.equal(put.items[2].image, 'dem_assets/q3-aaaa1111.png');
  assert.deepEqual(put.items[5].play, keptPlay);
  b.done();
});

test('Bản dở: tệp không đổi từ lúc giữ thì vẫn tự lấy lại như trước', async () => {
  const store = new Map();
  const a = await mountMarker({ store });
  a.selectQ(1);
  a.mark('play', 12, 13);
  a.done();
  const b = await mountMarker({ store });
  assert.match(b.restore.innerHTML, /Đã lấy lại bản đánh dấu dở/);
  assert.doesNotMatch(b.restore.innerHTML, /đã được sửa ở nơi khác/);
  b.done();
});

// ============================================================================
// Hoàn tác lúc vừa khôi phục
// ============================================================================

test('Hoàn tác về bản trước khi khôi phục thì dòng "Đã lấy lại bản dở" biến mất, làm lại thì hiện lại', async () => {
  const store = new Map();
  const a = await mountMarker({ file: null, store });
  a.selectQ(5);
  a.mark('play', 10, 14);
  a.done();
  const b = await mountMarker({ file: null, store });
  assert.match(b.restore.innerHTML, /Đã lấy lại/);
  b.undo();
  assert.equal(b.restore.innerHTML, '', 'bản dở đã bị bỏ nên dòng nói đã lấy lại không còn');
  b.h['click [data-mk-redo]']();
  assert.match(b.restore.innerHTML, /Đã lấy lại/);
  b.done();
});

// ============================================================================
// Lời báo xuất gói đề
// ============================================================================

test('Lời báo xuất gói đề không lặp tên mục "xuất gói đề:" trong từng dòng', () => {
  const { TA } = loadSw(['js/domain/sw-marker.js']);
  const M = TA.swMarker;
  assert.equal(M.plainExportError('xuất gói đề: câu 1: chưa có đoạn văn để đọc'), 'câu 1: chưa có đoạn văn để đọc');
  assert.equal(M.plainExportError('Xuất gói đề: câu 2: thiếu (reference_text)'), 'câu 2: thiếu');
  assert.equal(M.plainExportError('câu 3: chưa có chữ'), 'câu 3: chưa có chữ');
});

// ============================================================================
// Đổi giây rồi Tab/bấm sang ô khác: trang chưa đổi DOM ngay lúc ô mất con trỏ
// ============================================================================

test('Đổi số giây lúc rời ô: bản nháp đổi ngay, còn phần vẽ lại để sau lượt xử lý (không kéo con trỏ về ô cũ)', async () => {
  const m = await mountMarker();
  m.root.querySelector('[data-mk-custom]').checked = true;
  m.h['change [data-mk-custom]']();
  const sub = m.editor.querySelector('[data-mk-qsub]');
  sub.textContent = '';
  m.h['change [data-mk-prep-s]']({}, { value: '33' });
  assert.equal(sub.textContent, '', 'chưa vẽ lại trong lúc trình duyệt còn đang chuyển con trỏ sang ô kế');
  m.h['change [data-mk-resp-s]']({}, { value: '70' });
  await new Promise((r) => realSetTimeout(r, 30));
  assert.match(sub.textContent, /Chuẩn bị 33s · Trả lời 70s/);
  assert.equal(await m.save(), true);
  const put = m.server.puts.at(-1);
  assert.equal(put.items[0].prep_s, 33);
  assert.equal(put.items[0].resp_s, 70);
  m.done();
});

test('Đổi số giây rồi lưu ngay: bản nháp đã có số mới dù phần vẽ lại chưa chạy', async () => {
  const m = await mountMarker();
  m.root.querySelector('[data-mk-custom]').checked = true;
  m.h['change [data-mk-custom]']();
  m.h['change [data-mk-prep-s]']({}, { value: '12' });
  assert.equal(await m.save(), true);
  assert.equal(m.server.puts.at(-1).items[0].prep_s, 12);
  m.done();
});
