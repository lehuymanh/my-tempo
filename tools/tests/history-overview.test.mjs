/**
 * Lịch sử làm bài (trang Tiến độ: TA.exam.history, khung ba + một tab) và tổng quan Nói & Viết theo dạng câu
 * (TA.sw.attemptsOverview, tab Bài đã làm). Bộ dữ liệu "xấu nhất" giữ làm kiểm hồi quy: tên đề rất dài, bài không tên,
 * lượt chưa chấm, lượt bỏ quên phòng thi suốt đêm, điểm ghi trên giấy, làm lại câu sai, 0% và 100%, lượt cũ hơn 90 ngày,
 * hơn 12 bộ đề. Dữ liệu tự đặt, không có chữ của đề thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/motion.js',
  'js/core/speech.js', 'js/core/upload.js', 'js/core/sw.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js', 'js/domain/stats.js', 'js/domain/backup.js',
  'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js', 'js/domain/sw.js', 'js/domain/principles.js',
  'js/features/shared/nav.js', 'js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/progress.js',
  'js/features/sw.js', 'js/features/sw-attempts.js',
];

function load() {
  const window = { addEventListener() {}, TA_CONTENT: null, matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, FormData: class { append() {} }, Blob: class {}, requestAnimationFrame: (fn) => fn(),
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { remove() {} } },
      createElement: () => ({ className: '', style: {}, setAttribute() {}, appendChild() {}, querySelector: () => null, remove() {} }),
      querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
      body: { appendChild() {}, append() {}, style: {} }, addEventListener() {}, removeEventListener() {},
    },
  });
  for (const f of FILES) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}

const DAY = 86400000;
const TODAY = '2026-12-17';
const NOW = new Date(2026, 11, 17, 20, 0, 0).getTime();
const iso = (t) => new Date(t).toISOString();
const qsOf = (parts, n) => parts.flatMap((p) => Array.from({ length: n }, (_, i) => ({ id: `q${p}_${i}`, no: Number(p) * 100 + i, part: String(p), options: ['a', 'b', 'c', 'd'], answer: 'A' })));
const answersOf = (qs, ratio) => Object.fromEntries(qs.map((q, i) => [q.id, { chosen: i / qs.length < ratio ? 0 : 1, correct: i / qs.length < ratio }]));
const attempt = (qs, ratio, t, seconds, extra = {}) => {
  const answers = answersOf(qs, ratio);
  return { at: iso(t), answers, correct: Object.values(answers).filter((x) => x.correct).length, total: qs.length, seconds, ...extra };
};
const LONG = 'ETS 2026 Test 10 — Bộ đề luyện thi TOEIC Listening & Reading (bản in lại 2026, có đáp án, lời thoại và giải thích chi tiết từng câu)';

/** Bộ dữ liệu xấu nhất (xem đầu tệp). */
function worstState(TA) {
  const s = TA.store.defaults();
  const full = qsOf([1, 2, 3, 4, 5, 6, 7], 4);
  const ratios = [0.2, 0.35, 0.5, 0.62, 0.74, 0.81, 0.88, 0.93, 1, 0.96, 0.9, 0.86, 0.95, 1];
  s.exercises.push({ id: 'ex_long', kind: 'mock', scope: 'full', status: 'done', date: '2026-12-01', title: LONG, questions: full,
    attempts: ratios.map((r, i) => attempt(full, r, NOW - (ratios.length - i) * 2 * DAY, 3000 + i * 60)) });
  const p5 = qsOf([5], 10);
  s.exercises.push({ id: 'ex_untitled', kind: 'quiz', scope: '5', status: 'done', date: '2026-12-10', title: '', questions: p5, attempts: [
    attempt(p5, 0, NOW - 2 * 3600000, 30),
    { at: iso(NOW - 3600000), answers: Object.fromEntries(p5.map((q) => [q.id, { chosen: 0, correct: null }])), correct: null, total: 10, seconds: 50000 },
  ] });
  s.exercises.push({ id: 'ex_paper', kind: 'mock', scope: 'full', status: 'done', date: '2026-12-16', title: 'Đề thi thử trung tâm (ghi điểm tay)', attempts: [{ paper: true, at: '2026-12-16', correct: 152, total: 200 }] });
  const p6 = qsOf([6], 16);
  s.exercises.push({ id: 'ex_retry', kind: 'quiz', scope: '6', status: 'done', date: '2026-12-15', title: 'Part 6 · Buổi 15/12', questions: p6, attempts: [
    attempt(p6, 0.5, NOW - DAY, 900), { ...attempt(p6.slice(8), 1, NOW - DAY + 600000, 120), retry: true }, attempt(p6, 0.75, NOW - 140 * DAY, 800),
  ] });
  for (let i = 0; i < 14; i++) {
    const q = qsOf([7], 5);
    s.exercises.push({ id: `ex_b${i}`, kind: 'quiz', scope: '7', status: 'done', date: '2026-11-01', title: `Bài tập Part 7 số ${i + 1}`, questions: q, attempts: [attempt(q, (i % 5) / 4, NOW - (20 + i) * DAY, 600)] });
  }
  return s;
}

