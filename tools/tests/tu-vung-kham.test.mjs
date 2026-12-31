// Phòng khám từ hay quên, ôn lọc tạm, hoàn tác và trường nhật ký mới (đặc tả mục 3.5, 4.1.5, 4.1.6).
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
const window = { addEventListener() {} };
const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, localStorage: { getItem: () => null, setItem() {} } });
for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
const TA = window.TA;
const clone = (o) => JSON.parse(JSON.stringify(o));
const TODAY = TA.util.todayISO();
const ago = (n) => TA.util.addDays(TODAY, -n);

let seq = 0;
function card(s, srs = {}, extra = {}) {
  const c = TA.vocab.add(s, { word: `tu${++seq}`, meaning: 'nghĩa', date: '2026-01-01', ...extra });
  c.srs = { ...c.srs, reps: 3, interval: 10, last: ago(10), due: TODAY, stability: 10, difficulty: 5, introduced: '2026-01-01', ...srs };
  return c;
}
/** Đưa thẻ về "đã ôn 10 ngày trước, đã quên n lần" rồi chấm Quên. */
function forget(s, c, lapses, opts = {}) {
  Object.assign(c.srs, { last: ago(10), due: TODAY, lapses });
  TA.srs.answer(s, c.id, 1, { today: TODAY, ...opts });
}
const last = (s) => s.reviewLog[s.reviewLog.length - 1];
const plan = (s) => ({ due: s.due, interval: s.interval, stability: s.stability });

test('Ngưỡng hay quên mặc định 8, sau mỗi lần khám thì 12 rồi 16', () => {
  const s = TA.store.defaults();
  const c = card(s);
  forget(s, c, 6);
  assert.equal(c.leech, undefined);
  forget(s, c, 7);
  assert.deepEqual(clone(c.leech), { flaggedAt: TODAY, note: '', clinicCount: 0, paused: true });

  c.leech.note = 'mẹo nhớ';
  TA.srs.endClinic(s, c.id);
  forget(s, c, 10);
  assert.equal(c.leech.paused, false);
  forget(s, c, 11);
  assert.deepEqual(clone(c.leech), { flaggedAt: TODAY, note: 'mẹo nhớ', clinicCount: 1, paused: true });

  TA.srs.endClinic(s, c.id);
  forget(s, c, 14);
  assert.equal(c.leech.paused, false);
  forget(s, c, 15);
  assert.equal(c.leech.paused, true);
});

test('Ngưỡng theo leechLapses và lấy lapses lớn nhất trong mọi lịch của từ', () => {
  const s = TA.store.defaults();
  s.settings.vocabUpgrade = { ...TA.srs.up(s), leechLapses: 3 };
  const a = card(s);
  forget(s, a, 2);
  assert.equal(a.leech.paused, true);
  TA.srs.endClinic(s, a.id);
  forget(s, a, 3);
  assert.equal(a.leech.paused, false); // ngưỡng mới 3 + 2 = 5
  forget(s, a, 4);
  assert.equal(a.leech.paused, true);

  const t = TA.store.defaults();
  const b = card(t);
  b.cards = { listen: { ...b.srs, lapses: 8 } };
  forget(t, b, 0);
  assert.equal(b.leech.paused, true);
});

test('Lượt học lại và luyện thêm không gắn nhãn, không đổi lịch, luyện thêm ghi x', () => {
  const s = TA.store.defaults();
  const c = card(s, { lapses: 20 });
  const before = plan(c.srs);
  TA.srs.answer(s, c.id, 1, { today: TODAY, relearn: true });
  TA.srs.answer(s, c.id, 1, { today: TODAY, relearn: true, practice: true });
  TA.srs.answer(s, c.id, 1, { today: TODAY, practice: true });
  assert.equal(c.leech, undefined);
  assert.equal(c.srs.due, before.due);
  assert.equal(c.srs.interval, before.interval);
  assert.equal(c.srs.lapses, 20);
  assert.equal(last(s).x, 1);
  assert.equal(last(s).late, undefined);
  assert.equal(s.daily[TODAY].nw, 0);
});

test('Hoàn tác lượt Quên thứ 8 gỡ nhãn; introDone, wrongChoices, tier trở về như cũ', () => {
  const s = TA.store.defaults();
  const c = card(s, { lapses: 7 });
  const before = clone(c);
  const m = TA.srs.mark(s, c.id, { today: TODAY });
  TA.srs.answer(s, c.id, 1, { today: TODAY });
  assert.equal(c.leech.paused, true);
  c.introDone = true;
  c.tier = 2;
  c.wrongChoices = [{ word: 'x' }];
  assert.equal(TA.srs.undo(s, m), true);
  assert.deepEqual(clone(c), before);

  Object.assign(c, { introDone: true, tier: 1, wrongChoices: [{ word: 'a' }], leech: { flaggedAt: ago(5), note: 'n', clinicCount: 1, paused: false } });
  const kept = clone(c);
  const m2 = TA.srs.mark(s, c.id, { today: TODAY });
  TA.srs.answer(s, c.id, 1, { today: TODAY });
  c.wrongChoices[0].word = 'b';
  c.wrongChoices.push({ word: 'c' });
  c.leech.note = 'đổi';
  delete c.introDone;
  c.tier = 3;
  assert.equal(TA.srs.undo(s, m2), true);
  assert.deepEqual(clone(c), kept);
});

