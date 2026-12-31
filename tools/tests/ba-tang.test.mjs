// Bậc thang 3 tầng (đặc tả nâng cấp học từ vựng, mục 3.3 và 4.3.1): lịch tách riêng, điều kiện mở/ẩn, hạn mức, hoàn tác.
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
  'js/domain/contexts.js',
];

const window = { addEventListener() {} };
const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, localStorage: { getItem: () => null, setItem() {} } });
for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
const TA = window.TA;

const U = TA.util;
const clone = (o) => JSON.parse(JSON.stringify(o));
const bytes = (o) => JSON.stringify(o);
// Ngày thật: hạn mức trong ngày đếm theo t = Date.now() của nhật ký
const TODAY = U.todayISO();
const TOMORROW = U.addDays(TODAY, 1);
const ago = (n) => U.addDays(TODAY, -n);
const weekday = new Date(`${TODAY}T12:00:00`).getDay();

function fresh(up = {}) {
  const s = TA.store.defaults();
  s.settings.vocabUpgrade = { ...TA.srs.up(s), ...up };
  return s;
}
let seq = 0;
/** Thẻ đã học: khoảng ôn `interval`, ôn lần cuối `last`; mặc định có câu ví dụ chứa từ. */
function card(s, { interval = 7, last = ago(1), sentence = true, due = null, ...extra } = {}) {
  const word = extra.word || `agenda${++seq}`;
  const c = TA.vocab.add(s, { word, meaning: 'chương trình', date: '2026-01-01', ...(sentence ? { example: `Check the ${word} today please.` } : {}), ...extra });
  c.srs = { ...c.srs, reps: 3, interval, last, due: due || U.addDays(last, interval), stability: interval, difficulty: 5, introduced: '2026-01-01' };
  return c;
}
/** Lịch của một thẻ tầng đã ôn. */
const sched = ({ interval = 3, last = ago(3), due = null } = {}) => ({
  due: due || U.addDays(last, interval), interval, ease: 2.5, reps: 1, lapses: 0, last, seen: 2, introduced: last, stability: interval, difficulty: 5,
});
const run = (s, opts) => TA.srs.buildQueue(s, { today: TODAY, ...opts });
const faces = (list) => clone(list.map((c) => `${c.id}:${TA.srs.kindOf(c)}`));
const tier = (s, c, today = TODAY) => TA.srs.tierFor(c, s, today);
const answer = (s, c, grade, opts) => TA.srs.answer(s, c.id, grade, { today: TODAY, ...opts });
const lastLog = (s) => s.reviewLog[s.reviewLog.length - 1];

test('Hằng số tầng: ALL_KINDS, TIER_KINDS, TIER_OPEN_DAILY, nhãn; EXTRA_KINDS giữ nguyên', () => {
  assert.deepEqual(clone(TA.srs.EXTRA_KINDS), ['rev', 'listen', 'cloze', 'forms']);
  assert.deepEqual(clone(TA.srs.TIER_KINDS), ['context', 'produce']);
  assert.deepEqual(clone(TA.srs.ALL_KINDS), ['rev', 'listen', 'cloze', 'forms', 'context', 'produce']);
  assert.equal(TA.srs.TIER_OPEN_DAILY, 10);
  assert.equal(TA.srs.EXTRA_LABELS.context, 'Chọn từ cho câu');
  assert.equal(TA.srs.EXTRA_LABELS.produce, 'Gõ từ');
  assert.equal(TA.srs.extraKind({ settings: { extraCard: 'context' } }), null, 'tầng không phải thẻ thêm người học chọn');
});

test('Bẫy 1: chấm context/produce không đổi item.srs một byte; nhật ký ghi k và m', () => {
  for (const kind of ['context', 'produce']) {
    const s = fresh();
    const c = card(s, { interval: 20 });
    const before = bytes(c.srs);
    for (const [grade, opts] of [[3, {}], [1, {}], [3, { relearn: true }], [3, { practice: true }]]) {
      answer(s, c, grade, { kind, m: kind === 'context' ? 'mc' : 'type', ms: 1200, ...opts });
      assert.equal(bytes(c.srs), before, `${kind} ${grade} ${bytes(opts)}`);
      assert.equal(lastLog(s).k, kind);
    }
    assert.ok(c.cards[kind].last === TODAY && c.cards[kind].introduced === TODAY);
    assert.deepEqual(Object.keys(c.cards), [kind]);
    assert.equal(s.reviewLog[0].m, kind === 'context' ? 'mc' : 'type');
    assert.equal(s.reviewLog[0].ms, 1200);
    answer(s, c, 2, { kind, m: 'teach' });
    assert.equal(lastLog(s).m, 'teach');
    assert.equal(bytes(c.srs), before);
  }
});

