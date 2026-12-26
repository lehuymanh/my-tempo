/**
 * may-cham, giao-dien-11: bảng dạng câu (TA.sw.TASKS) khớp thang chấm của bộ máy.
 * Câu 1-2 có hai tiêu chí (phát âm 3 + ngữ điệu 3) nên tối đa 6 điểm/câu; tổng Speaking 41, Writing 28.
 * Số của bộ máy đọc thẳng từ engine/src/toeic_grader/grading/validate.py (CRITERIA) và exams/timings.py.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function load() {
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: { documentElement: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {}, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }),
    URL, URLSearchParams, AbortController, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js',
    'js/core/router.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/domain/sw-guide.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  return win.TA;
}

/** CRITERIA của bộ máy: { read_aloud: [['pronunciation', 3], ['intonation_stress', 3]], ... } */
function engineCriteria() {
  const src = read('engine/src/toeic_grader/grading/validate.py');
  const block = /^CRITERIA[^=]*=\s*\{([\s\S]*?)^\}/m.exec(src);
  assert.ok(block, 'tìm thấy CRITERIA trong validate.py');
  const out = {};
  for (const m of block[1].matchAll(/"(\w+)":\s*\(([\s\S]*?)\),\s*$/gm)) {
    out[m[1]] = [...m[2].matchAll(/\("(\w+)",\s*(\d+)\)/g)].map((c) => [c[1], Number(c[2])]);
  }
  return out;
}

/** Số câu của từng dạng theo STANDARD của bộ máy (timings.py): { q: task } */
function engineTaskByQuestion() {
  const src = read('engine/src/toeic_grader/exams/timings.py');
  const out = {};
  for (const m of src.matchAll(/^\s*(\d+):\s*QuestionSpec\(\d+,\s*"(\w+)"/gm)) out[Number(m[1])] = m[2];
  return out;
}

test('giao-dien-11: maxScore của từng dạng Speaking = tổng điểm tiêu chí của bộ máy (câu 1-2 là 3 + 3)', () => {
  const TA = load();
  const crit = engineCriteria();
  assert.deepEqual(Object.keys(crit).sort(), ['describe_picture', 'express_opinion', 'read_aloud', 'respond_info', 'respond_questions']);
  for (const t of TA.sw.TASKS.filter((x) => x.kind === 'speaking')) {
    const top = crit[t.id].reduce((s, [, p]) => s + p, 0);
    assert.equal(t.maxScore, top, `${t.id}: bảng ghi ${t.maxScore}, bộ máy ${top}`);
  }
  assert.equal(TA.sw.TASKS.find((t) => t.id === 'read_aloud').maxScore, 6);
});

test('giao-dien-11: cộng điểm tối đa từng câu của Speaking ra đúng RAW_MAX (41) và khớp bộ máy', () => {
  const TA = load();
  const crit = engineCriteria();
  const sp = TA.sw.TASKS.filter((t) => t.kind === 'speaking');
  const total = sp.reduce((s, t) => s + t.questions.length * t.maxScore, 0);
  assert.equal(total, TA.sw.RAW_MAX.speaking);
  assert.equal(total, 41);
  const scale = read('engine/src/toeic_grader/grading/scale.py');
  assert.equal(Number(/^RAW_MAX\s*=\s*(\d+)/m.exec(scale)[1]), total, 'RAW_MAX của bộ máy');
  // mỗi câu 1..11 thuộc đúng một dạng và dạng đó là dạng bộ máy dùng cho câu ấy
  const byQ = engineTaskByQuestion();
  for (let q = 1; q <= 11; q += 1) {
    const t = sp.filter((x) => x.questions.includes(q));
    assert.equal(t.length, 1, `câu ${q} thuộc một dạng`);
    assert.equal(t[0].id, byQ[q], `câu ${q}: dạng`);
    assert.equal(t[0].maxScore, crit[byQ[q]].reduce((s, [, p]) => s + p, 0));
  }
});

test('giao-dien-11: Writing cộng ra 28; bảng tự rà (sw-guide) cùng số với bảng dạng câu', () => {
  const TA = load();
  const wr = TA.sw.TASKS.filter((t) => t.kind === 'writing');
  assert.equal(wr.reduce((s, t) => s + t.questions.length * t.maxScore, 0), TA.sw.RAW_MAX.writing);
  for (const t of TA.sw.TASKS) assert.equal(TA.swGuide.maxScoreForTask(t.id), t.maxScore, `${t.id}: sw-guide`);
});

test('giao-dien-11: điểm một câu 1-2 là tổng hai tiêu chí, nên tổng quan theo dạng câu tính trên 6', () => {
  const TA = load();
  assert.equal(TA.sw.questionScore({ scores: [{ criterion: 'pronunciation', score: 3 }, { criterion: 'intonation_stress', score: 2 }] }), 5);
  assert.equal(TA.sw.questionScore({ scores: [{ criterion: 'holistic', score: 2 }] }), 2);
  assert.equal(TA.sw.questionScore({ score: 4 }), 4);
  const a = { id: 's1', kind: 'speaking', statusInfo: { id: 'graded' }, created_at: '2026-12-01T09:00:00', examTitle: 'Đề' };
  const two = (p, i) => ({ scores: [{ criterion: 'pronunciation', score: p }, { criterion: 'intonation_stress', score: i }] });
  const ov = TA.sw.attemptsOverview([a], new Map([['speaking:s1', { 1: two(3, 3), 2: two(3, 3) }]]), new Map());
  const ra = ov.tasks.find((t) => t.id === 'read_aloud');
  assert.equal(ra.maxScore, 6);
  assert.equal(ra.avg, 6);
  assert.equal(ra.pct, 100, 'đủ điểm hai tiêu chí là 100%, không phải 200%');
});

test('phong-speaking-1: lời khoá nút chấm nói rõ cách chấm phần đã nói khi bài bị ngắt giữa chừng', () => {
  const TA = load();
  const cut = [
    { q: 5, has_audio: true, status: 'analyzed' },
    { q: 6, has_audio: true, status: 'analyzed' },
    { q: 7, has_audio: false, status: 'pending' },
  ];
  const msg = TA.sw.speakingGradeBlock(cut, {});
  assert.match(msg, /câu 7 chưa có bản ghi/);
  assert.match(msg, /Nộp phần đã nói \(2 câu\)/);
  // không có câu nào được ghi thì không có gì để nộp: không nhắc nút
  assert.doesNotMatch(TA.sw.speakingGradeBlock([{ q: 5, has_audio: false, status: 'pending' }], {}), /Nộp phần đã nói/);
  // đủ câu mà lỗi phân tích: lời cũ, không nhắc nộp
  assert.doesNotMatch(TA.sw.speakingGradeBlock([{ q: 5, has_audio: true, status: 'failed' }], {}), /Nộp phần đã nói/);
  assert.equal(TA.sw.speakingGradeBlock([{ q: 5, has_audio: true, status: 'analyzed' }], {}), '');
});
