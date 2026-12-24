/**
 * Sáu lỗi nặng của đợt thử người học mới (docs/thu-nghiem/2026-12-23-nguoi-hoc-moi/ket-qua.md, M1–M6):
 *   M1. Tải lại, đóng tab khi ghi chép chưa lưu: trình duyệt phải hỏi trước.
 *   M2. Hai cửa sổ cùng sửa một ghi chép: bản lưu sau không được đè mất bản lưu trước.
 *   M3. Lưu ghi chép đã bị xoá ở cửa sổ khác: chữ phải còn, không báo "Đã lưu" suông.
 *   M4. Đọc theo: bấm Ghi âm thì ghi tiếp tới khi người học dừng, kể cả khi trang vẽ lại.
 *   M5. Hai cửa sổ cùng đồng bộ nội dung lớp: cùng một mục mang cùng id nên máy chủ không giữ hai bản.
 *   M6. Chép chính tả có mục trong nhóm Luyện, tìm "shadowing", "đọc theo" ra trang này.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** Mảng tạo trong vm thuộc realm khác: chép ra mới so được bằng deepEqual. */
const plain = (o) => JSON.parse(JSON.stringify(o));
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js', 'js/domain/stats.js', 'js/domain/backup.js',
  'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/dictation-engine.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js',
];

/** Nơi nhận sự kiện (window, document, phần tử giả): đủ để phát và đếm trình nghe. */
function target(extra = {}) {
  const map = new Map();
  return Object.assign({
    addEventListener(t, fn) { map.set(t, [...(map.get(t) || []), fn]); },
    removeEventListener(t, fn) { map.set(t, (map.get(t) || []).filter((x) => x !== fn)); },
    fire(t, e = {}) { for (const fn of map.get(t) || []) fn(e); return e; },
    count: (t) => (map.get(t) || []).length,
  }, extra);
}

function el(extra = {}) {
  return target({
    value: '', dataset: {}, hidden: false, textContent: '', innerHTML: '', style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, focus() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null, ...extra,
  });
}

function load(features, globals = {}) {
  const window = target({ TA_CONTENT: null });
  const document = target({ querySelector: () => null, querySelectorAll: () => [] });
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set, Float32Array,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' }, ...globals,
  });
  for (const f of [...FILES, ...features]) vm.runInContext(read(f), ctx, { filename: f });
  return { TA: window.TA, window, document };
}

// ---------------------------------------------------------------- M1, M2, M3: Ghi chép

/** Mở trang Ghi chép của ghi chép `body` như một cửa sổ; `st` là dữ liệu cửa sổ khác cũng ghi vào. */
function openNote({ answer = true, id = true } = {}) {
  const { TA, window, document } = load(['js/features/notes.js']);
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => fn(st);
  const toasts = [], asks = [], queries = [];
  TA.ui = { toast: (m) => toasts.push(m), confirm: async (o) => { asks.push(o); return answer; } };
  const rec = id ? TA.notes.add(st, { title: 'Giới từ', body: 'gốc\n- [ ] ôn' }) : null;
  const body = el({ value: rec ? rec.body : '' });
  const title = el({ value: rec ? rec.title : '' });
  const elements = { body, title, date: el({ value: '2026-12-24' }), tags: el(), topic: el(), parts: el() };
  const preview = el();
  const form = el({ elements, dataset: { noteId: rec ? rec.id : '', noteKind: 'note', notePaper: 'lined', initialMode: 'write' } });
  form.querySelector = (s) => ({ '[data-note-preview]': preview }[s] || null);
  const root = el({ querySelector: (s) => (s === '#note-form' ? form : null) });
  let guard = null;
  const on = {}, cleanups = [];
  TA.registry.pages().find((p) => p.id === 'notes').mount(root, {
    state: st, query: rec ? { id: rec.id } : { new: 'note' }, guard(fn) { guard = fn; }, cleanup(fn) { cleanups.push(fn); },
    on(ev, sel, fn) { on[`${ev} ${sel}`] = fn; }, setQuery(q) { queries.push(q); }, rerender() {},
  });
  return {
    TA, st, rec, window, body, on, toasts, asks, queries, preview, cleanups, dirty: () => !!guard(),
    type(t) { body.value = t; form.fire('input', { target: Object.assign(body, { closest: (s) => (/textarea/.test(s) ? body : null) }) }); },
    async save() { document.fire('keydown', { ctrlKey: true, key: 's', preventDefault() {} }); await tick(); },
    unload() { let stopped = false; window.fire('beforeunload', { preventDefault() { stopped = true; } }); return stopped; },
  };
}