test('Bẫy 2: mở thẻ tầng không tính là từ mới trong ngày', () => {
  const s = fresh();
  const c = card(s);
  answer(s, c, 3, { kind: 'context' });
  answer(s, c, 3, { kind: 'produce' });
  assert.equal(s.daily[TODAY].nw, 0);
  assert.equal(s.daily[TODAY].rv, 2);
  assert.equal(TA.srs.introducedToday(s, TODAY), 0);
  answer(s, c, 3, { kind: 'rev' });
  assert.equal(s.daily[TODAY].nw, 1, 'thẻ thêm vẫn tính như cũ');
});

test('tierFor tầng 2: khoảng ≥ 7, có câu chứa từ, từ ngày sau lượt đủ điều kiện', () => {
  const s = fresh();
  assert.equal(tier(s, card(s, { interval: 6 })), null);
  assert.equal(tier(s, card(s, { interval: 7 })), 'context');
  assert.equal(tier(s, card(s, { interval: 7, sentence: false })), null);
  const c = card(s, { interval: 7, last: TODAY });
  assert.equal(tier(s, c), null);
  assert.equal(tier(s, c, TOMORROW), 'context');
});

test('tierFor tầng 2: câu lấy từ contexts đã duyệt hoặc bài đã làm; bỏ câu trong badContexts', () => {
  const s = fresh();
  const c = card(s, { sentence: false, word: 'invoice' });
  c.contexts = [{ sentence: 'Send the invoice now.', confirmed: false }];
  assert.equal(tier(s, c), null, 'câu chưa duyệt không dùng');
  c.contexts[0].confirmed = true;
  assert.equal(tier(s, c), 'context');
  c.badContexts = ['send the  Invoice now.'];
  assert.equal(tier(s, c), null);

  const d = card(s, { word: 'warehouse' });
  d.badContexts = [d.example];
  assert.equal(tier(s, d), null);
  TA.contexts._reset();
  s.exercises = [{ id: 'e1', status: 'done', questions: [{ no: 1, prompt: 'The warehouse closes at noon on Friday.' }] }];
  assert.equal(tier(s, d), 'context');
  d.badContexts.push('The warehouse closes at noon on Friday.');
  assert.equal(tier(s, d), null);
});

test('tierFor: tắt tầng, thẻ lỗi sai, cho nghỉ, chờ khám, tầng 1 bị quên, đã có cloze', () => {
  const s = fresh();
  const make = (patch) => Object.assign(card(s, { interval: 20 }), patch);
  assert.equal(tier(fresh({ tiersEnabled: false }), make({})), null);
  assert.equal(tier(s, make({ tags: ['lỗi sai'] })), null);
  assert.equal(tier(s, make({ tags: ['lỗi sai', 'nói-viết'] })), null);
  assert.equal(tier(s, make({ suspended: true })), null);
  assert.equal(tier(s, make({ leech: { paused: true } })), null);
  const forgot = make({});
  forgot.srs.reps = 0;
  assert.equal(tier(s, forgot), null);
  assert.equal(tier(s, make({ cards: { cloze: sched() } })), null);
});

test('tierFor tầng 3: context ≥ 14, nhãn nói-viết, hoặc không có câu và khoảng ≥ 14; cần nghĩa Việt', () => {
  const s = fresh();
  const withContext = (interval, last = ago(3)) => card(s, { interval: 20, cards: undefined, _i: interval, _l: last });
  const a = withContext();
  a.cards = { context: sched({ interval: 13 }) };
  assert.equal(tier(s, a), null);
  a.cards.context.interval = 14;
  assert.equal(tier(s, a), 'produce');
  a.cards.context.last = TODAY;
  assert.equal(tier(s, a), null, 'mở từ ngày sau');

  assert.equal(tier(s, card(s, { interval: 14, sentence: false })), 'produce');
  assert.equal(tier(s, card(s, { interval: 13, sentence: false })), null);
  assert.equal(tier(s, card(s, { interval: 2, sentence: false, tags: ['nói-viết'] })), 'produce');
  assert.equal(tier(s, card(s, { interval: 2, sentence: false, tags: ['nói-viết'], last: TODAY })), null);

  const en = card(s, { interval: 20, sentence: false, tags: ['nói-viết'] });
  en.meaningLang = 'en';
  assert.equal(tier(s, en), null);
  assert.equal(tier(s, Object.assign(card(s, { interval: 20, sentence: false }), { meaning: ' ' })), null);

  s.settings.targetSpeaking = 180;
  assert.equal(tier(s, card(s, { interval: 2 })), null, 'targetSpeaking không mở tầng 3');

  for (const k of ['rev', 'forms', 'produce']) {
    const c = card(s, { interval: 20, sentence: false, tags: ['nói-viết'] });
    c.cards = { [k]: sched() };
    assert.equal(tier(s, c), null, k);
  }
});

