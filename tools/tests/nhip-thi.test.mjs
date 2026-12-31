// Ngân sách theo ngày thi và tốc độ phản xạ (đặc tả nâng cấp học từ vựng, mục 4.4.1; KT-V2-01..07, KT-V2-43).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/stats.js',
];

const window = { addEventListener() {} };
const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, localStorage: { getItem: () => null, setItem() {} } });
for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
const TA = window.TA;

const U = TA.util;
const clone = (o) => JSON.parse(JSON.stringify(o));
// Ngày thật: hạn mức trong ngày đếm theo t = Date.now() của nhật ký
const TODAY = U.todayISO();
const ago = (n) => U.addDays(TODAY, -n);
const weekday = new Date(`${TODAY}T12:00:00`).getDay();

let seq = 0;
/** Sổ có ngày thi cách hôm nay `days` ngày (null: để trống). */
function fresh(days = null, up = {}, limit = 15) {
  const s = TA.store.defaults();
  s.settings.vocabUpgrade = { ...TA.srs.up(s), ...up };
  s.settings.dailyNewLimit = limit;
  s.settings.examDate = days == null ? '' : U.addDays(TODAY, days);
  return s;
}
const setDays = (s, days) => { s.settings.examDate = U.addDays(TODAY, days); };
const newCards = (s, n = 40) => { for (let i = 0; i < n; i++) TA.vocab.add(s, { word: `moi${++seq}`, meaning: 'nghĩa', date: '2026-01-01' }); };
function dueCard(s, { due = TODAY, interval = 5, ...extra } = {}) {
  const c = TA.vocab.add(s, { word: `on${++seq}`, meaning: 'nghĩa', date: '2026-01-01', ...extra });
  c.srs = { ...c.srs, reps: 2, interval, last: U.addDays(due, -interval), due, stability: interval, difficulty: 5, introduced: '2026-01-01' };
  return Object.assign(c, extra); // add() không chép wrongChoices, hardFlag
}
const run = (s) => TA.srs.buildQueue(s, { today: TODAY });
const ids = (list) => clone(list.map((c) => c.id));
const snap = (s) => JSON.stringify([s.settings.fsrs, s.reviewLog, s.vocab.map((c) => [c.id, c.srs, c.cards])]);

test('KT-V2-01..03: các mốc biên 31/30, 15/14, 8/7, 0 ngày', () => {
  const s = fresh(31);
  newCards(s);
  dueCard(s);
  const before = snap(s);
  const table = [[31, 15], [30, 8], [15, 8], [14, 5], [8, 5], [7, 0], [0, 0]];
  for (const [days, n] of table) {
    setDays(s, days);
    const q = run(s);
    assert.equal(q.fresh.length, n, `còn ${days} ngày`);
    assert.equal(q.hold, n === 0 ? 'exam' : null, `còn ${days} ngày`);
    assert.equal(q.due.length, 1, 'thẻ đến hạn vẫn ôn');
    if (days > 30) assert.equal(q.exam, null);
    else assert.deepEqual(clone(q.exam), { days, cap: n, dailyNewLimit: 15, active: true, prioritize: days <= 14, wrongFilter: days <= 7 });
  }
  assert.equal(snap(s), before, 'không đổi due, cards hay retention');
});

test('KT-V2-02: dailyNewLimit 3 ở +14 ngày ra 3', () => {
  const s = fresh(14, {}, 3);
  newCards(s);
  assert.equal(run(s).fresh.length, 3);
});

test('Thẻ mới đã học hôm nay trừ vào mức của ngày thi', () => {
  const s = fresh(10);
  newCards(s);
  s.vocab[0].srs = { ...s.vocab[0].srs, reps: 1, last: TODAY, due: U.addDays(TODAY, 3), interval: 3, introduced: TODAY };
  assert.equal(run(s).fresh.length, 4);
});

test('KT-V2-04: ngày thi hôm qua hoặc trống thì về như thường', () => {
  const s = fresh(-1);
  newCards(s);
  for (const date of [U.addDays(TODAY, -1), '']) {
    s.settings.examDate = date;
    const q = run(s);
    assert.equal(q.fresh.length, 15);
    assert.equal(q.hold, null);
    assert.equal(q.exam, null);
    assert.equal(s.settings.vocabUpgrade.examBudgetMode, 'auto');
  }
});

test('KT-V2-05: tắt điều chỉnh thì thẻ mới trở lại, bật lại thì về 0', () => {
  const s = fresh(7);
  newCards(s);
  assert.equal(run(s).fresh.length, 0);
  s.settings.vocabUpgrade.examBudgetMode = 'off';
  const q = run(s);
  assert.equal(q.fresh.length, 15);
  assert.equal(q.hold, null);
  assert.equal(q.exam, null);
  s.settings.vocabUpgrade.examBudgetMode = 'auto';
  assert.equal(run(s).fresh.length, 0);
});

test('KT-V2-06: nghỉ > tồn đọng > ngày nhẹ > ngày thi; gỡ dần thì hold đổi theo', () => {
  const s = fresh(14, { easyDays: [weekday], vacationUntil: TODAY });
  newCards(s);
  for (let i = 0; i < 41; i++) dueCard(s, { due: ago(1) });
  const before = snap(s);
  const check = (hold, n) => {
    const q = run(s);
    assert.equal(q.hold, hold);
    assert.equal(q.fresh.length, n);
  };
  check('vacation', 0);
  s.settings.vocabUpgrade.vacationUntil = '';
  check('backlog', 0);
  s.settings.vocabUpgrade.autoPauseNewAt = 0;
  check('easy', 0);
  s.settings.vocabUpgrade.easyDays = [];
  check(null, 5);
  setDays(s, 5);
  check('exam', 0);
  s.settings.vocabUpgrade.easyDays = [weekday];
  check('easy', 0);
  assert.equal(snap(s), before);
});

