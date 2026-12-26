/**
 * luyen-diem (luyen-chep-1, 5): điểm quy đổi 10–990 chỉ có khi lần làm phủ cả đề (mọi câu có đáp án của bài đều có mặt và
 * lần làm đã xong). Luyện vài Part, làm từng câu bỏ dở: chỉ số câu đúng. Điểm cũ do lần làm dở ghi vào bài không còn hiện
 * là "Điểm gần nhất" mà không xoá bản ghi nào; điểm gõ tay giữ nguyên.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadAll, check, compile, PATHS } from '../lib/content.mjs';

const ROOT = process.env.LUYEN_DIEM_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

function load(extra = [], inject = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    let src = read(f);
    if (inject[f]) { const tail = src.lastIndexOf('})(window.TA);'); src = `${src.slice(0, tail)}${inject[f]}\n${src.slice(tail)}`; }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}
const TA = load();
const X = TA.exam;
const EXAMPLES = compile(check(loadAll(PATHS.examples)));
function app() {
  const s = TA.store.defaults();
  TA.content.sync(s, clone(EXAMPLES));
  return s;
}
const mockOf = (s) => s.exercises.find((e) => e.exam);
const T0 = Date.parse('2026-10-12T12:00:00.000Z');
const min = (n) => T0 + n * 60000;
const itemOf = (ex, no) => X.items(ex).find((x) => x.no === no);
const KEY = { q1: 1, q7: 0, q8: 2, q32: 3, q33: 0, q71: 2, q101: 1, q102: 3, q131: 0, q147: 2 };

/** Đáp án đúng của câu theo khoá bài mẫu (chỉ số). */
const rightOf = (it) => TA.exercises.keyIdx(it.q);
function answersFor(ex, nos) {
  const a = {};
  for (const no of nos) {
    const it = itemOf(ex, no);
    a[it.id] = { chosen: rightOf(it), confident: false, correct: true };
  }
  return a;
}

test('luyen-chep-1: làm từng câu bỏ dở (2 trong 10 câu) không quy ra điểm cả đề, không ghi vào bài', () => {
  const s = app();
  const ex = mockOf(s);
  const attempt = { at: new Date(min(1)).toISOString(), answers: answersFor(ex, [1, 101]), correct: 2, total: 2, seconds: 60, retry: false };
  ex.attempts = [attempt];
  const est = X.recordEstimate(s, ex, attempt);
  assert.equal(est, null);
  assert.deepEqual([ex.listening, ex.reading, attempt.estimate], [null, null, undefined]);
  assert.equal(TA.exercises.mocks(s).length, 0);
});

test('luyen-chep-1: làm từng câu đủ mọi câu có đáp án thì vẫn có điểm ước tính', () => {
  const s = app();
  const ex = mockOf(s);
  const nos = X.items(ex).map((x) => x.no);
  const attempt = { at: new Date(min(1)).toISOString(), answers: answersFor(ex, nos), correct: 10, total: 10, seconds: 600, retry: false };
  ex.attempts = [attempt];
  const est = X.recordEstimate(s, ex, attempt);
  assert.ok(est && est.listening > 0 && est.reading > 0);
  assert.deepEqual([ex.listening, ex.reading], [est.listening, est.reading]);
  assert.deepEqual(clone(attempt.estimate).listening, est.listening);
});

test('luyen-chep-5: Luyện vài Part nộp xong chỉ có số câu đúng, không ghi điểm đè điểm cũ', () => {
  const s = app();
  const ex = mockOf(s);
  ex.listening = 400; ex.reading = 300; // điểm của lần thi thật trước
  ex.examRun = X.begin(ex, { mode: 'luyen', now: T0, parts: ['2', '5'] });
  const res = X.finish(s, ex, min(10));
  assert.equal(res.estimate, null);
  assert.deepEqual([ex.listening, ex.reading], [400, 300]);
  assert.deepEqual([res.attempt.exam.listening, res.attempt.exam.reading], [null, null]);
  assert.equal(X.breakdown(ex, res.attempt, s.settings).estimate, null);
});

