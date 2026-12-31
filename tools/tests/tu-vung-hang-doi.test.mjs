// Hàng đợi ôn mới (đặc tả nâng cấp học từ vựng, mục 4.1.4): nghỉ, chôn anh em, hai giỏ trễ, ngày nhẹ, tự dừng thẻ mới.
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
];

function loadApp(files = FILES) {
  const window = { addEventListener() {} };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return window.TA;
}

const TA = loadApp();
const U = TA.util;
const clone = (o) => JSON.parse(JSON.stringify(o));
// Ngày thật: reviewsToday và hạn mức trễ lâu đếm theo t = Date.now() của nhật ký
const TODAY = U.todayISO();
const ago = (n) => U.addDays(TODAY, -n);
const weekday = new Date(`${TODAY}T12:00:00`).getDay();

function fresh(up = {}) {
  const s = TA.store.defaults();
  s.settings.vocabUpgrade = { ...TA.srs.up(s), ...up };
  return s;
}
let seq = 0;
const newCard = (s, extra = {}) => TA.vocab.add(s, { word: `moi${++seq}`, meaning: 'nghĩa', date: '2026-01-01', ...extra });
function dueCard(s, due = TODAY, extra = {}) {
  const c = TA.vocab.add(s, { word: `on${++seq}`, meaning: 'nghĩa', date: '2026-01-01', ...extra });
  c.srs = { ...c.srs, reps: 2, interval: 5, last: U.addDays(due, -5), due, stability: 5, difficulty: 5, introduced: '2026-01-01' };
  return c;
}
const ids = (list) => clone(list.map((c) => c.id));
const run = (s, opts) => TA.srs.buildQueue(s, { today: TODAY, ...opts });

test('up(): đủ 12 mặc định khi thiếu state hoặc settings; giá trị hỏng về mặc định, số ngoài khoảng thì kẹp', () => {
  const d = {
    onboarding15s: true, burySiblings: true, autoPauseNewAt: 40, leechLapses: 8, tiersEnabled: true, typingInTier3: true,
    teachMeHint: true, examBudgetMode: 'auto', vacationUntil: '', easyDays: [], lookupInline: true, slashReading: false,
  };
  for (const st of [undefined, null, {}, { settings: {} }, { settings: { vocabUpgrade: null } }]) assert.deepEqual(clone(TA.srs.up(st)), d);
  const u = TA.srs.up({ settings: { vocabUpgrade: { burySiblings: false, autoPauseNewAt: 9999, leechLapses: 1, easyDays: 'x', vacationUntil: 5 } } });
  assert.equal(u.burySiblings, false);
  assert.equal(u.autoPauseNewAt, 500);
  assert.equal(u.leechLapses, 3);
  assert.deepEqual(clone(u.easyDays), []);
  assert.equal(u.vacationUntil, '');
  assert.equal(TA.srs.up({ settings: { vocabUpgrade: { autoPauseNewAt: 0 } } }).autoPauseNewAt, 0);
});

test('Trả đủ trường cũ và mới; hold = null khi không bị chặn', () => {
  const s = fresh();
  dueCard(s);
  newCard(s);
  const q = run(s);
  assert.deepEqual(
    { due: q.due.length, fresh: q.fresh.length, totalDue: q.totalDue, totalNew: q.totalNew, overdue: q.overdue, late7: q.late7, late8: q.late8, buried: q.buried, hold: q.hold, tierLeft: q.tierLeft },
    { due: 1, fresh: 1, totalDue: 1, totalNew: 1, overdue: 0, late7: 0, late8: 0, buried: 0, hold: null, tierLeft: 0 },
  );
});

test('Nghỉ: tính cả ngày cuối; force và lọc buổi học bỏ qua; hết kỳ nghỉ thì thẻ trễ vào hai giỏ, due không đổi', () => {
  const s = fresh({ vacationUntil: TODAY });
  const late = dueCard(s, ago(3));
  newCard(s);
  const q = run(s);
  assert.equal(q.hold, 'vacation');
  assert.deepEqual([q.due.length, q.fresh.length, q.totalDue, q.totalNew, q.overdue], [0, 0, 1, 1, 1]);
  for (const opts of [{ force: true }, { ignoreLimits: true }]) {
    const f = run(s, opts);
    assert.deepEqual([f.hold, f.due.length, f.fresh.length], [null, 1, 1]);
  }
  const after = TA.srs.buildQueue(s, { today: U.addDays(TODAY, 1) });
  assert.deepEqual([after.hold, after.due.length, after.late7], [null, 1, 1]);
  assert.equal(late.srs.due, ago(3));
});

