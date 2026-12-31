// Bước Làm quen 15 giây (đặc tả mục 4.1.3): planRun chèn mục intro, giữ 3 mục xen giữa, không ghi lịch.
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

function fresh(up = {}) {
  const s = TA.store.defaults();
  s.settings.vocabUpgrade = { ...TA.srs.up(s), ...up };
  s.settings.dailyNewLimit = 100;
  return s;
}
let seq = 0;
const newCard = (s, extra = {}) => TA.vocab.add(s, { word: `moi${++seq}`, meaning: 'nghĩa', date: '2026-01-01', ...extra });
function dueCard(s) {
  const c = newCard(s);
  c.srs = { ...c.srs, reps: 2, interval: 5, last: TA.util.addDays(TODAY, -5), due: TODAY, introduced: '2026-01-01' };
  return c;
}
const plan = (s) => TA.srs.planRun(TA.srs.buildQueue(s, { today: TODAY }), s);
const shape = (items) => clone(items.map((it) => `${it.intro ? 'intro:' : ''}${it.id}`));

/** Số mục nằm giữa màn làm quen và lần hỏi đầu của từ; null khi chưa hỏi trong lượt. */
function gapOf(items, id) {
  const i = items.findIndex((it) => it.id === id && it.intro);
  const j = items.findIndex((it) => it.id === id && !it.intro);
  return j < 0 ? null : j - i - 1;
}

test('4 thẻ mới: làm quen rồi hỏi, mỗi từ cách ít nhất 3 mục', () => {
  const s = fresh();
  const cards = [newCard(s), newCard(s), newCard(s), newCard(s)];
  const items = plan(s);
  assert.equal(items.length, 8);
  for (const c of cards) assert.ok(gapOf(items, c.id) >= 3, `gap ${gapOf(items, c.id)}`);
  assert.deepEqual(clone(items[0]), { id: cards[0].id, kind: 'main', intro: true });
  assert.deepEqual(clone(items[4]), { id: cards[0].id, kind: 'main', relearn: false });
  assert.deepEqual(clone(items.deferredIntro), []);
});

test('Lượt ngắn 3 thẻ mới: chỉ làm quen, hoãn hỏi cả 3', () => {
  const s = fresh();
  const cards = [newCard(s), newCard(s), newCard(s)];
  const items = plan(s);
  assert.deepEqual(shape(items), cards.map((c) => `intro:${c.id}`));
  assert.deepEqual(clone(items.deferredIntro), cards.map((c) => c.id));
});

test('1 thẻ mới, 5 thẻ đến hạn: thẻ đến hạn được xen vào giữa', () => {
  const s = fresh();
  const due = Array.from({ length: 5 }, () => dueCard(s));
  const c = newCard(s);
  const items = plan(s);
  assert.equal(gapOf(items, c.id), 3);
  assert.deepEqual(shape(items), [due[0].id, due[1].id, `intro:${c.id}`, due[2].id, due[3].id, due[4].id, c.id]);
});

test('Mọi cỡ lượt: đủ 3 mục xen giữa hoặc hoãn; thẻ khác xuất hiện đúng một lần', () => {
  for (let k = 0; k <= 6; k++) {
    for (let m = 0; m <= 6; m++) {
      const s = fresh();
      const due = Array.from({ length: m }, () => dueCard(s));
      const news = Array.from({ length: k }, () => newCard(s));
      const items = plan(s);
      const label = `k=${k} m=${m}`;
      for (const c of due) assert.equal(items.filter((it) => it.id === c.id).length, 1, label);
      for (const c of news) {
        assert.equal(items.filter((it) => it.id === c.id && it.intro).length, 1, label);
        const gap = gapOf(items, c.id);
        if (gap == null) assert.ok(k - 1 + m < 3 && items.deferredIntro.includes(c.id), label);
        else assert.ok(gap >= 3, `${label} gap=${gap}`);
      }
    }
  }
});

test('Thẻ đã introDone được hỏi thẳng, xếp trước thẻ chưa làm quen', () => {
  const s = fresh();
  const a = newCard(s);
  const b = newCard(s);
  b.introDone = true;
  const items = plan(s);
  assert.deepEqual(shape(items), [b.id, `intro:${a.id}`]);
  assert.deepEqual(clone(items.deferredIntro), [a.id]);
  assert.deepEqual(clone(items[0]), { id: b.id, kind: 'main', relearn: false });
});

test('Đủ thẻ đến hạn để xen giữa thì thẻ introDone vẫn đứng trước màn làm quen', () => {
  const s = fresh();
  Array.from({ length: 4 }, () => dueCard(s));
  const a = newCard(s);
  const b = newCard(s);
  b.introDone = true;
  const items = plan(s);
  const at = (id, intro = false) => items.findIndex((it) => it.id === id && !!it.intro === intro);
  assert.ok(at(b.id) < at(a.id, true));
  assert.ok(gapOf(items, a.id) >= 3);
});

test('Thẻ tạo từ lỗi sai và thẻ thêm mới không qua Làm quen', () => {
  const s = fresh();
  s.settings.extraCard = 'rev';
  const mistake = newCard(s, { tags: ['lỗi sai'] });
  const extra = newCard(s);
  extra.srs = { ...extra.srs, reps: 2, interval: 5, last: TA.util.addDays(TODAY, -3), due: TA.util.addDays(TODAY, 2), introduced: '2026-01-01' };
  const items = plan(s);
  assert.deepEqual(clone(items.map((it) => [it.id, it.kind, !!it.intro])), [[mistake.id, 'main', false], [extra.id, 'rev', false]]);
});

test('Làm quen không ghi srs, reviewLog, daily và không tính vào hạn mức thẻ mới', () => {
  const s = fresh();
  Array.from({ length: 4 }, () => newCard(s));
  const before = JSON.stringify(s);
  const items = plan(s);
  assert.equal(JSON.stringify(s), before);
  s.vocab[0].introDone = true;
  assert.equal(TA.srs.introducedToday(s, TODAY), 0);
  assert.ok(items.some((it) => it.intro));
});

test('Tắt onboarding15s: nối đúng kiểu cũ (đến hạn trước, mới sau, không intro)', () => {
  const s = fresh({ onboarding15s: false });
  const d = dueCard(s);
  const a = newCard(s);
  const items = plan(s);
  assert.deepEqual(clone(items), [{ id: d.id, kind: 'main', relearn: false }, { id: a.id, kind: 'main', relearn: false }]);
  assert.deepEqual(clone(items.deferredIntro), []);
});

test('Nhánh "Học thêm thẻ mới": thẻ chưa làm quen không bị hỏi thẳng', () => {
  const s = fresh();
  s.settings.dailyNewLimit = 0;
  Array.from({ length: 7 }, () => newCard(s));
  const q = TA.srs.buildQueue(s, { today: TODAY, ignoreLimits: true });
  const items = TA.srs.planRun({ due: [], fresh: q.fresh.slice(0, 5) }, s);
  assert.equal(items[0].intro, true);
  assert.equal(items.length, 10);
});
