/** Kiểm thử trang đánh dấu chỗ bắt đầu câu đợt 2: bản dở, thông báo, phím Space, tự lưu và nút Làm bài/Xem thử. */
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

test('Bản dở: mốc chưa đủ 11 câu được giữ trên máy, nói rõ, và rời trang không còn doạ mất mốc', async () => {
  const m = await mountMarker({ file: null });
  m.selectQ(5);
  m.mark('play', 10, 14);
  m.selectQ(6);
  m.mark('play', 20, 24);
  m.selectQ(7);
  m.mark('play', 30, 34);
  m.type('question_text', 'Câu hỏi bảy');
  assert.ok(m.store.has(KEY), 'bản dở nằm trong trình duyệt ngay sau khi sửa, chưa cần chờ lưu');
  assert.equal(await m.save(), false, 'chưa đủ 11 câu thì không lưu được vào đề');
  assert.match(m.status.textContent, /Đang giữ bản dở trên máy \(3\/11 câu\)/);
  assert.equal(m.ctx.guardFn(), null, 'đã giữ trên máy nên rời trang không cần hỏi');
  const rec = JSON.parse(m.store.get(KEY));
  assert.equal(rec.draft.items['7'].text.question_text, 'Câu hỏi bảy');
  m.done();
});

test('Bản dở: giữ không được (trình duyệt chặn) thì vẫn báo chưa lưu và vẫn hỏi trước khi rời trang', async () => {
  const m = await mountMarker({ file: null, setItemFails: true });
  m.selectQ(5);
  m.mark('play', 10, 14);
  await m.save();
  assert.match(m.status.textContent, /Chưa lưu \(1\/11 câu\)/);
  assert.ok(m.ctx.guardFn(), 'không giữ được thì phải hỏi trước khi rời');
  m.done();
});

test('Bản dở: mở lại trang thì tự lấy lại, nói một dòng, có nút bỏ; bỏ rồi hoàn tác được', async () => {
  const store = new Map();
  const a = await mountMarker({ file: null, store });
  a.selectQ(5);
  a.mark('play', 10, 14);
  a.selectQ(6);
  a.mark('play', 20, 24);
  a.done();

  const b = await mountMarker({ file: null, store });
  assert.match(b.restore.innerHTML, /bản dở/);
  assert.match(b.restore.innerHTML, /Bỏ bản dở/);
  assert.doesNotMatch(b.restore.innerHTML, /lấy lại bản đã lưu/, 'chưa có tệp đã lưu thì chỉ "Bỏ bản dở"');
  assert.match(b.status.textContent, /Đang giữ bản dở trên máy \(2\/11 câu\)/);
  assert.ok(b.h['click [data-mk-discard-draft]'], 'có nút bỏ bản dở');

  b.h['click [data-mk-discard-draft]']();
  await tick();
  assert.equal(b.store.has(KEY), false, 'bỏ rồi thì bản dở không còn trên máy');
  assert.equal(b.restore.innerHTML, '');
  assert.match(b.status.textContent, /Chưa có chỗ bắt đầu câu|Đã lưu/);

  b.undo();   // đổi ý
  assert.ok(b.store.has(KEY), 'hoàn tác thì bản dở quay lại và được giữ lại');
  assert.equal(JSON.parse(b.store.get(KEY)).draft.items['5'].play.length, 1);
  b.done();
});

test('Bản dở: có tệp đã lưu thì nút ghi "Bỏ bản dở, lấy lại bản đã lưu" và bỏ là về đúng bản đã lưu', async () => {
  const store = new Map();
  const a = await mountMarker({ store });   // tệp đủ 11 câu
  a.selectQ(1);
  a.mark('play', 12, 13);                    // chồng lên đoạn cũ 10–15: bản nháp sai, không lưu được
  assert.ok(store.has(KEY));
  await a.save();
  a.done();

  const b = await mountMarker({ store });
  assert.match(b.restore.innerHTML, /Bỏ bản dở, lấy lại bản đã lưu/);
  b.h['click [data-mk-discard-draft]']();
  await tick();
  assert.equal(store.has(KEY), false);
  assert.equal(b.restore.innerHTML, '');
  assert.equal(await b.save(), true, 'bỏ bản dở chồng đoạn thì quay về bản 11 câu hợp lệ và lưu được');
  assert.deepEqual(b.server.file.items.find((i) => i.q === 1).play, [[10, 15]]);
  b.done();
});