test('Loại thẻ cho nghỉ và thẻ hay quên đang chờ khám; khám xong (paused: false) thì quay lại', () => {
  const s = fresh();
  dueCard(s).suspended = true;
  const leech = dueCard(s);
  leech.leech = { flaggedAt: ago(1), note: '', clinicCount: 0, paused: true };
  const ok = dueCard(s);
  assert.deepEqual(ids(run(s).due), [ok.id]);
  assert.deepEqual(ids(run(s, { ignoreLimits: true }).due), [ok.id]);
  assert.equal(TA.srs.forecast(s, 1, TODAY)[0].count, 1);
  leech.leech.paused = false;
  assert.equal(run(s).due.length, 2);
});

test('Chôn anh em: một từ một mặt, ưu tiên thẻ chính, không sửa due, vẫn chôn khi ignoreLimits', () => {
  const s = fresh();
  s.settings.extraCard = 'rev';
  const c = dueCard(s);
  c.cards = { rev: { ...c.srs, due: ago(2), last: ago(9) } };
  for (const opts of [{}, { ignoreLimits: true }, { filter: () => true, ignoreLimits: true }]) {
    const q = run(s, opts);
    assert.equal(q.due.length, 1);
    assert.equal(TA.srs.kindOf(q.due[0]), 'main');
    assert.equal(q.buried, 1);
    assert.equal(q.totalDue, 1);
  }
  assert.equal(c.cards.rev.due, ago(2));
  s.settings.vocabUpgrade.burySiblings = false;
  assert.equal(run(s).due.length, 2);
  assert.equal(run(s).buried, 0);
});

test('Chôn anh em: mặt đã ôn hôm nay làm mọi mặt khác chờ (kể cả mặt tầng chưa vào hàng đợi)', () => {
  const s = fresh();
  s.settings.extraCard = 'rev';
  const a = dueCard(s);
  a.cards = { rev: { ...a.srs, due: TODAY, last: ago(3) } };
  TA.srs.answer(s, a.id, 3, { today: TODAY });
  const b = dueCard(s);
  b.cards = { context: { ...b.srs, due: U.addDays(TODAY, 4), last: TODAY } };
  const q = run(s);
  assert.equal(q.due.length, 0);
  assert.equal(q.buried, 3); // rev của a; thẻ chính và thẻ rev mới của b
  assert.equal(q.fresh.length, 0);
  assert.equal(TA.srs.buildQueue(s, { today: U.addDays(TODAY, 1) }).due.length, 2);
});

test('Chôn anh em: thẻ thêm mới không đi cùng ngày với thẻ chính đến hạn', () => {
  const s = fresh();
  s.settings.extraCard = 'rev';
  const c = dueCard(s);
  const q = run(s);
  assert.deepEqual([q.due.length, q.fresh.length, q.buried, q.totalNew], [1, 0, 1, 0]);
  TA.srs.answer(s, c.id, 3, { today: TODAY });
  assert.equal(run(s).fresh.length, 0);
});

test('Tồn đọng không tính thẻ đến hạn đúng hôm nay', () => {
  const s = fresh();
  for (let i = 0; i < 45; i++) dueCard(s, TODAY);
  newCard(s);
  const q = run(s);
  assert.deepEqual([q.overdue, q.fresh.length, q.hold], [0, 1, null]);
});

test('Tự dừng thẻ mới ở 41 thẻ trễ, mở lại ở 40; đặt 0 để tắt; học thêm vẫn lấy được', () => {
  const s = fresh();
  const late = Array.from({ length: 41 }, () => dueCard(s, ago(2)));
  newCard(s);
  const q = run(s);
  assert.deepEqual([q.overdue, q.fresh.length, q.hold, q.totalNew], [41, 0, 'backlog', 1]);
  assert.equal(run(s, { ignoreLimits: true }).fresh.length, 1);
  s.settings.vocabUpgrade.autoPauseNewAt = 0;
  assert.equal(run(s).fresh.length, 1);
  s.settings.vocabUpgrade.autoPauseNewAt = 40;
  late[0].srs.due = TODAY;
  const q40 = run(s);
  assert.deepEqual([q40.overdue, q40.fresh.length, q40.hold], [40, 1, null]);
});

