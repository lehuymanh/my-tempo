/**
 * khung-chung: các điểm kiểm bằng vm (không cần trình duyệt): lời báo chưa cài bộ máy, chi tiết kỹ thuật khi bộ máy lỗi,
 * lời báo khi Kiểm tra lại điểm chưa có điểm mới, nhãn "Nên luyện", câu chưa tốt, thời gian học, màn chào, chữ dễ hiểu.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function response(status, body) {
  const text = JSON.stringify(body);
  return { ok: status < 300, status, headers: { get: (k) => (/content-type/i.test(k) ? 'application/json' : null) }, async text() { return text; }, async json() { return body; } };
}

function load(files, { handler = async () => response(200, {}), ua = 'Mozilla/5.0 (Windows NT 10.0)' } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, document: { querySelector: (s) => (s === 'meta[name="nhip-server"]' ? { content: '1' } : null), getElementById: () => null, addEventListener() {} },
    fetch: handler, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, AbortController, Uint8Array, ArrayBuffer,
    navigator: { userAgent: ua }, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '' },
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/sw.js'];

test('giao-dien-12 c: chưa cài bộ máy thì báo bằng lời thường kèm cách cài, không có engine/.venv', async () => {
  const TA = load([...CORE, 'js/domain/sw.js'], { handler: async () => response(503, { ok: false, engine: { state: 'missing', message: '' } }) });
  await assert.rejects(() => TA.sw.api.get('/exams'), (err) => {
    assert.doesNotMatch(err.userMessage, /engine|\.venv/);
    assert.match(err.userMessage, /^Chưa cài bộ máy Nói & Viết\./);
    assert.match(err.userMessage, /Cai-dat-Noi-Viet\.cmd/, 'Windows: chỉ tệp cài');
    return true;
  });
});

test('giao-dien-12 c: lời báo vẫn không lộ engine/.venv khi chưa nạp phần chỉ cách cài', async () => {
  const TA = load(CORE, { handler: async () => response(503, { ok: false, engine: { state: 'missing', message: '' } }) });
  await assert.rejects(() => TA.sw.api.get('/exams'), (err) => /^Chưa cài bộ máy Nói & Viết\.$/.test(err.userMessage));
});

test('giao-dien-13: trạng thái lỗi của bộ máy mang theo chi tiết kỹ thuật để trang hiện mục gập', async () => {
  const TA = load(CORE, { handler: async () => response(200, { state: 'error', message: 'Bộ máy dừng', version: '', detail: 'Traceback: boom' }) });
  const st = await TA.sw.status();
  assert.equal(st.state, 'error');
  assert.equal(st.detail, 'Traceback: boom');
});

test('giao-dien-13: không có chi tiết thì không thêm khoá detail (giữ nguyên kết quả cũ)', async () => {
  const TA = load(CORE, { handler: async () => response(200, { state: 'ready', message: '', version: '1.0' }) });
  assert.deepEqual(JSON.parse(JSON.stringify(await TA.sw.status())), { state: 'ready', message: '', version: '1.0' });
});

// ---------------------------------------------------------------------------
// Bộ nạp đầy đủ (core + domain + trang) cho các điểm bên dưới
// ---------------------------------------------------------------------------
const realSetTimeout = setTimeout;
const until = async (cond, ms = 2000) => { const t0 = Date.now(); while (!cond()) { if (Date.now() - t0 > ms) return false; await new Promise((r) => realSetTimeout(r, 2)); } return true; };

function fakeEl(name = 'el') {
  const listeners = {}; const kids = new Map(); const attrs = {};
  return {
    name, hidden: false, innerHTML: '', textContent: '', title: '', className: '', value: '', checked: false, disabled: false,
    style: {}, dataset: {}, isConnected: true,
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; },
    addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); },
    fire(ev, arg = {}) { for (const fn of [...(listeners[ev] || [])]) fn(arg); },
    querySelector(sel) { if (!kids.has(sel)) kids.set(sel, fakeEl(sel)); return kids.get(sel); },
    querySelectorAll() { return []; }, appendChild() {}, contains: () => true, focus() {}, closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  };
}

const BASE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/motion.js', 'js/core/sw.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js',
  'js/domain/dictations.js', 'js/domain/notes.js', 'js/domain/stats.js', 'js/domain/sw.js', 'js/domain/sw-guide.js'];

function loadAll(extra = [], { localStorage: ls = null } = {}) {
  const store = new Map();
  const doc = fakeEl('document');
  Object.assign(doc, { documentElement: { setAttribute() {}, removeAttribute() {}, classList: { remove() {} } }, body: fakeEl('body'),
    querySelector: (s) => (s === 'meta[name="nhip-server"]' ? { content: '1' } : null), getElementById: () => null, createElement: () => fakeEl('x') });
  const win = {
    addEventListener() {}, removeEventListener() {}, TA_CONTENT: null, matchMedia: () => ({ matches: false }),
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw', pathname: '/' },
    document: doc,
    localStorage: ls || { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    navigator: { userAgent: 'test', clipboard: { writeText: async () => {} } },
    fetch: async () => response(200, {}),
    URL, URLSearchParams, Blob: class {}, FormData: class { append() {} }, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    AbortController, performance, setTimeout, clearTimeout, setInterval, clearInterval, console, requestAnimationFrame: (fn) => fn(),
  };
  win.window = win; win.globalThis = win; win.TA = {};
  const ctx = vm.createContext(win);
  for (const f of [...BASE, ...extra]) vm.runInContext(read(f), ctx, { filename: f });
  const toasts = [];
  win.TA.ui = Object.assign(win.TA.ui || {}, { toast: (m, o) => toasts.push({ m, o }), confirm: async () => true, announce() {} });
  win.TA.router = Object.assign(win.TA.router || {}, { navigate() {} });
  return { TA: win.TA, win, toasts, ls: win.localStorage };
}
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------------------
// xem-lai-8: lỗi phân tích không phải là "câu chưa tốt"
// ---------------------------------------------------------------------------
test('xem-lai-8: câu chỉ lỗi phân tích (đã ghi âm) không nằm trong danh sách câu chưa tốt', () => {
  const { TA } = loadAll();
  const items = [
    { q: 1, task: 'read_aloud', has_audio: true, status: 'failed' },
    { q: 2, task: 'read_aloud', has_audio: true, status: 'failed' },
    { q: 3, task: 'describe_picture', has_audio: false, status: 'pending' },
  ];
  assert.deepEqual(clone(TA.swGuide.weakQuestions({ kind: 'speaking', items, selfChecksMap: { 1: { q: 1, self_score: 6, needs_retry: false } } })), [3],
    'chỉ câu chưa ghi âm là câu yếu; câu 1 tự chấm 6/6 và câu 2 chỉ lỗi phân tích thì không');
});

test('xem-lai-8: câu lỗi phân tích mà tự chấm thấp vẫn là câu chưa tốt', () => {
  const { TA } = loadAll();
  const items = [{ q: 1, task: 'read_aloud', has_audio: true, status: 'failed' }];
  assert.deepEqual(clone(TA.swGuide.weakQuestions({ kind: 'speaking', items, selfChecksMap: { 1: { q: 1, self_score: 1, needs_retry: false } } })), [1]);
});

// ---------------------------------------------------------------------------
// xem-lai-13, xem-lai-14: khối chấm điểm
// ---------------------------------------------------------------------------
function mountGrade({ blocked = '', gradedCount = 0, onDone } = {}) {
  const A = loadAll(['js/features/sw-grade.js']);
  A.TA.sw.api.get = async (p) => { if (/claude-code/.test(p)) return { problem: 'Chưa cài.' }; return { connected: false }; };
  const container = fakeEl('container');
  const handlers = [];
  const ctx = { cleanup: (fn) => handlers.push(fn) };
  const handle = A.TA.swGrade.mountGradeBlock(container, { kind: 'speaking', sessionId: 's1', totalCount: 11, gradedCount, ctx, onDone, blocked });
  return { ...A, container, handle, el: (sel) => container.querySelector(sel) };
}

test('xem-lai-13: Kiểm tra lại điểm mà chưa có điểm mới thì báo "chưa thấy điểm mới"', async () => {
  let reloads = 0;
  const g = mountGrade({ gradedCount: 2, onDone: async () => { reloads += 1; g.handle.update({ gradedCount: 2 }); } });
  g.el('[data-sw-grade-refresh]').fire('click');
  assert.ok(await until(() => g.toasts.length > 0), 'phải có thông báo');
  assert.equal(reloads, 1);
  assert.match(g.toasts[0].m, /Chưa thấy điểm mới/);
});

test('xem-lai-13: có thêm câu được chấm thì không báo "chưa có điểm mới"', async () => {
  const g = mountGrade({ gradedCount: 2, onDone: async () => { g.handle.update({ gradedCount: 3 }); } });
  g.el('[data-sw-grade-refresh]').fire('click');
  await new Promise((r) => realSetTimeout(r, 40));
  assert.equal(g.toasts.filter((t) => /Chưa thấy điểm mới/.test(t.m)).length, 0);
});

test('xem-lai-13: bài đã có tổng kết (khối bị gỡ sau khi tải lại) thì không báo gì', async () => {
  const g = mountGrade({ gradedCount: 2, onDone: async () => { g.handle.destroy(); } });
  g.el('[data-sw-grade-refresh]').fire('click');
  await new Promise((r) => realSetTimeout(r, 40));
  assert.equal(g.toasts.length, 0);
});

test('xem-lai-14: bài chưa phân tích xong thì khung nhờ trợ lý AI cũng nói rõ, và nút chép lời nhắn bị khoá', () => {
  const reason = 'Còn 3 câu chưa phân tích xong.';
  const g = mountGrade({ blocked: reason, onDone: async () => {} });
  const note = g.el('[data-sw-grade-copy-blocked]');
  assert.equal(note.textContent, reason);
  assert.equal(note.hidden, false);
  assert.equal(g.el('[data-sw-grade-copy-mcp]').disabled, true);
  g.handle.setBlocked('');
  assert.equal(note.hidden, true);
  assert.equal(g.el('[data-sw-grade-copy-mcp]').disabled, false);
});

test('xem-lai-14: khung nhờ trợ lý AI có chỗ cho lời giải thích', () => {
  const g = mountGrade({ onDone: async () => {} });
  assert.match(g.container.innerHTML, /data-sw-grade-copy-blocked/);
});

// ---------------------------------------------------------------------------
// xem-lai-11: tổng kết 7 ngày tính thời gian Nói & Viết
// ---------------------------------------------------------------------------
test('xem-lai-11: chỉ làm Nói & Viết thì thời gian học trong tổng kết tuần không còn ~0 phút', () => {
  const { TA } = loadAll();
  const s = TA.store.defaults();
  const today = '2026-12-10';
  const swSummary = { available: true, graded7d: 0, recentItems: [], recentDays: [today, '2026-12-09'], speaking: { recent7d: 1, latest: null }, writing: { recent7d: 1, latest: null } };
  const d = TA.stats.weeklyDigest(s, { today, swSummary });
  assert.equal(d.activeDays, 2);
  assert.ok(d.totalMinutes >= 15, `thời gian ${d.totalMinutes} phút`);
  assert.equal(TA.stats.weeklyDigest(s, { today, swSummary: null }).totalMinutes, 0, 'chưa có tóm tắt Nói & Viết thì giữ nguyên 0');
});

test('xem-lai-11: thời gian Nói & Viết cộng thêm vào thời gian học khác, không thay thế', () => {
  const { TA } = loadAll();
  const s = TA.store.defaults();
  const today = '2026-12-10';
  s.daily[today] = { rv: 4, sec: 600 };
  const base = TA.stats.weeklyDigest(s, { today }).totalMinutes;
  const swSummary = { available: true, graded7d: 0, recentItems: [], recentDays: [today], speaking: { recent7d: 2, latest: null }, writing: { recent7d: 0, latest: null } };
  assert.ok(TA.stats.weeklyDigest(s, { today, swSummary }).totalMinutes > base);
});

// ---------------------------------------------------------------------------
// xem-lai-12: trang Hôm nay nhận ra người chỉ làm Nói & Viết
// ---------------------------------------------------------------------------
const DASH = ['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/dashboard.js'];
const homeRender = (A, state) => A.TA.registry.pages().find((p) => p.id === 'home').render({ state, query: {} });

test('xem-lai-12: sổ trống nhưng đã làm Nói & Viết thì không hiện màn chào người mới', () => {
  const A = loadAll(DASH);
  const s = A.TA.store.defaults();
  assert.match(text(homeRender(A, s)), /Bắt đầu \(khoảng 5 phút\)/, 'sổ trống hoàn toàn vẫn chào');
  A.TA.sw.activityDays = () => ['2026-12-10'];
  assert.doesNotMatch(text(homeRender(A, s)), /Bắt đầu \(khoảng 5 phút\)|Xem thử với dữ liệu mẫu/);
});

test('xem-lai-12: mở trang Hôm nay khi chưa biết ngày làm Nói & Viết thì hỏi bộ máy một lần rồi vẽ lại', async () => {
  const A = loadAll(DASH);
  const s = A.TA.store.defaults();
  let days = [];
  A.TA.sw.activityDays = () => days;
  let asked = 0;
  A.TA.sw.fetchSummary = async () => { asked += 1; days = ['2026-12-10']; return { available: true }; };
  let rerenders = 0;
  const page = A.TA.registry.pages().find((p) => p.id === 'home');
  page.render({ state: s, query: {} });
  const root = { isConnected: true, querySelector: () => null, classList: { contains: () => false } };
  page.mount(root, { state: s, on() {}, rerender() { rerenders += 1; }, cleanup() {} });
  assert.ok(await until(() => rerenders === 1));
  assert.equal(asked, 1);
});

test('xem-lai-12: bộ máy không có bài Nói & Viết nào thì không vẽ lại', async () => {
  const A = loadAll(DASH);
  const s = A.TA.store.defaults();
  A.TA.sw.activityDays = () => [];
  let asked = 0;
  A.TA.sw.fetchSummary = async () => { asked += 1; return { available: true }; };
  let rerenders = 0;
  const page = A.TA.registry.pages().find((p) => p.id === 'home');
  page.mount({ isConnected: true, querySelector: () => null, classList: { contains: () => false } }, { state: s, on() {}, rerender() { rerenders += 1; }, cleanup() {} });
  assert.ok(await until(() => asked === 1));
  await new Promise((r) => realSetTimeout(r, 30));
  assert.equal(rerenders, 0);
});

// ---------------------------------------------------------------------------
// Bài đã làm (js/features/sw-attempts.js): xem-lai-9, xem-lai-10, chữ dễ hiểu
// ---------------------------------------------------------------------------
const ATT = ['js/features/shared/views.js', 'js/features/sw.js', 'js/features/sw-attempts.js'];
const tile = (kind, qRange, label, n, pct, maxScore) => ({ id: qRange, kind, label, qRange, maxScore, n, runs: n ? 1 : 0, avg: n ? Math.round(pct * maxScore) / 100 : null, pct: n ? pct : null, trend: n ? [{ pct, day: '2026-12-10' }] : [], last: null, prev: null });
const fakeOv = (tasks) => ({ graded: 1, tasks, timeline: { speaking: [], writing: [] } });

test('xem-lai-9: nhãn Nên luyện nằm ở dạng câu có điểm thấp nhất, kể cả khi dạng đó mới có 1 câu', () => {
  const A = loadAll(ATT);
  const ov = fakeOv([
    tile('speaking', 'Q1–2', 'Đọc to đoạn văn', 3, 67, 3), tile('speaking', 'Q3–4', 'Mô tả tranh', 2, 80, 3), tile('speaking', 'Q11', 'Nêu quan điểm', 1, 40, 5),
  ]);
  const out = String(A.TA.swAttempts.overviewHtml(ov));
  const flagged = [...out.matchAll(/<li class="hist-part[^"]*is-weakest[^"]*">([\s\S]*?)<\/li>/g)].map((m) => text(m[1]));
  assert.equal(flagged.length, 1, 'đúng một dạng được gắn nhãn');
  assert.match(flagged[0], /Câu 11/);
  assert.match(flagged[0], /Nên luyện/);
});

test('xem-lai-9: mọi dạng đều từ 80% trở lên thì không gắn nhãn', () => {
  const A = loadAll(ATT);
  const out = String(A.TA.swAttempts.overviewHtml(fakeOv([tile('speaking', 'Q1–2', 'Đọc to đoạn văn', 3, 90, 3), tile('speaking', 'Q11', 'Nêu quan điểm', 1, 85, 5)])));
  assert.doesNotMatch(out, /Nên luyện/);
});

test('giao-dien-18: trang Bài đã làm dùng chữ thường ngày (Câu 1–2, tiêu chí chấm), không Q1–2 hay rubric', () => {
  const A = loadAll(ATT);
  const out = text(A.TA.swAttempts.overviewHtml(fakeOv([tile('speaking', 'Q1–2', 'Đọc to đoạn văn', 3, 67, 3), tile('writing', 'Q8', 'Bài luận nêu ý kiến', 2, 50, 5)])));
  assert.match(out, /Câu 1–2/);
  assert.match(out, /Câu 8/);
  assert.doesNotMatch(out, /\bQ\d|rubric/i);
  const sec = A.TA.sw.sections().find((s) => s.id === 'attempts');
  assert.doesNotMatch(text(sec.render()), /rubric/i);
});

function mountAttempts(A) {
  const handlers = {};
  A.TA.sw.api.get = async () => [];
  const root = fakeEl('root');
  const ctx = { query: {}, on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {} };
  A.TA.sw.sections().find((s) => s.id === 'attempts').mount(root, ctx);
  return { handlers, root };
}

test('xem-lai-10: bộ lọc, kiểu nhóm và ô tìm được giữ khi mở một bài rồi quay về Bài đã làm', async () => {
  const A = loadAll(ATT);
  const sec = A.TA.sw.sections().find((s) => s.id === 'attempts');
  assert.doesNotMatch(String(sec.render()), /aria-pressed="true"[^>]*>\s*Writing|value="gõ thử"/);
  const m = mountAttempts(A);
  m.handlers['click [data-sw-att-kind]']({}, { dataset: { swAttKind: 'writing' } });
  m.handlers['click [data-sw-att-group]']({}, { dataset: { swAttGroup: 'exam' } });
  m.handlers['input [data-sw-att-search]']({}, { value: 'gõ thử' });
  m.handlers['change [data-sw-att-status]']({}, { value: 'graded' });
  await new Promise((r) => realSetTimeout(r, 10));
  // Quay lại: trang vẽ lại từ đầu, các điều khiển mang lại đúng lựa chọn
  const html2 = String(sec.render());
  assert.match(html2, /data-sw-att-kind="writing" aria-pressed="true"/);
  assert.match(html2, /data-sw-att-kind="" aria-pressed="false"/);
  assert.match(html2, /data-sw-att-group="exam" aria-pressed="true"/);
  assert.match(html2, /data-sw-att-group="day" aria-pressed="false"/);
  assert.match(html2, /value="gõ thử"/);
  assert.match(html2, /<option value="graded" selected>/);
});

test('xem-lai-10: bấm lại "Tất cả" thì lần sau cũng về Tất cả', () => {
  const A = loadAll(ATT);
  const sec = A.TA.sw.sections().find((s) => s.id === 'attempts');
  const m = mountAttempts(A);
  m.handlers['click [data-sw-att-kind]']({}, { dataset: { swAttKind: 'writing' } });
  m.handlers['click [data-sw-att-kind]']({}, { dataset: { swAttKind: '' } });
  assert.match(String(sec.render()), /data-sw-att-kind="" aria-pressed="true"/);
});

test('giao-dien-18: thẻ Cấu trúc chuẩn TOEIC ghi Câu 1–2 thay cho Q1–2', () => {
  const A = loadAll(['js/features/shared/views.js', 'js/features/sw.js']);
  const sec = A.TA.sw.sections();
  assert.ok(Array.isArray(sec));
  const src = read('js/features/sw.js');
  assert.match(src, /replace\(\/Q\(\\d\)\/g, 'Câu \$1'\)/);
});