test('Bản dở: lưu được vào đề thì bản dở trên máy được xoá; bản dở y hệt bản đã lưu thì không hỏi gì', async () => {
  const store = new Map();
  const a = await mountMarker({ store });
  a.type('reference_text', 'Chữ mới');
  assert.ok(store.has(KEY));
  assert.equal(await a.save(), true);
  assert.equal(store.has(KEY), false, 'lưu xong thì bỏ bản dở');
  a.done();

  const rec = { v: 1, tab: 'khac', at: Date.now(), draft: null };
  const b = await mountMarker({ store });
  rec.draft = clone(b.server.file);   // bản dở trùng hệt bản đã lưu
  rec.draft.items = Object.fromEntries(rec.draft.items.map((i) => [String(i.q), { ...i, text: i.text || {}, sample_answer: [], teacher_review: [] }]));
  b.done();
  store.set(KEY, JSON.stringify(rec));
  const c = await mountMarker({ store });
  assert.equal(c.restore.innerHTML, '', 'trùng bản đã lưu thì không nói gì');
  assert.equal(store.has(KEY), false, 'và dọn đi');
  c.done();
});

test('Bản dở: hai cửa sổ, cửa sổ cũ không ghi đè bản dở mới hơn của cửa sổ kia mà không nói', async () => {
  const store = new Map();
  const a = await mountMarker({ file: null, store });
  a.selectQ(5);
  a.mark('play', 10, 14);
  const mine = JSON.parse(store.get(KEY));
  store.set(KEY, JSON.stringify({ ...mine, tab: 'cua-so-khac', at: mine.at + 5000, draft: { ...mine.draft, title: 'bản của cửa sổ kia' } }));
  a.selectQ(6);
  a.mark('play', 20, 24);
  assert.equal(JSON.parse(store.get(KEY)).tab, 'cua-so-khac', 'bản mới hơn của cửa sổ kia còn nguyên');
  assert.ok(a.ctx.guardFn(), 'bản ở đây chưa được giữ nên vẫn phải hỏi trước khi rời');
  await a.save();
  assert.match(a.status.textContent, /cửa sổ khác|Chưa lưu/);
  a.done();
});

test('Bản dở: lưu xong ở một cửa sổ không xoá bản dở của cửa sổ khác', async () => {
  const store = new Map();
  const a = await mountMarker({ store });
  a.type('reference_text', 'x');
  store.set(KEY, JSON.stringify({ v: 1, tab: 'cua-so-khac', at: Date.now() + 9000, draft: { items: {} } }));
  assert.equal(await a.save(), true);
  assert.ok(store.has(KEY), 'bản dở của cửa sổ khác còn đó');
  a.done();
});

// ============================================================================
// 3. Video chỉ có một phần đề
// ============================================================================