test('tierOf đọc lịch, không đọc item.tier; answer ghi tier để công cụ ngoài đọc', () => {
  assert.equal(TA.srs.tierOf({ tier: 3 }), 1);
  assert.equal(TA.srs.tierOf({ cards: { listen: {} } }), 1);
  assert.equal(TA.srs.tierOf({ cards: { context: {} } }), 2);
  assert.equal(TA.srs.tierOf({ cards: { cloze: {} } }), 2);
  for (const k of ['produce', 'rev', 'forms']) assert.equal(TA.srs.tierOf({ cards: { [k]: {} } }), 3, k);
  const s = fresh();
  const c = card(s);
  answer(s, c, 3);
  assert.equal(c.tier, undefined, 'chấm tầng 1 không thêm trường');
  answer(s, c, 3, { kind: 'context' });
  assert.equal(c.tier, 2);
});

test('buildQueue: tầng mới nằm cuối fresh; đến hạn vào due', () => {
  const s = fresh();
  const c = card(s, { interval: 7 });
  const added = TA.vocab.add(s, { word: 'brandnew', meaning: 'mới', date: '2026-01-01' });
  let q = run(s);
  assert.deepEqual(faces(q.fresh), [`${added.id}:main`, `${c.id}:context`]);
  assert.equal(q.tierLeft, 10);
  assert.equal(q.totalNew, 1, 'totalNew chỉ đếm thẻ mới thường');
  answer(s, c, 3, { kind: 'context' });
  q = run(s);
  assert.equal(q.tierLeft, 9);
  assert.ok(!faces(q.fresh).includes(`${c.id}:context`));
  assert.ok(faces(TA.srs.buildQueue(s, { today: c.cards.context.due }).due).includes(`${c.id}:context`));
});

test('Tầng 1 bị quên thì tầng 2, 3 tạm ẩn, lịch giữ nguyên; nhớ lại thì hiện', () => {
  const s = fresh();
  const c = card(s, { interval: 20, due: U.addDays(TODAY, 30) });
  c.cards = { context: sched({ due: TODAY }), produce: sched({ due: TODAY }) };
  assert.deepEqual(faces(run(s).due), [`${c.id}:context`], 'một từ một mặt mỗi ngày');
  const before = bytes(c.cards);
  c.srs.reps = 0;
  assert.equal(run(s).due.length, 0);
  assert.equal(bytes(c.cards), before);
  c.srs.reps = 1;
  assert.equal(run(s).due.length, 1);
});

test('Tắt tiersEnabled: hàng đợi và dự báo bỏ qua tầng, dữ liệu còn nguyên', () => {
  const s = fresh();
  const c = card(s, { interval: 20, due: U.addDays(TODAY, 30) });
  c.cards = { context: sched({ due: TODAY }) };
  card(s);
  const before = bytes(c.cards);
  s.settings.vocabUpgrade.tiersEnabled = false;
  const q = run(s);
  assert.deepEqual([q.due.length, q.fresh.length, q.tierLeft], [0, 0, 0]);
  assert.equal(TA.srs.forecast(s, 3, TODAY)[0].count, 0);
  assert.equal(bytes(c.cards), before);
});

test('Chôn thẻ anh em: thẻ chính đến hạn hoặc mặt khác đã ôn hôm nay thì tầng chờ', () => {
  const s = fresh();
  const c = card(s, { interval: 20, due: TODAY });
  c.cards = { context: sched({ due: TODAY }) };
  assert.deepEqual(faces(run(s).due), [`${c.id}:main`]);
  answer(s, c, 3);
  const q = run(s);
  assert.deepEqual([q.due.length, q.fresh.length], [0, 0]);
});