test('history: gần nhất mới → cũ; bài không tên, chưa chấm, trên giấy, làm lại câu sai đều có cách làm và phạm vi đúng', () => {
  const TA = load();
  const h = TA.exam.history(worstState(TA), { today: TODAY, limit: 6 });
  assert.equal(h.total, 14 + 2 + 1 + 3 + 14);
  assert.deepEqual(clone(h.recent.slice(0, 2).map((r) => [r.exId, r.mode, r.pct, r.seconds])), [['ex_untitled', 'quiz', null, 50000], ['ex_untitled', 'quiz', 0, 30]]);
  const all = TA.exam.history(worstState(TA), { today: TODAY, limit: 99 }).recent;
  const paper = all.find((r) => r.mode === 'paper');
  assert.deepEqual(clone([paper.scope, paper.pct, paper.seconds, paper.href]), ['Cả đề', 76, null, null]);
  assert.equal(all.find((r) => r.mode === 'retry').scope, 'Part 6');
  assert.equal(all.find((r) => r.exId === 'ex_long').scope, 'Cả đề', 'đủ 7 Part: Cả đề');
  assert.equal(all.find((r) => r.exId === 'ex_long').href, '#/quiz/ex_long');
});

test('history: theo Part trong 90 ngày, bỏ làm lại câu sai, điểm trên giấy và lượt cũ; lượt gần nhất, lượt trước, xu hướng', () => {
  const TA = load();
  const h = TA.exam.history(worstState(TA), { today: TODAY });
  const p6 = h.byPart.find((p) => p.part === '6');
  assert.equal(p6.runs, 14 + 1, 'đề dài 14 lượt + một lượt Part 6 trong 90 ngày; làm lại câu sai và lượt 140 ngày trước không tính');
  assert.equal(p6.last.pct, 50);
  const p5 = h.byPart.find((p) => p.part === '5');
  assert.equal(p5.last.pct, 0, 'lượt chưa chấm không có câu chấm: không tính là lượt của Part');
  assert.equal(p5.prev, 100);
  assert.ok(p5.trend.length <= 12 && p5.trend[p5.trend.length - 1].pct === 0, 'xu hướng cũ → mới, mới nhất ở cuối');
  assert.equal(h.byPart.find((p) => p.part === '1').avg, null, 'không có phòng thi: không có thời gian mỗi câu');
});

test('history: thời gian mỗi lượt tính tối đa 3 giờ vào tổng (lượt bỏ quên không làm phình); theo bộ đề có xu hướng ≤ 12 lượt', () => {
  const TA = load();
  const h = TA.exam.history(worstState(TA), { today: TODAY });
  const untitled = h.byTest.find((t) => t.exId === 'ex_untitled');
  assert.equal(untitled.seconds, 3 * 3600 + 30);
  assert.equal(untitled.last.pct, null, 'lượt gần nhất chưa chấm');
  assert.equal(untitled.best.pct, 0);
  const long = h.byTest.find((t) => t.exId === 'ex_long');
  assert.equal(long.runs, 14);
  assert.equal(long.trend.length, 12);
  assert.equal(h.byTest.find((t) => t.exId === 'ex_retry').runs, 2, 'làm lại câu sai không tính là một lượt của bộ');
  assert.ok(h.summary.seconds < 40 * 3600);
});

test('history: câu hay sai (sai từ 2 lượt) có số câu, Part, lần gần nhất; tuần có tỉ lệ nguyên', () => {
  const TA = load();
  const h = TA.exam.history(worstState(TA), { today: TODAY });
  assert.ok(h.hot.length > 0 && h.hot.length <= 20);
  const top = h.hot[0];
  assert.equal(top.exId, 'ex_long');
  assert.ok(top.wrong >= 2 && top.no != null && /^[1-7]$/.test(top.part));
  assert.ok(h.hot.every((w, i) => i === 0 || h.hot[i - 1].wrong >= w.wrong), 'nhiều lần sai trước');
  assert.equal(h.weekly.length, 12);
  assert.ok(h.weekly.every((w) => (w.L == null || Number.isInteger(w.L)) && (w.R == null || Number.isInteger(w.R))));
});