test('Video thiếu câu: gần nhãn trạng thái và khi gợi ý không đủ bộ, nói rõ Nhịp cần video đủ 11 câu', async () => {
  const m = await mountMarker({ file: null });
  const need = m.root.querySelector('[data-mk-need]');
  assert.match(need.textContent, /đủ 11 câu/);
  assert.equal(need.hidden, false);
  assert.match(need.textContent, /một phần/);

  m.TA.sw.api.post = async () => ({ beep_hz: 0, beeps_found: 0, items: [], message: 'Không tìm thấy tiếng bíp đủ rõ trong video, nên không gợi ý được chỗ bắt đầu câu. Bạn đánh dấu tay như bình thường.' });
  await m.h['click [data-mk-suggest]']();
  await tick();
  assert.match(m.notes.innerHTML, /đủ 11 câu/);
  assert.doesNotMatch(m.notes.innerHTML, /đánh dấu tay như bình thường/, 'không hứa đánh tay là xong');
  assert.match(m.notes.innerHTML, /chưa luyện riêng/);

  const full = await mountMarker({});
  assert.equal(full.root.querySelector('[data-mk-need]').hidden, true, 'đủ 11 câu thì không nhắc');
  full.done();
  m.done();
});

// ============================================================================
// 6. Space
// ============================================================================

function press(m, target, init) {
  const ev = { key: ' ', code: 'Space', target, prevented: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault() { this.prevented = true; }, ...init };
  m.env.win.document.fire('keydown', ev);
  return ev;
}

test('Phím Space: nút chỉ giữ con trỏ sau cú bấm chuột thì Space phát video, không bấm lại nút', async () => {
  const m = await mountMarker();
  let plays = 0;
  m.video.paused = true;
  m.video.play = () => { plays += 1; return Promise.resolve(); };
  const removeBtn = { tagName: 'BUTTON', type: 'button', blur() { this.blurred = true; }, matches: () => false };
  m.env.win.document.fire('pointerdown', { target: removeBtn });
  const ev = press(m, removeBtn);
  assert.equal(ev.prevented, true, 'Space không còn thành cú bấm nút đang giữ con trỏ');
  assert.equal(plays, 1, 'video phát');
  assert.equal(removeBtn.blurred, true, 'nút nhả con trỏ để Space không kích hoạt nó');
  m.done();
});

test('Phím Space: người dùng bàn phím đã Tab tới nút thì Space vẫn bấm nút đó', async () => {
  const m = await mountMarker();
  let plays = 0;
  m.video.paused = true;
  m.video.play = () => { plays += 1; return Promise.resolve(); };
  const btn = { tagName: 'BUTTON', type: 'button', blur() {}, matches: () => true };
  press(m, btn, { key: 'Tab', code: 'Tab' });
  const ev = press(m, btn);
  assert.equal(ev.prevented, false);
  assert.equal(plays, 0);
  m.done();
});

// ============================================================================
// 9. Hoàn tác ảnh
// ============================================================================

test('Ảnh câu 3: hiện đúng tệp ảnh của mốc đang xem, nên hoàn tác trả lại ảnh cũ', async () => {
  const m = await mountMarker({ file: Object.assign(timingFile(loadSw(['js/domain/sw-marker.js']).TA), {}) });
  m.server.file.items[2].image = 'video_assets/q3-aaaa1111.png';
  m.done();
  const n = await mountMarker({ file: m.server.file });
  n.selectQ(3);
  assert.match(n.editor.innerHTML, /image=video_assets%2Fq3-aaaa1111\.png/, 'địa chỉ ảnh mang đường dẫn của ảnh');

  n.root.querySelector('[data-mk-video]').videoWidth = 1280;
  n.env.win.document.createElement = (tag) => {
    const el = fakeEl(tag);
    el.getContext = () => ({ drawImage() {} });
    el.toBlob = (fn) => fn(new Blob(['x']));
    return el;
  };
  n.video.videoWidth = 1280; n.video.videoHeight = 720;
  n.TA.sw.api.post = async () => ({ image: 'video_assets/q3-bbbb2222.png' });
  await n.h['click [data-mk-capture]']();
  await tick();
  assert.match(n.editor.innerHTML, /image=video_assets%2Fq3-bbbb2222\.png/, 'ảnh vừa chụp');
  n.undo();
  assert.match(n.editor.innerHTML, /image=video_assets%2Fq3-aaaa1111\.png/, 'hoàn tác: ảnh cũ');
  assert.doesNotMatch(n.editor.innerHTML, /bbbb2222/);
  n.done();
});