test('luyen-chep-5: Luyện đủ mọi Part (chọn hết) vẫn quy điểm; Thi thật bỏ trống vẫn quy điểm, câu bỏ trống tính sai', () => {
  const s = app();
  const ex = mockOf(s);
  ex.examRun = X.begin(ex, { mode: 'luyen', now: T0, parts: ['1', '2', '3', '4', '5', '6', '7'] });
  const r1 = X.finish(s, ex, min(10));
  assert.ok(r1.estimate, 'đủ mọi Part');
  const s2 = app();
  const ex2 = mockOf(s2);
  ex2.examRun = X.begin(ex2, { mode: 'that', now: T0 });
  const r2 = X.finish(s2, ex2, min(10));
  assert.ok(r2.estimate, 'Thi thật nộp trống vẫn có điểm');
  assert.equal(X.breakdown(ex2, r2.attempt, s2.settings).estimate.listening, r2.estimate.listening);
});

/** Dữ liệu 2.8.0 đến 2.10.0: một lần thi đủ có điểm, rồi một lần Luyện vài Part đã ghi điểm đè lên bài. */
function legacy() {
  const s = app();
  const ex = mockOf(s);
  ex.examRun = X.begin(ex, { mode: 'that', now: T0 });
  const full = X.finish(s, ex, min(30)).attempt; // thi thật nộp trống: điểm thấp nhưng là điểm thật
  const L = full.exam.listening, R = full.exam.reading;
  const answers = answersFor(ex, [7, 8, 101]);
  const wrong = Object.values(answers)[1];
  Object.assign(wrong, { chosen: (wrong.chosen + 1) % 3, correct: false });
  const part = { at: new Date(min(90)).toISOString(), answers, correct: 2, total: 3, seconds: 120, retry: false,
    exam: { mode: 'luyen', untimed: false, auto: false, parts: ['2', '5'], extra: 0, minutes: 10, marked: [], readingSeconds: null, listening: 495, reading: 495, table: 'pltmax-2024', proportional: true } };
  ex.attempts.push(part);
  Object.assign(ex, { listening: 495, reading: 495, doneAt: '2026-10-12' });
  return { s, ex, full, part, L, R };
}

test('luyen-chep-5: điểm cũ do lần Luyện vài Part ghi đè không còn là "Điểm gần nhất"; điểm của lần thi đủ trở lại, bản ghi giữ nguyên', () => {
  const { s, ex, full, part, L, R } = legacy();
  const before = JSON.stringify(s.exercises);
  const m = X.mocks(s);
  assert.deepEqual(clone(m.map((e) => [e.id, e.listening, e.reading])), [[ex.id, L, R]]);
  const last = TA.stats.latestScore(s);
  assert.equal(last.value, L + R);
  assert.equal(TA.stats.fourSkills(s).skills.find((k) => k.id === 'listening').score, L);
  assert.deepEqual(clone(X.scoreTimeline(s).map((r) => [r.mode, r.total])), [['that', L + R]], 'biểu đồ: không có lần luyện');
  assert.equal(X.estimateOf(part, ex), null);
  assert.ok(X.estimateOf(full, ex));
  assert.equal(JSON.stringify(s.exercises), before, 'không ghi lại bản ghi nào');
});