test('M1. Ghi chép chưa lưu: tải lại hoặc đóng tab thì trình duyệt hỏi; đã lưu hoặc rời trang thì không', async () => {
  const p = openNote({ id: false });
  assert.equal(p.unload(), false, 'chưa gõ gì: không hỏi');
  p.type('ba dòng chưa lưu');
  assert.equal(p.unload(), true, 'có chữ chưa lưu: phải hỏi');
  await p.save();
  assert.equal(p.unload(), false, 'lưu xong: không hỏi nữa');
  p.type('viết thêm');
  for (const fn of p.cleanups) fn();
  assert.equal(p.window.count('beforeunload'), 0, 'rời trang Ghi chép: gỡ trình nghe');
});

test('M2. Cửa sổ khác vừa lưu ghi chép này: lưu thì hỏi, đồng ý thì giữ cả hai bản', async () => {
  const p = openNote({ answer: true });
  p.type('bản của tôi');
  p.TA.notes.update(p.st, p.rec.id, { body: 'bản ở cửa sổ kia' });
  await p.save();
  assert.equal(p.asks.length, 1, 'phải hỏi trước khi lưu');
  assert.deepEqual(plain(p.st.notes.map((n) => n.body)).sort(), ['bản của tôi', 'bản ở cửa sổ kia'].sort());
  const mine = p.st.notes.find((n) => n.body === 'bản của tôi');
  assert.notEqual(mine.id, p.rec.id);
  assert.notEqual(mine.title, p.rec.title, 'tên khác nhau để phân biệt hai bản');
  assert.equal(p.queries.at(-1).id, mine.id, 'mở bản vừa lưu');
  assert.equal(p.dirty(), false);
});

test('M2. Từ chối ở hộp hỏi: không ghi gì, chữ còn trong ô và vẫn được bảo vệ', async () => {
  const p = openNote({ answer: false });
  p.type('bản của tôi');
  p.TA.notes.update(p.st, p.rec.id, { body: 'bản ở cửa sổ kia' });
  await p.save();
  assert.deepEqual(plain(p.st.notes.map((n) => n.body)), ['bản ở cửa sổ kia']);
  assert.equal(p.body.value, 'bản của tôi');
  assert.equal(p.dirty(), true);
});

test('M2. Không có ai sửa: lưu liền nhiều lần, ghim, tích checklist ở chính cửa sổ này không bị hỏi', async () => {
  const p = openNote();
  p.type('lần một'); await p.save();
  p.type('lần hai\n- [ ] ôn'); await p.save();
  p.on['click [data-pin]']({}, null);
  p.preview.fire('change', { target: { closest: () => ({ dataset: { checkIdx: '0' } }) } });
  assert.match(p.st.notes[0].body, /- \[x\] ôn/, 'tích checklist lưu ngay');
  p.type('lần ba'); await p.save();
  assert.equal(p.asks.length, 0);
  assert.deepEqual(plain(p.st.notes.map((n) => n.body)), ['lần ba']);
});

test('M3. Ghi chép đã bị xoá ở cửa sổ khác: lưu thì chữ thành ghi chép mới và nói rõ', async () => {
  const p = openNote();
  p.type('chữ đang viết dở');
  p.TA.notes.remove(p.st, p.rec.id);
  await p.save();
  assert.deepEqual(plain(p.st.notes.map((n) => n.body)), ['chữ đang viết dở']);
  assert.equal(p.queries.at(-1).id, p.st.notes[0].id, 'mở ghi chép vừa tạo');
  assert.match(p.toasts.at(-1), /đã bị xoá/);
});

// ---------------------------------------------------------------- M4: Đọc theo