test('Ảnh câu 3: đề cũ có ảnh q3.png vẫn hiện', async () => {
  const f = timingFile(loadSw(['js/domain/sw-marker.js']).TA);
  f.items[2].image = 'video_assets/q3.png';
  const m = await mountMarker({ file: f });
  m.selectQ(3);
  assert.match(m.editor.innerHTML, /\/exam\/frame\?/);
  assert.match(m.editor.innerHTML, /q=3/);
  m.done();
});

// ============================================================================
// 10. Tự lưu thử lại
// ============================================================================

test('Tự lưu: mất kết nối thì nói đúng nguyên nhân và tự thử lại tới khi lưu được', async () => {
  let calls = 0;
  const m = await mountMarker({
    timeoutShim: (ms) => (ms >= 700 ? 5 : Math.min(ms, 20)),
    putImpl: async (server, p, body) => {
      calls += 1;
      if (calls <= 2) throw Object.assign(new Error('Không kết nối được với máy chủ Nhịp'), { status: 0, code: 'network' });
      server.puts.push(clone(body));
      server.file = clone(body);
      return { saved: true, warnings: [] };
    },
  });
  m.type('reference_text', 'đổi chữ');
  assert.ok(await until(() => calls >= 3, 3000), 'đã tự thử lại');
  assert.ok(await until(() => /Đã tự lưu/.test(m.status.textContent), 2000), m.status.textContent);
  assert.equal(m.server.puts.length, 1);
  m.done();
});

test('Tự lưu: mất kết nối ghi "không nối được máy chủ"; máy chủ từ chối (422) thì không tự thử lại', async () => {
  let calls = 0;
  const m = await mountMarker({
    timeoutShim: (ms) => (ms >= 700 ? 5 : Math.min(ms, 400)),
    putImpl: async () => { calls += 1; throw Object.assign(new Error('x'), { status: 0, code: 'network' }); },
  });
  m.type('reference_text', 'a');
  assert.ok(await until(() => calls >= 1));
  assert.match(m.status.textContent, /Chưa nối được máy chủ/);
  assert.doesNotMatch(m.status.textContent, /máy chủ báo lỗi/);
  m.done();

  let rej = 0;
  const r = await mountMarker({
    timeoutShim: (ms) => (ms >= 700 ? 5 : Math.min(ms, 30)),
    putImpl: async () => { rej += 1; throw Object.assign(new Error('Chỗ bắt đầu câu chưa hợp lệ'), { status: 422, errors: ['câu 5: sai'] }); },
  });
  r.type('reference_text', 'a');
  assert.ok(await until(() => rej >= 1));
  await new Promise((res) => realSetTimeout(res, 120));
  assert.equal(rej, 1, 'bị từ chối vì nội dung thì không lặp lại');
  assert.match(r.status.textContent, /Chưa lưu/);
  r.done();
});

// ============================================================================
// 11. Lưu ý không lặp, không chữ kỹ thuật
// ============================================================================

test('Lưu ý: ý của trang và của máy chủ giống nhau chỉ hiện một lần; "ffprobe" nói bằng lời thường', async () => {
  const M = loadSw(['js/domain/sw-marker.js']).TA.swMarker;
  const out = M.mergeWarnings(['Câu 1: a', 'Câu 2: b'], ['Câu 1: a', 'Câu 2: b', 'video: không đọc được độ dài video (thiếu ffprobe?), bỏ qua kiểm tra chỗ bắt đầu câu']);
  assert.equal(out.length, 3);
  assert.ok(!out.some((x) => /ffprobe/i.test(x)));

  const m = await mountMarker();
  m.server.warnings = ['Câu 1: a', 'video: không đọc được độ dài video (thiếu ffprobe?), bỏ qua kiểm tra chỗ bắt đầu câu'];
  m.type('reference_text', 'x');
  await m.save();
  assert.doesNotMatch(m.errorsBox.innerHTML, /ffprobe/i);
  assert.equal((m.errorsBox.innerHTML.match(/Câu 1: a/g) || []).length, 1);
  m.done();
});