test('Còn 0–7 ngày: hold exam không chặn thẻ tầng', () => {
  const s = fresh(3);
  newCards(s);
  const c = dueCard(s, { due: U.addDays(TODAY, 19), interval: 20, word: 'agenda', example: 'Check the agenda today please.' });
  const q = run(s);
  assert.equal(q.hold, 'exam');
  assert.equal(q.tierLeft, TA.srs.TIER_OPEN_DAILY);
  assert.deepEqual(clone(q.fresh.map((x) => [x.id, x.kind])), [[c.id, 'context']]);
});

/** Bài đã làm có lỗi "rất chắc mà sai" ở các câu `qids`. */
const mistakes = (s, exId, qids) => s.exercises.push({
  id: exId, scope: '5', status: 'done', doneDate: TODAY,
  mistakes: qids.map((qid) => ({ id: `m-${exId}-${qid}`, qid, confident: true })),
});
const wrong = (days, qid) => [{ word: 'nham', part: '5', qid, at: ago(days) }];

test('KT-V2-07: A (3 ngày, confident) rồi B (10 ngày), C (15 ngày) và D giữ thứ tự thường', () => {
  for (const qid of ['exA:q1', 'q1']) {
    const s = fresh(10);
    const d = dueCard(s);
    const c = dueCard(s, { wrongChoices: wrong(15, 'exA:q1') });
    const b = dueCard(s, { wrongChoices: wrong(10, 'exA:q2') });
    const a = dueCard(s, { wrongChoices: wrong(3, qid) });
    mistakes(s, 'exA', ['q1']);
    const before = snap(s);
    assert.deepEqual(ids(run(s).due), [a.id, b.id, d.id, c.id], `qid ${qid}`);
    setDays(s, 15);
    assert.deepEqual(ids(run(s).due), [d.id, c.id, b.id, a.id], '+15 ngày giữ thứ tự thường');
    setDays(s, 10);
    s.settings.vocabUpgrade.examBudgetMode = 'off';
    assert.deepEqual(ids(run(s).due), [d.id, c.id, b.id, a.id], 'off giữ thứ tự thường');
    assert.equal(snap(s), before);
  }
});

test('Ưu tiên: mốc 14/15 ngày sai, qid bài khác không tính confident, từ khó đứng sau từ sai', () => {
  const s = fresh(14);
  const plain = dueCard(s);
  const old = dueCard(s, { wrongChoices: wrong(15, 'exA:q1') });
  const hard = dueCard(s, { hardFlag: true });
  const other = dueCard(s, { wrongChoices: wrong(2, 'exZ:q1') });
  const edge = dueCard(s, { wrongChoices: wrong(14, 'exA:q1') });
  mistakes(s, 'exA', ['q1']);
  assert.deepEqual(ids(run(s).due), [edge.id, other.id, hard.id, plain.id, old.id]);
});

test('Ưu tiên xếp trước khi cắt theo giới hạn lượt ôn, kể cả thẻ trễ lâu', () => {
  const s = fresh(10);
  dueCard(s);
  dueCard(s, { due: ago(2) });
  const late = dueCard(s, { due: ago(30), wrongChoices: wrong(1, 'on-tap') });
  s.settings.dailyReviewLimit = 1;
  assert.deepEqual(ids(run(s).due), [late.id]);
});

test('TA.stats.reflex: 19 lượt chưa đủ, 20 lượt thì đủ; bỏ lượt quên, học lại, luyện thêm', () => {
  const s = fresh();
  const log = (ms, extra = {}) => s.reviewLog.push({ t: Date.now(), c: 'x', g: 3, r: 0, ms, ...extra });
  for (const m of ['flip', 'mc', 'type', 'teach']) {
    for (let i = 0; i < 19; i++) log([2400, 2500, 6000, 6001][i % 4], m === 'flip' ? {} : { m });
  }
  log(100, { g: 1 });
  log(100, { r: 1 });
  log(100, { x: 1 });
  log(undefined);
  log(-5);
  let r = TA.stats.reflex(s);
  for (const m of ['flip', 'mc', 'type', 'teach']) {
    assert.deepEqual(clone(r[m]), { count: 19, fast: 5, mid: 10, slow: 4, medianMs: 2500, ready: false, note: 'chưa đủ dữ liệu' }, m);
  }
  log(0, { g: 2 });
  log(9000, { m: 'mc' });
  const before = snap(s);
  r = TA.stats.reflex(s);
  assert.deepEqual(clone([r.flip.count, r.flip.fast, r.flip.ready, r.flip.note]), [20, 6, true, '']);
  assert.deepEqual(clone([r.mc.count, r.mc.slow, r.mc.ready]), [20, 5, true]);
  assert.deepEqual(clone([r.type.count, r.type.ready]), [19, false]);
  assert.deepEqual(clone(r.listen), { count: 0, fast: 0, mid: 0, slow: 0, medianMs: null, ready: false, note: 'chưa đủ dữ liệu' });
  assert.equal(snap(s), before);
});
