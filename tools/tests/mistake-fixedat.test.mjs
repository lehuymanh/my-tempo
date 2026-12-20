/**
 * P1-10: mốc thời điểm sửa lỗi `mistake.fixedAt` (ISO) — ghi khi lỗi được đánh dấu đã sửa
 * (làm lại đúng trong applyMistakes, drill đủ 2 ngày trong recordMistakeDrill, tick tay trong form/Sổ lỗi sai),
 * giữ nguyên mốc cũ khi vẫn đúng, và xoá mốc khi lỗi sai lại. Bản ghi cũ không có field → null, không vỡ.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

function load() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN]) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}

const TA = load();

/** Bài một câu có đáp án B; state tối thiểu cho applyMistakes/recordMistakeDrill. */
function freshState() {
  const ex = {
    id: 'e1', title: 'Bài test', scope: '5', kind: 'homework', date: '2026-12-20',
    questions: [{ id: 'q1', no: 1, prompt: 'Chọn đáp án đúng', options: ['a', 'b', 'c', 'd'], answer: 'B', explain: 'Vì B đúng.' }],
    attempts: [], mistakes: [],
  };
  return { state: { exercises: [ex], vocab: [] }, ex };
}

test('newMistake: fixedAt mặc định null (bản ghi cũ không vỡ)', () => {
  const m = TA.exercises.newMistake({ q: 'Câu 1' });
  assert.equal(m.fixed, false);
  assert.equal(m.fixedAt, null);
});

test('applyMistakes: đúng lại ghi fixedAt once, giữ mốc cũ, sai lại thì xoá mốc', () => {
  const { state, ex } = freshState();
  // Lần 1: sai → lỗi mở, chưa có mốc
  TA.exercises.applyMistakes(state, ex, { q1: { chosen: 0, confident: false, correct: false } });
  const m = ex.mistakes[0];
  assert.ok(m, 'phải tạo lỗi sai');
  assert.equal(m.fixed, false);
  assert.equal(m.fixedAt, null);
  // Lần 2: đúng lại → fixed + fixedAt hợp lệ
  TA.exercises.applyMistakes(state, ex, { q1: { chosen: 1, confident: false, correct: true } });
  assert.equal(m.fixed, true);
  assert.ok(m.fixedAt && !Number.isNaN(Date.parse(m.fixedAt)), 'fixedAt phải là ISO hợp lệ');
  // Lần 3: vẫn đúng → giữ nguyên mốc cũ, không ghi đè
  const first = m.fixedAt;
  TA.exercises.applyMistakes(state, ex, { q1: { chosen: 1, correct: true } });
  assert.equal(m.fixedAt, first);
  // Lần 4: sai lại → bỏ fixed và xoá mốc
  TA.exercises.applyMistakes(state, ex, { q1: { chosen: 0, correct: false } });
  assert.equal(m.fixed, false);
  assert.equal(m.fixedAt, null);
});

test('recordMistakeDrill: đủ 2 ngày ghi fixedAt; sai lại xoá mốc; bản ghi cũ (không fixedAt) vẫn chạy', () => {
  const { state, ex } = freshState();
  TA.exercises.applyMistakes(state, ex, { q1: { chosen: 0, correct: false } });
  const m = ex.mistakes[0];
  // Cố tình xoá fixedAt để mô phỏng bản ghi cũ
  delete m.fixedAt;
  // Ngày 1: đúng → streak 1, chưa fixed
  TA.exercises.recordMistakeDrill(state, 'e1', m.id, { correct: true, today: '2026-12-20' });
  assert.equal(m.fixed, false);
  assert.equal(m.fixedAt ?? null, null);
  // Ngày 2: đúng → streak 2 → fixed + ghi mốc
  TA.exercises.recordMistakeDrill(state, 'e1', m.id, { correct: true, today: '2026-12-21' });
  assert.equal(m.fixed, true);
  assert.ok(m.fixedAt && !Number.isNaN(Date.parse(m.fixedAt)));
  // Cùng ngày đúng thêm: không đổi mốc
  const first = m.fixedAt;
  TA.exercises.recordMistakeDrill(state, 'e1', m.id, { correct: true, today: '2026-12-21' });
  assert.equal(m.fixedAt, first);
  // Sai → bỏ fixed + xoá mốc
  TA.exercises.recordMistakeDrill(state, 'e1', m.id, { correct: false, today: '2026-12-22' });
  assert.equal(m.fixed, false);
  assert.equal(m.fixedAt, null);
});
