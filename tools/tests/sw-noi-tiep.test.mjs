/**
 * Luyện nối tiếp nhiều đề ở Nói & Viết (C4-17): hàm thuần js/domain/sw-queue.js, trang #/sw/practice,
 * nút chọn ở thư viện và phòng luyện "Đề 2 trên 5".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './../lib/content.mjs';

function loadQueue(extra = {}) {
  const store = new Map();
  const sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const window = { addEventListener() {}, sessionStorage, ...extra };
  const ctx = vm.createContext({ window, console, JSON, Math, Date, Array, Object, encodeURIComponent });
  for (const f of ['js/core/namespace.js', 'js/domain/sw-queue.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return { Q: window.TA.swQueue, store, window };
}

const plain = (o) => JSON.parse(JSON.stringify(o));
const pack = (id, extra = {}) => ({ id, kind: 'pack', title: `Đề ${id}`, ready: true, ...extra });
const writing = (id, extra = {}) => ({ id, kind: 'writing', title: `Viết ${id}`, ready: true, ...extra });

test('sw-queue: đề nào chọn được, đề nào không và lý do bằng lời thường', () => {
  const { Q } = loadQueue();
  assert.equal(Q.eligibility(pack('a')).ok, true);
  assert.equal(Q.eligibility(writing('w')).ok, true);
  const video = Q.eligibility({ id: 'v', kind: 'video', ready: false });
  assert.equal(video.ok, false);
  assert.match(video.reason, /chỗ bắt đầu câu/);
  assert.match(Q.eligibility({ id: 'w', kind: 'writing', ready: false }).reason, /8 câu/);
  assert.match(Q.eligibility({ id: 'p', kind: 'pack', ready: false }).reason, /lỗi/);
  const split = Q.eligibility({ id: 'v', kind: 'video', ready: true, split: { state: 'running' } });
  assert.equal(split.ok, false);
  assert.match(split.reason, /tách/);
  assert.equal(Q.eligibility(null).ok, false);
  assert.match(Q.eligibility(null).reason, /không còn/);
});

test('sw-queue: đường vào phòng luyện đúng loại đề và có cờ nối tiếp', () => {
  const { Q } = loadQueue();
  assert.equal(Q.practicePath({ id: 'pack:mock-001', kind: 'pack' }), '/sw/speaking/pack%3Amock-001?queue=1');
  assert.equal(Q.practicePath({ id: 'video:x y', kind: 'video' }), '/sw/speaking/video%3Ax%20y?queue=1');
  assert.equal(Q.practicePath({ id: 'writing:w1', kind: 'writing' }), '/sw/writing/writing%3Aw1/practice?queue=1');
});

test('sw-queue: đường xem lại bài đã nộp theo loại đề', () => {
  const { Q } = loadQueue();
  assert.equal(Q.reviewPath({ kind: 'pack' }, 's 1'), '/sw/review/s%201');
  assert.equal(Q.reviewPath({ kind: 'writing' }, 'w1'), '/sw/writing-review/w1');
});

test('sw-queue: tạo danh sách 2–10 đề, bỏ đề trùng, không nhận quá 10', () => {
  const { Q } = loadQueue();
  assert.equal(Q.create([pack('a')]), null, 'một đề chưa đủ');
  assert.equal(Q.create([]), null);
  const q = Q.create([pack('a'), writing('b'), pack('a'), { id: 'c', kind: 'video', ready: false }]);
  assert.deepEqual(plain(q.items.map((i) => i.id)), ['a', 'b'], 'bỏ trùng và đề chưa sẵn sàng');
  assert.equal(q.items[1].kind, 'writing');
  assert.equal(q.items[0].title, 'Đề a');
  const many = Array.from({ length: 14 }, (_, i) => pack(`p${i}`));
  assert.equal(Q.create(many).items.length, 10);
  assert.equal(Q.MIN, 2);
  assert.equal(Q.MAX, 10);
});

test('sw-queue: trạng thái từng đề — chờ, đang làm, đã nộp, bỏ qua; đề kế tiếp', () => {
  const { Q } = loadQueue();
  let q = Q.create([pack('a'), pack('b'), writing('c')]);
  assert.equal(Q.nextPending(q).id, 'a');
  assert.equal(Q.positionOf(q, 'b'), 2);
  assert.equal(Q.positionOf(q, 'zzz'), 0);
  q = Q.setActive(q, 'a');
  assert.equal(Q.statusOf(q, 'a'), 'doing');
  assert.equal(Q.statusOf(q, 'b'), 'wait');
  q = Q.markDone(q, 'a', 'sess-1');
  assert.equal(Q.statusOf(q, 'a'), 'done');
  assert.equal(q.results.a.sessionId, 'sess-1');
  assert.equal(Q.nextPending(q).id, 'b');
  assert.equal(Q.nextAfter(q, 'a').id, 'b');
  q = Q.markSkipped(q, 'b', 'Đề đã bị xoá');
  assert.equal(Q.statusOf(q, 'b'), 'skipped');
  assert.equal(Q.nextPending(q).id, 'c');
  q = Q.markDone(q, 'c', 'sess-3');
  assert.equal(Q.nextPending(q), null);
  assert.deepEqual(plain(Q.summary(q)), { total: 3, done: 2, skipped: 1, left: 0 });
});

test('sw-queue: đổi thứ tự và bỏ đề chỉ với đề chưa nộp; không đổi chỗ đề đã nộp', () => {
  const { Q } = loadQueue();
  let q = Q.create([pack('a'), pack('b'), pack('c'), pack('d')]);
  q = Q.move(q, 'c', -1);
  assert.deepEqual(plain(q.items.map((i) => i.id)), ['a', 'c', 'b', 'd']);
  q = Q.move(q, 'a', -1);
  assert.deepEqual(plain(q.items.map((i) => i.id)), ['a', 'c', 'b', 'd'], 'đầu danh sách không lên được nữa');
  q = Q.move(q, 'd', 1);
  assert.deepEqual(plain(q.items.map((i) => i.id)), ['a', 'c', 'b', 'd']);
  q = Q.markDone(q, 'a', 's');
  q = Q.move(q, 'c', -1);
  assert.deepEqual(plain(q.items.map((i) => i.id)), ['a', 'c', 'b', 'd'], 'không chen lên trên đề đã nộp');
  q = Q.move(q, 'a', 1);
  assert.deepEqual(plain(q.items.map((i) => i.id)), ['a', 'c', 'b', 'd'], 'đề đã nộp đứng yên');
  assert.equal(Q.canMove(q, 'c', -1), false);
  assert.equal(Q.canMove(q, 'c', 1), true);
  q = Q.remove(q, 'a');
  assert.equal(q.items.length, 4, 'không bỏ đề đã nộp');
  q = Q.remove(q, 'b');
  assert.deepEqual(plain(q.items.map((i) => i.id)), ['a', 'c', 'd']);
});

test('sw-queue: lưu ở sessionStorage, đọc lại, hỏng thì coi như chưa có', () => {
  const { Q, store } = loadQueue();
  assert.equal(Q.load(), null);
  const q = Q.create([pack('a'), pack('b')]);
  Q.save(q);
  assert.ok(store.has(Q.KEY));
  assert.deepEqual(plain(Q.load().items.map((i) => i.id)), ['a', 'b']);
  store.set(Q.KEY, '{hỏng');
  assert.equal(Q.load(), null);
  store.set(Q.KEY, JSON.stringify({ v: 1, items: [{ id: 5 }, null, { id: 'x', kind: 'pack', title: 'X' }], results: 7 }));
  const odd = Q.load();
  assert.deepEqual(plain(odd.items.map((i) => i.id)), ['x'], 'bỏ phần tử sai dạng');
  Q.clear();
  assert.equal(Q.load(), null);
  assert.equal(store.has(Q.KEY), false);
});

test('sw-queue: không có sessionStorage thì vẫn chạy trong bộ nhớ, không báo lỗi', () => {
  const { Q, window } = loadQueue();
  window.sessionStorage = undefined;
  const q = Q.create([pack('a'), pack('b')]);
  assert.doesNotThrow(() => Q.save(q));
  assert.doesNotThrow(() => Q.clear());
});

test('sw-queue: đối chiếu với thư viện hiện tại — đề xoá hoặc chưa sẵn sàng được bỏ qua kèm lời báo', () => {
  const { Q } = loadQueue();
  let q = Q.create([pack('a'), pack('b'), writing('c')]);
  q = Q.markDone(q, 'a', 's');
  const exams = [pack('a'), writing('c', { ready: false })];
  const r = Q.reconcile(q, exams);
  assert.equal(Q.statusOf(r.queue, 'a'), 'done', 'đề đã nộp giữ nguyên dù thư viện đổi');
  assert.equal(Q.statusOf(r.queue, 'b'), 'skipped');
  assert.equal(Q.statusOf(r.queue, 'c'), 'skipped');
  assert.equal(r.notes.length, 2);
  assert.match(r.notes[0], /Đề b/);
  assert.match(r.notes[0], /không còn/);
  assert.match(r.notes[1], /8 câu/);
  const again = Q.reconcile(r.queue, exams);
  assert.equal(again.notes.length, 0, 'đã bỏ qua rồi thì không báo lại');
  // Đề từng bỏ qua nhưng nay sẵn sàng thì quay lại hàng chờ
  const back = Q.reconcile(r.queue, [pack('a'), pack('b'), writing('c')]);
  assert.equal(Q.statusOf(back.queue, 'b'), 'wait');
  assert.equal(Q.statusOf(back.queue, 'c'), 'wait');
});

test('sw-queue: nhãn "Đề 2 trên 5" cho phòng luyện', () => {
  const { Q } = loadQueue();
  const q = Q.create([pack('a'), pack('b'), pack('c')]);
  assert.equal(Q.label(q, 'b'), 'Đề 2 trên 3');
  assert.equal(Q.label(q, 'zzz'), '');
  assert.equal(Q.label(null, 'a'), '');
});

test('sw-queue: index.html và tools/test.mjs nạp sw-queue.js trước các tệp features', () => {
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const a = idx.indexOf('js/domain/sw-queue.js');
  assert.ok(a > 0, 'index.html thiếu js/domain/sw-queue.js');
  assert.ok(a < idx.indexOf('js/features/sw.js'), 'domain phải đứng trước features');
  assert.ok(idx.indexOf('js/features/sw-practice-queue.js') > idx.indexOf('js/features/sw-library.js'));
  const t = fs.readFileSync(path.join(ROOT, 'tools/test.mjs'), 'utf8');
  assert.ok(t.includes("'js/domain/sw-queue.js'"), 'tools/test.mjs FILES thiếu sw-queue.js');
});