test('Khám xong: clinicCount tăng, paused tắt, lịch FSRS giữ nguyên, thẻ quay lại hàng đợi', () => {
  const s = TA.store.defaults();
  const c = card(s, { lapses: 7 });
  TA.srs.answer(s, c.id, 1, { today: TODAY });
  const srs = clone(c.srs);
  assert.equal(TA.srs.buildQueue(s, { today: TA.util.addDays(TODAY, 30) }).due.length, 0);
  assert.ok(TA.srs.endClinic(s, c.id));
  assert.deepEqual([c.leech.clinicCount, c.leech.paused], [1, false]);
  assert.deepEqual(clone(c.srs), srs);
  assert.equal(TA.srs.buildQueue(s, { today: TA.util.addDays(TODAY, 30) }).due.length, 1);
  assert.equal(TA.srs.endClinic(s, card(s).id), null);
});

test('buildFilteredQueue: lọc đúng, bỏ thẻ mới và thẻ cho nghỉ, giới hạn 20 thẻ gần nhất', () => {
  const s = TA.store.defaults();
  const hard = card(s, {}, { pos: 'n' });
  hard.hardFlag = true;
  const leech = card(s, {}, { pos: 'v', tags: ['office'] });
  leech.leech = { flaggedAt: TODAY, note: '', clinicCount: 0, paused: true };
  const wrong = card(s, {}, { sessionId: 'b1' });
  wrong.wrongChoices = [{ word: 'x' }];
  const late = card(s, { due: ago(3) });
  card(s).suspended = true;
  const unseen = TA.vocab.add(s, { word: 'chuahoc', meaning: 'x', date: '2026-01-01' });
  unseen.hardFlag = true;
  const get = (f) => clone(TA.srs.buildFilteredQueue(s, f).map((it) => it.id));

  assert.deepEqual(clone(TA.srs.buildFilteredQueue(s, { hard: true })), [{ id: hard.id, kind: 'main', relearn: true, practice: true }]);
  assert.deepEqual(get({ leech: true }), [leech.id]);
  assert.deepEqual(get({ wrong: true }), [wrong.id]);
  assert.deepEqual(get({ sessionId: 'b1' }), [wrong.id]);
  assert.deepEqual(get({ pos: 'v' }), [leech.id]);
  assert.deepEqual(get({ tag: 'office' }), [leech.id]);
  assert.deepEqual(get({ overdue: true }), [late.id]);
  assert.deepEqual(get({ hard: true, pos: 'v' }), []);
  assert.equal(get().length, 4);

  for (let i = 0; i < 30; i++) card(s, { last: ago(40 + i) });
  assert.equal(get().length, 20);
  assert.equal(get({ limit: 5 }).length, 5);
});

test('Sổ buổi học: thẻ không ghi sessionId nhưng cùng ngày buổi vẫn được lọc', () => {
  const s = TA.store.defaults();
  s.sessions.push({ id: 'b9', date: '2026-02-02' });
  const c = card(s, {}, { date: '2026-02-02' });
  c.sessionId = null;
  assert.deepEqual(clone(TA.srs.buildFilteredQueue(s, { sessionId: 'b9' }).map((it) => it.id)), [c.id]);
});

test('Ôn lọc không đổi due, interval, stability', () => {
  const s = TA.store.defaults();
  const c = card(s, { last: ago(10), due: ago(2) });
  const before = plan(c.srs);
  for (const g of [1, 3]) {
    const [it] = TA.srs.buildFilteredQueue(s, {});
    TA.srs.answer(s, it.id, g, { today: TODAY, relearn: it.relearn, practice: it.practice, kind: it.kind });
    assert.deepEqual(plan(c.srs), before);
    assert.deepEqual([last(s).r, last(s).x], [1, 1]);
  }
});

test('ms kẹp 0..60000 thành số nguyên; m chỉ nhận giá trị đã định; bỏ qua giá trị hỏng', () => {
  const s = TA.store.defaults();
  const c = card(s);
  const write = (opts) => { TA.srs.answer(s, c.id, 3, { today: TODAY, relearn: true, ...opts }); return last(s); };
  assert.equal(write({ ms: 1234.6, m: 'flip' }).ms, 1235);
  assert.equal(last(s).m, 'flip');
  assert.equal(write({ ms: 999999 }).ms, 60000);
  assert.equal(write({ ms: -5 }).ms, 0);
  for (const ms of [undefined, null, NaN, 'abc']) assert.equal('ms' in write({ ms }), false, String(ms));
  for (const m of ['mc', 'type', 'listen', 'teach']) assert.equal(write({ m }).m, m);
  assert.equal('m' in write({ m: 'khac' }), false);
});

test('late: 1 chỉ cho lượt ôn thật của thẻ trễ trên 7 ngày, tính trước khi chấm', () => {
  const s = TA.store.defaults();
  const at = (days, opts = {}) => {
    const c = card(s, { last: ago(days + 10), due: ago(days) });
    TA.srs.answer(s, c.id, 3, { today: TODAY, ...opts });
    return last(s).late;
  };
  assert.equal(at(8), 1);
  assert.equal(at(7), undefined);
  assert.equal(at(8, { relearn: true }), undefined);
  assert.equal(at(8, { practice: true }), undefined);
  const unseen = TA.vocab.add(s, { word: 'moitinh', meaning: 'x', date: '2026-01-01' });
  unseen.srs.due = ago(30);
  TA.srs.answer(s, unseen.id, 3, { today: TODAY });
  assert.equal(last(s).late, undefined);
});