// ============================================================================
// 12. Hai đoạn liền nhau
// ============================================================================

test('Ranh giới chung của hai đoạn liền nhau: kéo hoặc nhích thì cả hai bên đi theo, nút câu báo lỗi khi chồng nhau', () => {
  const M = loadSw(['js/domain/sw-marker.js']).TA.swMarker;
  const d = M.createDraft(M.DEFAULT_STRUCTURE, null, 'x');
  d.items['8'].play = [[10, 20], [20, 30]];
  const left = M.setSegmentEdge(d, 8, 'play', 1, 0, 18, { linked: true });
  assert.deepEqual(left.draft.items['8'].play, [[10, 18], [18, 30]], 'kéo sang trái: hai bên cùng đi');
  const right = M.setSegmentEdge(d, 8, 'play', 0, 1, 23, { linked: true });
  assert.deepEqual(right.draft.items['8'].play, [[10, 23], [23, 30]], 'kéo sang phải: không để hở');
  const nudge = M.nudgeSegment(d, 8, 'play', 1, 0, -0.5, { linked: true });
  assert.deepEqual(nudge.draft.items['8'].play, [[10, 19.5], [19.5, 30]]);
  const alone = M.setSegmentEdge(d, 8, 'play', 1, 0, 18);
  assert.deepEqual(alone.draft.items['8'].play, [[10, 20], [18, 30]], 'không bật liên kết thì như cũ');
  const tooFar = M.setSegmentEdge(d, 8, 'play', 1, 0, 9, { linked: true });
  assert.equal(tooFar.ok, false, 'kéo qua đầu đoạn kia thì từ chối');

  assert.notEqual(M.questionStatus(alone.draft.items['8']), 'ok', 'chồng nhau thì nút câu không "đã đủ"');
  assert.equal(M.questionStatus(d.items['8']), 'ok');
  const gap = { ...d.items['8'], play: [[10, 20], [25, 30]] };
  assert.equal(M.questionStatus(gap), 'ok', 'cách nhau thì vẫn ổn');
});

// ============================================================================
// 13. Lời báo xuất gói đề và chưa lưu
// ============================================================================

test('Xuất gói đề thiếu ảnh/chữ: tiêu đề nói "chưa xuất được", không chữ kỹ thuật; mốc đã lưu', async () => {
  const m = await mountMarker();
  m.TA.sw.api.post = async () => {
    throw Object.assign(new Error('Chưa đủ nội dung để xuất gói đề'), {
      errors: ['câu 1: thiếu đoạn văn (reference_text)', 'câu 5: thiếu câu hỏi (question_text)'],
    });
  };
  await m.h['click [data-mk-export]']();
  await tick();
  assert.doesNotMatch(m.errorsBox.innerHTML, /Cần sửa trước khi lưu/);
  assert.match(m.errorsBox.innerHTML, /Chưa xuất được gói đề \(2\)/);
  assert.doesNotMatch(m.errorsBox.innerHTML, /reference_text|question_text/);
  m.done();
});

test('Chưa lưu dù đủ 11 câu: nhãn nói còn lỗi cần sửa, không ghi "11/11 câu"', async () => {
  const m = await mountMarker();
  m.selectQ(1);
  m.h['click [data-mk-cd-set]']({}, { dataset: { mkCdSet: 'prep_video_start' } });   // điểm P ngoài đoạn đề
  await m.save();
  assert.doesNotMatch(m.status.textContent, /11\/11/);
  assert.match(m.status.textContent, /lỗi/);
  m.done();
});

// ============================================================================
// 16. Dòng hướng dẫn cũ
// ============================================================================