/** Trang bài chép ở màn kết quả, với vòng vẽ lại như router thật: gỡ dọn dẹp cũ rồi mount lại. */
function openShadow() {
  const recorders = [], urls = [];
  class MediaRecorder {
    constructor(stream) { this.stream = stream; this.state = 'inactive'; recorders.push(this); }
    start() { this.state = 'recording'; }
    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      setTimeout(() => { this.ondataavailable({ data: { size: 9000 } }); this.onstop(); }, 1);   // trình duyệt báo sau, không ngay
    }
  }
  const { TA } = load(['js/features/dictation.js'], {
    MediaRecorder, Audio: class { play() { return Promise.resolve(); } pause() {} }, Blob: class {},
    URL: Object.assign(class extends URL {}, { createObjectURL: () => { urls.push(1); return `blob:${urls.length}`; }, revokeObjectURL() {} }),
    navigator: { mediaDevices: { getUserMedia: async () => { const t = { stopped: false, stop() { t.stopped = true; } }; return { getTracks: () => [t], t }; } } },
  });
  TA.ui = { toast() {}, announce() {}, canSpeak: () => true, confirm: async () => true };
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => fn(st);
  const rec = TA.dictations.add(st, { title: 'Bài', source: { kind: 'tts' }, media: { kind: 'tts', tts: true },
    segments: [{ text: 'The shipment was delayed.' }, { text: 'Please call the office.' }] });
  TA.dictationPage.run = { id: rec.id, phase: 'done', recordings: {}, recording: null, shadow: true, first: { 0: true, 1: true }, speed: 1 };
  const page = TA.registry.pages().find((p) => p.id === 'dictation');
  let cleanups = [], on = {};
  const draw = () => {
    for (const fn of cleanups) fn();
    cleanups = []; on = {};
    page.mount(el(), {
      params: { id: rec.id }, query: { i: '0' }, get state() { return st; }, on(ev, sel, fn) { on[`${ev} ${sel}`] = fn; },
      cleanup(fn) { cleanups.push(fn); }, rerender: draw, navigate() {}, setQuery() {},
    });
  };
  draw();
  return { TA, page, recorders, draw, cleanups: () => cleanups, press: async (i) => { await on['click [data-shadow-rec]']({}, { dataset: { shadowRec: String(i) } }); await tick(); }, run: () => TA.dictationPage.run };
}

test('M4. Đọc theo: bấm Ghi âm thì vẫn đang ghi sau khi trang vẽ lại; bấm lần nữa mới dừng và có bản ghi', async () => {
  const p = openShadow();
  await p.press(0);
  assert.equal(p.recorders.length, 1);
  assert.equal(p.recorders[0].state, 'recording', 'vẽ lại nút không được tắt bộ ghi');
  assert.equal(p.run().recording, 0);
  p.draw();   // cửa sổ khác đồng bộ, qua nửa đêm…: trang vẽ lại lần nữa
  await tick();
  assert.equal(p.recorders[0].state, 'recording');
  await p.press(0);
  assert.equal(p.recorders[0].state, 'inactive');
  assert.equal(p.recorders[0].stream.t.stopped, true, 'dừng ghi thì tắt mic');
  assert.ok(p.run().recordings[0], 'có bản ghi để nghe lại');
  assert.equal(p.run().recording, null);
});

test('M4. Đọc theo: ghi câu 2 khi câu 1 chưa dừng thì câu 1 được giữ, câu 2 ghi tiếp', async () => {
  const p = openShadow();
  await p.press(0);
  await p.press(1);
  assert.deepEqual(plain(p.recorders.map((r) => r.state)), ['inactive', 'recording']);
  assert.equal(p.run().recording, 1);
  assert.ok(p.run().recordings[0]);
  assert.equal(p.run().recordings[1], undefined);
});

test('M4. Đọc theo: rời màn kết quả hoặc rời trang thì dừng ghi và tắt mic', async () => {
  const p = openShadow();
  await p.press(0);
  p.TA.dictationPage.run = null;   // bấm "Về bài chép": cùng trang, màn khác
  p.draw();
  await tick();
  assert.equal(p.recorders[0].stream.t.stopped, true, 'đổi màn');
  const q = openShadow();
  await q.press(0);
  for (const fn of q.cleanups()) fn();
  q.page.unmount();
  await tick();
  assert.equal(q.recorders[0].stream.t.stopped, true, 'rời trang');
});

// ---------------------------------------------------------------- M5: đồng bộ nội dung lớp

const buoi = (id, date, words) => ({
  id, date, title: id, hash: `s-${id}`, vocab: words.map((w) => ({ word: w, meaning: 'x', hash: `v-${w}` })),
  exercises: [{ id: 'bai-1', title: 'Bài 1', hash: 'e1', questions: [] }],
  dictations: [{ id: 'chep-1', title: 'Chép 1', hash: 'd1', segments: [{ text: 'Is the venue ready?' }] }],
});
const COLLS = ['sessions', 'vocab', 'exercises', 'dictations'];