test('Trang Tiến độ: khung Lịch sử làm bài có tóm tắt, bốn tab, tên dài có title, ô Part, Hay sai, nút nhờ AI; chưa có lượt thì trạng thái rỗng', () => {
  const TA = load();
  const page = TA.registry.pages().find((p) => p.id === 'progress');
  const s = worstState(TA);
  const out = String(page.render({ state: s, query: {} }));
  assert.match(out, /id="lich-su-lam-bai"/);
  assert.match(out, /data-ls="recent" aria-selected="true"/);
  for (const t of ['Gần nhất', 'Theo Part', 'Theo bộ đề', 'Hay sai']) assert.match(out, new RegExp(`>${t}</button>`));
  assert.match(out, /data-action="copy-history-ai"/);
  assert.match(out, /Bài không tên/);
  const part = String(page.render({ state: s, query: { ls: 'part' } }));
  assert.match(part, /hist-part hist-band-/);
  assert.match(part, /data-ls="part" aria-selected="true"/);
  const tests = String(page.render({ state: s, query: { ls: 'test' } }));
  assert.ok(tests.includes(`title="${LONG.replace(/&/g, '&amp;')}"`), 'tên dài cắt 2 dòng nhưng rê chuột xem đủ (& đã thoát)');
  assert.match(tests, /Xem thêm \d+ bộ đề, bài/);
  const paperCard = tests.slice(tests.indexOf('Đề thi thử trung tâm'), tests.indexOf('Đề thi thử trung tâm') + 1500);
  assert.match(paperCard, /<dt>Thời gian<\/dt><dd class="num">–<\/dd>/, 'điểm trên giấy không có thời gian: ghi "–", không ghi "dưới 1 phút"');
  const hot = String(page.render({ state: s, query: { ls: 'hot' } }));
  assert.match(hot, /Part sai nhiều nhất/);
  assert.match(hot, />Câu \d+<\/a>/);
  const empty = String(page.render({ state: TA.store.defaults(), query: {} }));
  assert.match(empty, /Chưa có lượt làm nào/);
  assert.doesNotMatch(empty, /data-ls=/);
});

test('Nói & Viết: điểm câu (score, holistic, tổng tiêu chí); tổng quan theo dạng câu, xu hướng, điểm theo thời gian; khung và văn bản cho AI', () => {
  const TA = load();
  assert.equal(TA.sw.questionScore({ score: 2 }), 2);
  assert.equal(TA.sw.questionScore({ scores: [{ criterion: 'pronunciation', score: 3 }, { criterion: 'holistic', score: 1 }] }), 1);
  assert.equal(TA.sw.questionScore({ scores: [{ criterion: 'pronunciation', score: 3 }, { criterion: 'intonation', score: 2 }] }), 5);
  assert.equal(TA.sw.questionScore(null), null);
  const sp = (id, day, q1, q11, mid) => ({ id, kind: 'speaking', statusInfo: { id: 'graded' }, created_at: `${day}T09:00:00`, examTitle: `Đề nói ${id}`, q1, q11, mid });
  const list = [sp('s1', '2026-12-01', 1, 2, 110), sp('s2', '2026-12-08', 2, 3, 140), sp('s3', '2026-12-15', 3, 4, 170),
    { id: 'w1', kind: 'writing', statusInfo: { id: 'graded' }, created_at: '2026-12-10T09:00:00', examTitle: 'Đề viết' },
    { id: 'p1', kind: 'speaking', statusInfo: { id: 'pending_grade' }, created_at: '2026-12-16T09:00:00', examTitle: 'Chờ' }];
  const grades = new Map(list.filter((a) => a.kind === 'speaking' && a.q1).map((a) => [`speaking:${a.id}`, { 1: { score: 2 * a.q1 }, 2: { scores: [{ criterion: 'pronunciation', score: a.q1 }, { criterion: 'intonation_stress', score: a.q1 }] }, 11: { score: a.q11 } }]));
  grades.set('writing:w1', { 8: { score: 4 }, 6: { score: 2 } });
  const scores = new Map(list.filter((a) => a.mid).map((a) => [`speaking:${a.id}`, { scaled_low: a.mid - 10, scaled_high: a.mid + 10 }]));
  const ov = TA.sw.attemptsOverview(list, grades, scores);
  assert.equal(ov.graded, 4, 'chỉ lượt đã chấm');
  const ra = ov.tasks.find((t) => t.id === 'read_aloud');
  assert.deepEqual(clone([ra.n, ra.runs, ra.avg, ra.pct, ra.trend.map((x) => x.pct), ra.last.avg, ra.prev.avg]), [6, 3, 4, 67, [33, 67, 100], 6, 4]);
  assert.equal(ov.tasks.find((t) => t.id === 'express_opinion').avg, 3);
  assert.equal(ov.tasks.find((t) => t.id === 'describe_picture').n, 0);
  assert.equal(ov.tasks.find((t) => t.id === 'opinion_essay').pct, 80);
  assert.deepEqual(clone(ov.timeline.speaking.map((x) => x.mid)), [110, 140, 170]);
  const box = String(TA.swAttempts.overviewHtml(ov));
  assert.match(box, /Tổng quan theo dạng câu/);
  assert.match(box, /data-chart="sw-speaking"/);
  assert.doesNotMatch(box, /data-chart="sw-writing"/, 'Writing chưa có điểm quy đổi: không vẽ biểu đồ rỗng');
  assert.match(box, /Câu 3–4<\/b> <span class="muted small">Mô tả tranh<\/span><\/div><p class="small muted">Chưa có câu được chấm/);
  assert.match(box, /▲ \+1/);
  const ai = TA.swAttempts.overviewAiText(ov);
  assert.match(ai, /Câu 1–2 Đọc to đoạn văn: 4\/6 \(6 câu, 3 lượt\), lượt gần nhất \+2/);
  assert.match(ai, /Điểm quy đổi Speaking gần đây: 110 \(01\/12\), 140 \(08\/12\), 170 \(15\/12\)/);
});