test('Dòng "Đang nghe thử" biến mất khi dừng nghe thử', async () => {
  const m = await mountMarker();
  m.video.paused = true;
  m.video.play = () => Promise.resolve();
  const started = m.h['click [data-mk-audition]']();
  await tick();
  assert.match(m.notes.innerHTML, /Đang nghe thử/);
  m.h['click [data-mk-audition]']();   // dừng
  await started;
  await tick();
  assert.doesNotMatch(m.notes.innerHTML, /Đang nghe thử/);
  m.done();
});

test('Dòng hướng dẫn vẽ khung che biến mất khi vẽ xong hoặc huỷ', async () => {
  const m = await mountMarker();
  const draw = m.root.querySelector('[data-mk-mask-draw]');
  m.video.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 90 });
  m.video.videoWidth = 160; m.video.videoHeight = 90;
  m.h['click [data-mk-mask-draw-btn]']();
  assert.match(m.notes.innerHTML, /Esc/);
  draw.onpointerdown({ preventDefault() {}, clientX: 10, clientY: 10, pointerId: 1 });
  draw.onpointermove({ clientX: 80, clientY: 40 });
  draw.onpointerup({});
  assert.doesNotMatch(m.notes.innerHTML, /Esc/, 'vẽ xong');

  m.h['click [data-mk-mask-draw-btn]']();
  assert.match(m.notes.innerHTML, /Esc/);
  m.env.win.document.fire('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.doesNotMatch(m.notes.innerHTML, /Esc/, 'huỷ bằng Esc');
  m.done();
});

// ============================================================================
// 17. Nút Làm bài bị khoá
// ============================================================================