test('M5. Hai cửa sổ cùng đồng bộ một nội dung: mục mới mang cùng id ở cả hai, nên gộp lại không bị nhân đôi', () => {
  const { TA } = load([]);
  const c1 = { hash: 'h1', sessions: [buoi('2026-10-01-mot', '2026-10-01', ['invoice', 'due date'])] };
  const c2 = { hash: 'h2', sessions: [...c1.sessions, buoi('2026-10-05-hai', '2026-10-05', ['venue', 'carry-on'])] };
  const a = TA.store.defaults();
  TA.content.sync(a, c1);
  const b = JSON.parse(JSON.stringify(a));   // cửa sổ thứ hai đang có cùng dữ liệu
  TA.content.sync(a, c2);
  TA.content.sync(b, c2);
  for (const k of COLLS) {
    const ids = plain(a[k].map((x) => x.id));
    assert.deepEqual(plain(b[k].map((x) => x.id)), ids, `${k}: hai cửa sổ phải cùng id`);
    assert.equal(new Set(ids).size, ids.length, `${k}: mỗi mục một id`);
  }
  for (const k of ['vocab', 'exercises', 'dictations']) {
    assert.ok(a[k].every((x) => a.sessions.some((s) => s.id === x.sessionId)), `${k} trỏ đúng buổi`);
  }
});

test('M5. Dữ liệu cũ giữ nguyên id; id đã có chủ khác thì không dùng lại', () => {
  const { TA } = load([]);
  const c = { hash: 'h1', sessions: [buoi('2026-10-01-mot', '2026-10-01', ['invoice'])] };
  const probe = TA.store.defaults();
  TA.content.sync(probe, c);
  const s = TA.store.defaults();
  TA.content.sync(s, c);
  s.sessions[0].id = 'ses_cu';
  for (const k of ['vocab', 'exercises', 'dictations']) for (const x of s[k]) x.sessionId = 'ses_cu';
  TA.content.sync(s, { ...c, hash: 'h2' });
  assert.deepEqual(plain(s.sessions.map((x) => x.id)), ['ses_cu'], 'buổi đã có (id kiểu cũ) không bị thêm lại');
  // Buổi tự tạo tình cờ mang id đó (vd. khôi phục từ sao lưu đã gỡ contentId)
  const t = TA.store.defaults();
  TA.sessions.create(t, { date: '2026-01-01', title: 'Của tôi' });
  t.sessions[0].id = probe.sessions[0].id;
  TA.content.sync(t, c);
  assert.equal(t.sessions.length, 2);
  assert.equal(new Set(t.sessions.map((x) => x.id)).size, 2);
});

// ---------------------------------------------------------------- M6: lối vào

test('M6. Chép chính tả có mục trong nhóm Luyện; trang nói tới Đọc theo ngay khi chưa có bài nào', () => {
  const { TA } = load(['js/features/dictation.js']);
  const page = TA.registry.navItems().find((p) => p.id === 'dictations');
  assert.ok(page, 'phải có mục điều hướng');
  assert.equal(page.nav.section, 'luyen');
  assert.equal(page.nav.label, 'Chép chính tả');
  const key = TA.util.fold(page.nav.keywords);
  for (const w of ['shadowing', 'doc theo', 'noi theo', 'nhai']) assert.ok(key.includes(w), `tìm "${w}" phải ra trang này`);
  assert.match(String(page.render({ state: TA.store.defaults(), query: {} })), /Đọc theo/);
});

test('M6. Màn hẹp: thanh trang của nhóm Luyện cuộn tới trang đang mở; đủ chỗ thì đứng yên', () => {
  const { TA } = load(['js/features/shared/nav.js']);
  const bar = (width, left, w) => {
    const b = { scrollLeft: 0, clientWidth: width, scrollWidth: 600, getBoundingClientRect: () => ({ left: 16 }) };
    b.querySelector = (s) => (s === '[aria-current="page"]' ? { getBoundingClientRect: () => ({ left: 16 + left - b.scrollLeft, width: w }) } : null);
    return b;
  };
  const hep = bar(328, 378, 108);   // Nói & Viết ở màn 375 px: nằm hẳn ngoài khung
  TA.nav.reveal(hep);
  assert.ok(hep.scrollLeft <= 378 && hep.scrollLeft + 328 >= 378 + 108, `phải thấy trọn mục đang mở (scrollLeft ${hep.scrollLeft})`);
  const giua = hep.scrollLeft;
  TA.nav.reveal(hep);
  assert.equal(hep.scrollLeft, giua, 'gọi lại không trôi');
  const rong = bar(700, 378, 108);
  TA.nav.reveal(rong);
  assert.equal(rong.scrollLeft, 0);
  TA.nav.reveal(null);
});