test('luyen-chep-1: chỉ có lần làm dở đã ghi điểm sai thì không có điểm nào; điểm gõ tay giữ nguyên', () => {
  const s = app();
  const ex = mockOf(s);
  const at = new Date(min(1)).toISOString();
  ex.attempts = [{ at, answers: answersFor(ex, [1, 101]), correct: 2, total: 2, seconds: 60, retry: false, estimate: { listening: 495, reading: 495, table: 'pltmax-2024', proportional: true } }];
  Object.assign(ex, { listening: 495, reading: 495, status: 'done', doneAt: '2026-10-12' });
  assert.equal(X.mocks(s).length, 0);
  assert.equal(TA.stats.latestScore(s), null);
  // người học gõ tay một điểm khác: giữ
  Object.assign(ex, { listening: 300, reading: 280 });
  assert.deepEqual(clone(X.mocks(s).map((e) => [e.listening, e.reading])), [[300, 280]]);
  assert.equal(TA.stats.latestScore(s).value, 580);
  assert.deepEqual(clone(X.scoreTimeline(s).map((r) => [r.mode, r.total])), [['tay', 580]]);
});

test('luyen-chep-5: chấm lại theo đáp án mới không ghi điểm cho lần làm dở', () => {
  const { s, ex } = legacy();
  const [a, b] = [ex.listening, ex.reading];
  X.rescore(s, ex);
  assert.deepEqual([ex.listening, ex.reading], [a, b]);
});

// ---------- Trang #/exam/:id (vẽ trong vm) ----------
function loadPage() {
  const T = load(['js/features/shared/views.js', 'js/features/exam.js'], {
    'js/features/exam.js': '  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; } };',
  });
  const s = T.store.defaults();
  T.content.sync(s, clone(EXAMPLES));
  T.store.get = () => s;
  const page = T.registry.pages().find((p) => p.id === 'exam');
  return { T, s, attach: (id) => T.__exam.attach(id), render: (ex, query) => String(page.render({ state: s, params: { id: ex.id }, query: query || {} })) };
}
const listenOf = (s) => s.exercises.find((e) => e.contentKey && e.contentKey.endsWith(':nghe-part1-3'));

test('luyen-chep-3: Xem lại sau khi Luyện Part 3, nút Nghe lại của mỗi câu phát đúng băng của câu đó (không phải câu cùng số thứ tự ở Part 1)', () => {
  const { T, s, render } = loadPage();
  const L = listenOf(s);
  const E = T.exam;
  L.examRun = E.begin(L, { mode: 'luyen', now: T0, parts: ['3'] });
  E.finish(s, L, min(5));
  const out = render(L, { view: 'review' });
  const idxs = [...out.matchAll(/data-replay="(\d+)"/g)].map((m) => Number(m[1]));
  assert.ok(idxs.length >= 1, 'có nút Nghe lại');
  for (const i of idxs) {
    const seg = E.replaySegment(L, i, undefined, null);
    assert.match(seg.src, /p3-hoi-thoai/, `chỉ số ${i}: băng đoạn hội thoại Part 3`);
  }
  // Mỗi nút đứng trong thẻ của câu Part 3 và trỏ tới đúng câu
  const whole = E.items(L, null);
  for (const m of out.matchAll(/data-qid="([^"]+)"[\s\S]*?data-replay="(\d+)"/g)) assert.equal(whole[Number(m[2])].id, m[1]);
});

