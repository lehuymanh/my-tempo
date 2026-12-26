/**
 * Thư viện đề và danh sách nối tiếp, đợt 3 (nhãn thu-vien-trang), phần chạy được không cần trình duyệt:
 *   - thu-vien-14: đề đã bấm "Bỏ qua đề này" không tự quay lại khi đối chiếu thư viện.
 *   - thu-vien-6: đề đang xếp hàng chờ tách thì chưa chọn nối tiếp được, thẻ ghi "Đang chờ tách đề".
 *   - thu-vien-5: tách đề tự động hỏng thì thẻ nói rõ và chỉ cách làm lại; xong mà thiếu chữ cũng nói.
 *   - thu-vien-17: dòng lỗi của đề Writing đọc được, tối đa 3 dòng rồi nói còn nữa.
 *   - thu-vien-19: tìm đề bỏ qua dấu câu.
 *   - thu-vien-7, 16: lời báo xuất gói đề; đoán đúng mã gói để hỏi trước khi thay.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './../lib/content.mjs';

function load() {
  const store = new Map();
  const sessionStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  const window = {
    addEventListener() {}, removeEventListener() {}, sessionStorage,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { querySelector: () => null, createElement: () => ({}) },
  };
  window.window = window;
  const ctx = vm.createContext({ window, document: window.document, console, JSON, Math, Date, Array, Object, Map, Set, Promise, RegExp, Number, String, encodeURIComponent, URL, URLSearchParams, Intl });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/domain/sw-queue.js', 'js/features/sw-library.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return { TA: window.TA, Q: window.TA.swQueue, L: window.TA.swLibrary };
}
const pack = (id, extra = {}) => ({ id, kind: 'pack', title: `Đề ${id}`, ready: true, ...extra });

test('thu-vien-14: đề đã bỏ qua bằng tay không quay lại hàng chờ ở lần đối chiếu sau', () => {
  const { Q } = load();
  let q = Q.create([pack('a'), pack('b'), pack('c'), pack('d')]);
  q = Q.markSkipped(q, 'a', 'Không tải được đề', true);
  q = Q.markDone(q, 'b', 's1');
  const r = Q.reconcile(q, [pack('a'), pack('b'), pack('c'), pack('d')]);
  assert.equal(Q.statusOf(r.queue, 'a'), 'skipped', 'đề lỗi đã bỏ qua giữ nhãn Bỏ qua');
  assert.equal(Q.nextPending(r.queue).id, 'c', 'Sang đề tiếp theo là đề 3');
  // Lưu rồi nạp lại (sessionStorage) vẫn nhớ là bỏ qua bằng tay
  Q.save(r.queue);
  assert.equal(Q.statusOf(Q.load(), 'a'), 'skipped');
  assert.equal(Q.reconcile(Q.load(), [pack('a'), pack('c'), pack('d')]).queue.results.a.status, 'skipped');
});

test('thu-vien-14: đề bị bỏ qua vì thư viện (xoá, chưa sẵn sàng) vẫn quay lại khi sẵn sàng như trước', () => {
  const { Q } = load();
  const q = Q.create([pack('a'), pack('b')]);
  const gone = Q.reconcile(q, [pack('a')]);
  assert.equal(Q.statusOf(gone.queue, 'b'), 'skipped');
  assert.equal(Q.statusOf(Q.reconcile(gone.queue, [pack('a'), pack('b')]).queue, 'b'), 'wait');
});

test('thu-vien-14: nút Bỏ qua đề này của danh sách ghi dấu bỏ qua bằng tay', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/features/sw-practice-queue.js'), 'utf8');
  assert.match(src, /markSkipped\(q, examId, why \|\| 'Không tải được đề', true\)/);
});

test('thu-vien-6: đề đang chờ tách chưa chọn nối tiếp được; thẻ ghi Đang chờ tách đề', () => {
  const { Q, L } = load();
  const queued = { id: 'v', kind: 'video', title: 'V', ready: true, split: { state: 'queued' } };
  const e = Q.eligibility(queued);
  assert.equal(e.ok, false);
  assert.match(e.reason, /tách đề/);
  const m = L.examMeta(queued);
  assert.match(m.statusLabel, /Đang chờ tách đề/);
  assert.equal(m.isSplitting, true);
  assert.equal(Q.eligibility({ ...queued, split: { state: 'done' } }).ok, true);
});

test('thu-vien-5: tách đề tự động hỏng hoặc thiếu chữ thì thẻ nói rõ và chỉ cách làm lại', () => {
  const { L } = load();
  const failed = L.autoSplitNote({ kind: 'video', ready: true, split: { state: 'failed', error: 'Chưa có mô hình nghe' } });
  assert.equal(failed.tone, 'error');
  assert.match(failed.text, /Chưa có mô hình nghe/);
  assert.match(failed.text, /Khác/);
  assert.match(failed.text, /Tách đề/);
  const noMsg = L.autoSplitNote({ kind: 'video', ready: true, split: { state: 'failed' } });
  assert.match(noMsg.text, /chưa tách được/i);
  const partial = L.autoSplitNote({ kind: 'video', ready: true, split: { state: 'done', problems: ['Chưa chép được chữ vì thiếu mô hình nghe.'] } });
  assert.equal(partial.tone, 'warn');
  assert.match(partial.text, /thiếu mô hình nghe/);
  assert.equal(L.autoSplitNote({ kind: 'video', ready: true, split: { state: 'done', problems: [] } }), null);
  assert.equal(L.autoSplitNote({ kind: 'video', ready: true, split: { state: 'running' } }), null);
  assert.equal(L.autoSplitNote({ kind: 'video', ready: true }), null);
});

test('thu-vien-17: dòng lỗi đề Writing bỏ chữ kỹ thuật, tối đa 3 dòng rồi nói còn nữa', () => {
  const { L } = load();
  const out = L.problemLines(['items/3 (câu 4): chưa có tranh, cần đúng hai từ cho sẵn']);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), ['Câu 4: chưa có tranh, cần đúng hai từ cho sẵn']);
  const many = L.problemLines(['items/0 (câu 1): a', 'items/1 (câu 2): b', 'items/2 (câu 3): c', 'items/3 (câu 4): d', 'items/4 (câu 5): e']);
  assert.equal(many.length, 4);
  assert.match(many[3], /còn 2 chỗ nữa/i);
  assert.doesNotMatch(many.join(' '), /items\//);
  assert.deepEqual(JSON.parse(JSON.stringify(L.problemLines(['Đề mới có 5 trên 8 câu']))), ['Đề mới có 5 trên 8 câu']);
});

test('thu-vien-19: tìm đề bỏ qua dấu câu và khoảng trắng thừa', () => {
  const { L } = load();
  const exams = [{ id: 'pack:toeic-speaking-mock-test-1-pack', kind: 'pack', title: 'TOEIC SPEAKING MOCK TEST #1' }, { id: 'w', kind: 'writing', title: 'Viết (bài 2)' }];
  assert.equal(L.filterExams(exams, { query: 'mock test 1' }).length, 1);
  assert.equal(L.filterExams(exams, { query: 'MOCK  TEST #1' }).length, 1);
  assert.equal(L.filterExams(exams, { query: 'viet bai 2' }).length, 1);
  assert.equal(L.filterExams(exams, { query: 'mock test 2' }).length, 0);
  assert.equal(L.filterExams(exams, { query: '###' }).length, 2, 'chỉ toàn dấu câu thì coi như chưa gõ gì');
});

test('thu-vien-7: lời báo thiếu nội dung khi xuất gói nói từng câu thiếu gì', () => {
  const { L } = load();
  const err = { userMessage: 'Chưa đủ nội dung để xuất gói đề', errors: ['xuất gói đề: câu 3: chưa chụp ảnh tranh', 'xuất gói đề: câu 8: chưa chụp ảnh tài liệu'] };
  const t = L.exportErrorText(err);
  assert.match(t, /Câu 3: chưa chụp ảnh tranh/);
  assert.match(t, /Câu 8: chưa chụp ảnh tài liệu/);
  assert.equal(t.split('xuất gói đề').length - 1, 1, 'bỏ phần đầu kỹ thuật lặp lại ở từng dòng');
  const long = L.exportErrorText({ userMessage: 'Thiếu', errors: Array.from({ length: 9 }, (_, i) => `xuất gói đề: câu ${i + 1}: chưa có câu hỏi`) });
  assert.match(long, /còn 5 chỗ nữa/i);
  assert.equal(L.exportErrorText({ userMessage: 'Không xuất được' }), 'Không xuất được');
});

test('thu-vien-16: đoán đúng mã gói đề của video để hỏi trước khi thay', () => {
  const { L } = load();
  assert.equal(L.packIdFor({ kind: 'video', video: 'TOEIC Speaking Mock Test #1.mp4' }), 'pack:TOEIC-Speaking-Mock-Test-1-pack');
  assert.equal(L.packIdFor({ kind: 'video', video: 'ab.mp4' }), 'pack:ab-pack');
  assert.equal(L.packIdFor({ kind: 'video', video: '...mp4' }), 'pack:video-pack');
  assert.equal(L.packIdFor({ kind: 'video', video: `${'x'.repeat(80)}.mp4` }), `pack:${'x'.repeat(50)}-pack`);
  assert.equal(L.packIdFor({ kind: 'pack' }), '');
});