test('Hai giỏ: trễ 7 ngày là mới trễ, 8 ngày là trễ lâu; thứ tự mới trễ → hôm nay → trễ lâu', () => {
  const s = fresh();
  const d8 = dueCard(s, ago(8));
  const d0 = dueCard(s, TODAY);
  const d7 = dueCard(s, ago(7));
  const d1 = dueCard(s, ago(1));
  const q = run(s);
  assert.deepEqual(ids(q.due), [d7.id, d1.id, d0.id, d8.id]);
  assert.deepEqual([q.late7, q.late8, q.overdue], [2, 1, 3]);
});

test('Trễ lâu: tối đa 20 thẻ mỗi ngày, trừ đúng qua nhiều lượt; lọc buổi học không bị giới hạn này', () => {
  const s = fresh();
  for (let i = 0; i < 30; i++) dueCard(s, ago(10));
  const d7 = dueCard(s, ago(2));
  let q = run(s);
  assert.deepEqual([q.late8, q.due.length, q.totalDue], [30, 21, 31]);
  assert.equal(q.due[0].id, d7.id);
  assert.equal(run(s, { ignoreLimits: true }).due.length, 31);
  // Tắt công tắc tự dừng khi trễ thì tắt luôn hạn 20 thẻ trễ lâu (màn Ôn như 2.13.0)
  s.settings.vocabUpgrade.autoPauseNewAt = 0;
  assert.equal(run(s).due.length, 31);
  s.settings.vocabUpgrade.autoPauseNewAt = 40;
  for (const c of q.due.slice(1, 6)) TA.srs.answer(s, c.id, 3, { today: TODAY });
  assert.equal(s.reviewLog.filter((r) => r.late === 1).length, 5);
  q = run(s);
  assert.deepEqual([q.late8, q.due.length], [25, 16]); // 15 trễ lâu + 1 mới trễ
  for (const c of q.due.slice(1)) TA.srs.answer(s, c.id, 3, { today: TODAY });
  q = run(s);
  assert.deepEqual([q.late8, q.due.length], [10, 1]);
  assert.equal(TA.srs.buildQueue(s, { today: U.addDays(TODAY, 1) }).due.length, 11);
});

test('Giới hạn lượt ôn mỗi ngày cắt phần trễ lâu trước', () => {
  const s = fresh();
  s.settings.dailyReviewLimit = 2;
  dueCard(s, ago(30));
  const d3 = dueCard(s, ago(3));
  const d0 = dueCard(s, TODAY);
  assert.deepEqual(ids(run(s).due), [d3.id, d0.id]);
});

test('Ngày nhẹ: 0 thẻ mới, nửa số lượt tính trên cả ngày (không co lại sau mỗi lượt)', () => {
  const s = fresh({ easyDays: [weekday] });
  for (let i = 0; i < 11; i++) dueCard(s);
  newCard(s);
  let q = run(s);
  assert.deepEqual([q.due.length, q.fresh.length, q.hold, q.totalNew], [6, 0, 'easy', 1]);
  for (let done = 1; done <= 6; done++) {
    TA.srs.answer(s, run(s).due[0].id, 3, { today: TODAY });
    assert.equal(run(s).due.length, 6 - done);
  }
  assert.equal(run(s, { ignoreLimits: true }).due.length, 5);
  s.settings.vocabUpgrade.easyDays = [(weekday + 1) % 7];
  q = run(s);
  assert.deepEqual([q.due.length, q.fresh.length, q.hold], [5, 1, null]);
});

test('Ngày nhẹ chia đôi số lượt của một ngày thường (sau hạn mức trễ lâu và giới hạn lượt ôn)', () => {
  const s = fresh({ easyDays: [weekday] });
  for (let i = 0; i < 100; i++) dueCard(s, ago(10));
  assert.equal(run(s).due.length, 10);
  for (let i = 0; i < 4; i++) TA.srs.answer(s, run(s).due[0].id, 3, { today: TODAY });
  assert.equal(run(s).due.length, 6);
  const t = fresh({ easyDays: [weekday] });
  t.settings.dailyReviewLimit = 8;
  for (let i = 0; i < 30; i++) dueCard(t);
  assert.equal(run(t).due.length, 4);
});