test('Hạn mức 10 thẻ tầng mới mỗi ngày, không trừ vào dailyNewLimit', () => {
  const s = fresh();
  s.settings.dailyNewLimit = 15;
  const tiered = Array.from({ length: 25 }, () => card(s, { due: U.addDays(TODAY, 5) }));
  for (let i = 0; i < 20; i++) TA.vocab.add(s, { word: `plain${i}`, meaning: 'mới', date: '2026-01-01' });
  let q = run(s);
  assert.equal(q.fresh.filter((c) => TA.srs.kindOf(c) === 'main').length, 15);
  assert.equal(q.fresh.filter((c) => TA.srs.kindOf(c) === 'context').length, 10);
  assert.equal(q.tierLeft, 10);
  for (const c of tiered.slice(0, 3)) answer(s, c, 3, { kind: 'context' });
  q = run(s);
  assert.equal(q.tierLeft, 7);
  assert.equal(q.fresh.filter((c) => TA.srs.kindOf(c) === 'context').length, 7);
  assert.equal(q.fresh.filter((c) => TA.srs.kindOf(c) === 'main').length, 15);
  for (const c of tiered.slice(3, 10)) answer(s, c, 3, { kind: 'context' });
  q = run(s);
  assert.equal(q.tierLeft, 0);
  assert.equal(q.fresh.filter((c) => TA.srs.kindOf(c) === 'context').length, 0);
});

test('Đang hold (nghỉ, tồn đọng, ngày nhẹ) thì không mở tầng mới', () => {
  const cases = [
    ['vacation', { vacationUntil: TODAY }],
    ['backlog', { autoPauseNewAt: 1 }],
    ['easy', { easyDays: [weekday] }],
  ];
  for (const [hold, up] of cases) {
    const s = fresh(up);
    card(s, { due: U.addDays(TODAY, 5) });
    card(s, { sentence: false, interval: 3, due: ago(2) });
    card(s, { sentence: false, interval: 3, due: ago(2) });
    const q = run(s);
    assert.equal(q.hold, hold);
    assert.equal(q.tierLeft, 0, hold);
    assert.equal(q.fresh.length, 0, hold);
  }
});

test('planRun: thẻ tầng không qua Làm quen; giữ cách hỏi `as`', () => {
  const s = fresh();
  const c = card(s);
  const items = TA.srs.planRun({ due: [{ ...c, kind: 'context', as: 'cloze' }], fresh: run(s).fresh }, s);
  assert.deepEqual(clone(items), [
    { id: c.id, kind: 'context', relearn: false, as: 'cloze' },
    { id: c.id, kind: 'context', relearn: false },
  ]);
});

test('forecast và encounters đếm cả thẻ tầng; thẻ tầng đang ẩn không vào dự báo', () => {
  const s = fresh();
  const c = card(s, { interval: 20, due: U.addDays(TODAY, 30) });
  c.cards = { context: sched({ due: TOMORROW }), produce: sched({ due: ago(1) }) };
  assert.deepEqual(clone(TA.srs.forecast(s, 3, TODAY).map((d) => d.count)), [1, 1, 0]);
  assert.equal(TA.srs.encounters(c), c.srs.seen + 2);
  c.srs.reps = 0;
  assert.deepEqual(clone(TA.srs.forecast(s, 3, TODAY).map((d) => d.count)), [0, 0, 0]);
});

test('undo lượt tầng trả sổ về đúng như trước', () => {
  const s = fresh({ leechLapses: 3 });
  const c = card(s);
  const before = bytes({ c, log: s.reviewLog, daily: s.daily });
  const m = TA.srs.mark(s, c.id);
  answer(s, c, 3, { kind: 'context', m: 'mc' });
  assert.equal(TA.srs.undo(s, m), true);
  assert.equal(bytes({ c, log: s.reviewLog, daily: s.daily }), before);
});

test('Một kĩ năng một lịch: đã có lịch tầng thì không mở thêm cloze, rev, forms', () => {
  const s = fresh();
  const c = card(s);
  c.cards = { context: sched(), produce: sched() };
  c.family = [{ word: c.word }, { word: 'agendum' }];
  for (const k of ['cloze', 'rev', 'forms']) assert.equal(TA.srs.extraFor(c, k, TODAY, {}), null, k);
  c.cards.rev = sched();
  assert.equal(TA.srs.extraFor(c, 'rev', TODAY, {}).kind, 'rev', 'lịch đã có thì chạy tiếp');
});