const textOf = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Đề đủ cỡ: Part 2 (25 câu) và Part 5 (30 câu), để phút chuẩn của từng Part hiện rõ. */
function sizedExam() {
  const q = (no, part) => ({ id: `q${no}`, no, part, choices: part === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu' });
  const qs = [];
  for (let i = 0; i < 6; i++) qs.push(q(1 + i, '1'));
  for (let i = 0; i < 25; i++) qs.push(q(7 + i, '2'));
  for (let i = 0; i < 39; i++) qs.push(q(32 + i, '3'));
  for (let i = 0; i < 30; i++) qs.push(q(71 + i, '4'));
  for (let i = 0; i < 30; i++) qs.push(q(101 + i, '5'));
  for (let i = 0; i < 16; i++) qs.push(q(131 + i, '6'));
  for (let i = 0; i < 54; i++) qs.push(q(147 + i, '7'));
  return { id: 'full', title: 'Đề đủ', kind: 'mock', scope: 'full', exam: { layout: 'cbt' }, questions: qs };
}

test('luyen-chep-6: trộn Part nghe với Part đọc, đồng hồ phần đọc chỉ nhận phút của Part đọc; phút nghe ở trường listen', () => {
  const ex = sizedExam();
  const t = (parts, extra = 0) => { const r = X.practiceTime(parts, extra, ex); return [r.standard, r.minutes, r.clock, r.listen]; };
  assert.deepEqual(t(['5']), [23, 23, 'reading', 0], 'Part 5 lẻ: 23 phút');
  assert.deepEqual(t(['2', '5']), [23, 23, 'reading', 10], 'Part 2 + 5: đọc 23 phút, nghe 10');
  assert.deepEqual(t(['4', '5']), [23, 23, 'reading', 13]);
  assert.deepEqual(t(['3', '4', '6']), [12, 12, 'reading', 30]);
  assert.deepEqual(t(['1', '7']), [40, 40, 'reading', 5]);
  assert.deepEqual(t(['2', '5'], 1), [23, 28, 'reading', 10], 'cộng thêm 5 phút vào phần đọc');
  assert.deepEqual(t(['1', '2']), [15, 15, 'listening', 0], 'chỉ Part nghe: như cũ');
  const run = X.begin(ex, { mode: 'luyen', now: T0, parts: ['2', '5'] });
  const r = X.startReading(run, ex, T0);
  assert.equal(r.deadlines.reading, new Date(min(23)).toISOString());
});

test('luyen-chep-13: lời ở ô "Có giải thích ngay" nói đúng chuyện lượt làm dở tự lưu', () => {
  const { s, render } = loadPage();
  const ex = s.exercises.find((e) => e.contentKey && e.contentKey.endsWith(':nghe-part1-3')) || s.exercises.find((e) => (e.questions || []).some((q) => q.prompt));
  s.exercises.push({ ...clone(ex), id: 'chu', examRun: null, exam: undefined });
  const exp = s.exercises.find((e) => e.id === 'chu');
  const out = textOf(render(exp));
  assert.match(out, /Có giải thích ngay/);
  assert.doesNotMatch(out, /mất phần đã làm/);
  assert.match(out, /Lượt làm dở tự lưu trên máy, mở lại đề để làm tiếp\./);
});

test('luyen-chep-14: Luyện không giới hạn giờ không ghi số phút ở Directions phần đọc và ở đầu trang kết quả', () => {
  const { T, s, render, attach } = loadPage();
  const q = (no, part) => ({ id: `r${no}`, no, part, prompt: 'The report ___ ready.', options: ['is', 'are', 'be', 'been'], answer: 'A', answerSource: 'tai-lieu' });
  const ex = { id: 'doc', title: 'Đề đọc', kind: 'mock', scope: 'R', exam: { layout: 'cbt' }, questions: [q(101, '5'), q(102, '5'), q(131, '6')], attempts: [] };
  s.exercises.push(ex);
  const E = T.exam;
  ex.examRun = E.begin(ex, { mode: 'luyen', now: T0, untimed: true, parts: ['5', '6'] });
  attach(ex.id);
  const out = textOf(render(ex));
  assert.match(out, /Reading test/);
  assert.doesNotMatch(out, /minutes/);
  // đối chứng: có giờ thì vẫn ghi số phút
  ex.examRun = E.begin(ex, { mode: 'luyen', now: T0, parts: ['5', '6'] });
  attach(ex.id);
  assert.match(textOf(render(ex)), /Reading test · \d+ minutes/);
  // kết quả
  ex.examRun = E.begin(ex, { mode: 'luyen', now: T0, untimed: true, parts: ['5', '6'] });
  E.finish(s, ex, min(5));
  const res = textOf(render(ex, { view: 'result' }));
  const head = res.slice(0, res.indexOf('Xem lại từng câu'));
  assert.doesNotMatch(head, / · \d+ phút/);
  assert.match(head, /Luyện/);
});