test('hold ghi lý do mạnh nhất: nghỉ > tồn đọng > ngày nhẹ', () => {
  const s = fresh({ easyDays: [weekday], autoPauseNewAt: 1 });
  dueCard(s, ago(1));
  dueCard(s, ago(1));
  assert.equal(run(s).hold, 'backlog');
  s.settings.vocabUpgrade.vacationUntil = TODAY;
  assert.equal(run(s).hold, 'vacation');
});

test('Bật Làm quen: thẻ mới đã introDone đứng trước khi cắt hạn mức; tắt thì giữ thứ tự cũ', () => {
  const s = fresh();
  s.settings.dailyNewLimit = 1;
  const a = newCard(s, { date: '2026-01-01' });
  const b = newCard(s, { date: '2026-01-02' });
  b.introDone = true;
  assert.deepEqual(ids(run(s).fresh), [b.id]);
  s.settings.vocabUpgrade.onboarding15s = false;
  assert.deepEqual(ids(run(s).fresh), [a.id]);
});

test('srs.js chạy được khi chưa nạp store, vocab, dict, known', () => {
  const T = loadApp(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/srs.js']);
  const s = { settings: { dailyNewLimit: 5 }, vocab: [{ id: 'a', meaning: 'x', date: '2026-01-01', srs: T.srs.newSrs('2026-01-01') }], reviewLog: [], daily: {} };
  const q = T.srs.buildQueue(s, { today: '2026-01-05' });
  assert.equal(q.fresh.length, 1);
  assert.equal(T.srs.planRun(q, s).length, 1);
  assert.ok(T.srs.answer(s, 'a', 3, { today: '2026-01-05' }));
});

test('Tắt mọi công tắc: danh sách { id, kind } trùng từng vị trí với hàng đợi 2.13.0 (hơn 30 thẻ trễ, đến hạn)', () => {
  const s = fresh({ onboarding15s: false, burySiblings: false, autoPauseNewAt: 0, vacationUntil: '', easyDays: [] });
  s.settings.extraCard = 'rev';
  // Độ trễ xen kẽ cả ba giỏ (hôm nay, 1–7 ngày, trên 7 ngày), thêm thẻ thêm đến hạn và ngày học khác nhau
  const lags = [0, 30, 3, 12, 1, 45, 7, 8, 0, 20, 2, 9];
  for (let i = 0; i < 36; i++) {
    const c = dueCard(s, ago(lags[i % lags.length]), { date: `2026-01-${String(1 + (i % 5)).padStart(2, '0')}` });
    if (i % 3 === 0) c.cards = { rev: { ...c.srs, due: ago(lags[(i + 5) % lags.length]) } };
  }
  for (let i = 0; i < 4; i++) newCard(s);
  // Thứ tự của 2.13.0: khoá ngày đến hạn | ngày học | thẻ chính trước thẻ thêm, hoà thì giữ thứ tự trong sổ (thẻ chính trước)
  const is = (x) => x && x.reps > 0 && x.due <= TODAY;
  const old = [
    ...s.vocab.filter((c) => is(c.srs)).map((c) => ({ id: c.id, kind: 'main', due: c.srs.due, date: c.date })),
    ...s.vocab.filter((c) => is(c.cards && c.cards.rev)).map((c) => ({ id: c.id, kind: 'rev', due: c.cards.rev.due, date: c.date })),
  ];
  const keyOf = (x) => `${x.due}|${x.date}|${x.kind === 'main' ? 0 : 1}`;
  old.sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
  const expected = clone(old.map(({ id, kind }) => ({ id, kind })));
  const list = (q) => clone(q.due.map((c) => ({ id: c.id, kind: TA.srs.kindOf(c) })));
  const env = { localVoice: false };
  assert.ok(expected.length > 30, String(expected.length));
  assert.ok(expected.some((x) => x.kind === 'rev'));
  assert.deepEqual(list(run(s, { env })), expected);
  s.settings.dailyReviewLimit = 33;
  assert.deepEqual(list(run(s, { env })), expected.slice(0, 33), 'giới hạn lượt ôn cắt từ cuối như 2.13.0');
});