test('Nút Làm bài và Xem thử khi chưa dùng được: không có đích đến để bàn phím mở; dùng được thì có lại', async () => {
  const m = await mountMarker({ file: null });
  const take = m.root.querySelector('[data-mk-take]');
  const prev = m.root.querySelector('[data-mk-preview]');
  assert.equal(take.getAttribute('aria-disabled'), 'true');
  assert.equal(take.getAttribute('href'), null, 'không còn href: Enter không vào được phòng luyện');
  assert.equal(take.getAttribute('tabindex'), '-1');
  assert.equal(prev.getAttribute('aria-disabled'), 'true');
  assert.equal(prev.getAttribute('href'), null, 'Xem thử chưa dùng được cũng không còn href');
  assert.equal(prev.getAttribute('tabindex'), '-1');
  m.done();

  const ok = await mountMarker({});
  const take2 = ok.root.querySelector('[data-mk-take]');
  const prev2 = ok.root.querySelector('[data-mk-preview]');
  assert.equal(take2.getAttribute('aria-disabled'), null);
  assert.match(String(take2.getAttribute('href')), /#\/sw\/speaking\/de-video/);
  assert.equal(take2.getAttribute('tabindex'), null);
  assert.equal(prev2.getAttribute('aria-disabled'), null);
  assert.match(String(prev2.getAttribute('href')), /#\/sw\/speaking\/de-video\?preview=1/);
  assert.equal(prev2.getAttribute('tabindex'), null);
  ok.done();
});

// ============================================================================
// 5 (chuột). Bấm nút chọn câu sau khi gõ số giây
// ============================================================================

test('Gõ số giây rồi bấm thẳng nút chọn câu: lưới nút câu không bị thay mới (cú bấm đầu không bị nuốt)', async () => {
  const m = await mountMarker();
  const grid = m.root.querySelector('[data-mk-qgrid]');
  const btns = Array.from({ length: 11 }, (_, i) => {
    const b = fakeEl(`q${i + 1}`);
    b.dataset.mkQ = String(i + 1);
    return b;
  });
  grid.querySelectorAll = () => btns;
  let writes = 0;
  Object.defineProperty(grid, 'innerHTML', { get: () => '', set() { writes += 1; } });
  m.selectQ(2);                        // lần vẽ đầu có thể đặt lại cả lưới
  const before = writes;
  m.h['change [data-mk-custom]']();    // bất kỳ thay đổi nào đi qua applyDraftChange
  m.h['change [data-mk-resp-s]']({}, { value: '45' });
  assert.equal(writes, before, 'nút vẫn là nút cũ, chỉ đổi thuộc tính');
  assert.equal(btns[1].getAttribute('aria-pressed'), 'true');
  m.done();
});

// ============================================================================
// noi-trang: gợi ý trả về câu "chưa chắc" (unsure): nói rõ câu nào nên xem trước và nhảy tới câu đầu tiên
// ============================================================================

function suggestionFor(TA, unsure, message) {
  const S = TA.swMarker.DEFAULT_STRUCTURE.questions;
  const items = [];
  for (let q = 1; q <= 11; q++) items.push({ q, play: [[q * 10, q * 10 + 5]], prep_s: S[q].prep_s, resp_s: S[q].resp_s, sample_answer: [] });
  return { beep_hz: 1000, end_beep_hz: null, beeps_found: 30, items, notes: {}, missing: [], unsure, message };
}

test('noi-trang: gợi ý có câu chưa chắc thì ghi rõ câu nào xem trước (bấm được) và nhảy tới câu đầu danh sách', async () => {
  const m = await mountMarker({ file: null });
  const warn = 'Nhịp chưa chắc các chỗ bắt đầu này đúng: thời gian chuẩn bị hoặc trả lời trong video lệch nhiều so với chuẩn. Xem lại trước câu 7, 3.';
  m.TA.sw.api.post = async () => suggestionFor(m.TA, [7, 3], warn);
  await m.h['click [data-mk-suggest]']();
  await tick();
  assert.match(m.notes.innerHTML, /data-mk-unsure/);
  assert.match(m.notes.innerHTML, /data-mk-jump-q="7"[^>]*>Câu 7</);
  assert.match(m.notes.innerHTML, /data-mk-jump-q="3"[^>]*>Câu 3</);
  assert.ok(m.notes.innerHTML.indexOf('data-mk-jump-q="7"') < m.notes.innerHTML.indexOf('data-mk-jump-q="3"'), 'câu tệ nhất đứng trước');
  assert.equal((m.notes.innerHTML.match(/Xem lại trước câu/g) || []).length, 0, 'lời của bộ máy không lặp với dòng của trang');
  assert.match(m.editor.innerHTML, /Câu 7 ·/, 'đã nhảy tới câu đầu tiên cần xem');
  assert.match(m.env.toasts.map((t) => t.m).join('|'), /Xem lại trước câu 7, 3/);
  m.done();
});

test('noi-trang: gợi ý chắc chắn (không có unsure) thì vẫn nhảy tới câu đầu như cũ, không có dòng cần xem trước', async () => {
  const m = await mountMarker({ file: null });
  m.TA.sw.api.post = async () => suggestionFor(m.TA, [], null);
  await m.h['click [data-mk-suggest]']();
  await tick();
  assert.doesNotMatch(m.notes.innerHTML, /data-mk-unsure/);
  assert.match(m.editor.innerHTML, /Câu 1 ·/);
  m.done();
});

test('noi-trang: unsure có số lạ hoặc trùng thì bỏ qua số lạ, không lặp', async () => {
  const m = await mountMarker({ file: null });
  m.TA.sw.api.post = async () => suggestionFor(m.TA, [4, 99, 4, 'x', 2], 'Xem lại trước câu 4, 2.');
  await m.h['click [data-mk-suggest]']();
  await tick();
  assert.equal((m.notes.innerHTML.match(/data-mk-jump-q="4"/g) || []).length, 1);
  assert.doesNotMatch(m.notes.innerHTML, /data-mk-jump-q="99"/);
  assert.match(m.editor.innerHTML, /Câu 4 ·/);
  m.done();
});
