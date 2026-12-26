/**
 * noi-trang: thư viện đề theo hợp đồng mới của bộ máy (phần chạy không cần trình duyệt):
 *   - thu-vien-5: tách xong mà thiếu mô hình nghe thì thẻ nói đúng một lần (không lặp lời dặn) và không gọi là lỗi;
 *   - thu-vien-16: xuất lại gói đề từ cùng video giữ tên người học đã đặt, nên câu hỏi trước khi thay không nói "tên trở về";
 *     lời báo sau khi xuất lấy tên do bộ máy trả (title).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from './../lib/content.mjs';

function load() {
  const store = new Map();
  const window = {
    addEventListener() {}, removeEventListener() {},
    sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: { querySelector: () => null, createElement: () => ({}) },
  };
  window.window = window;
  const ctx = vm.createContext({ window, document: window.document, console, JSON, Math, Date, Array, Object, Map, Set, Promise, RegExp, Number, String, encodeURIComponent, URL, URLSearchParams, Intl });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/domain/sw-queue.js', 'js/features/sw-library.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return { L: window.TA.swLibrary };
}

const MODEL_MSG = 'Ảnh đã chụp xong, nhưng chưa chép được chữ vì máy chưa có mô hình nghe (lần đầu cần Internet để tải). Bạn có thể tự gõ chữ vào ô, hoặc bấm Tách đề lại sau.';

test('thu-vien-5: tách xong mà thiếu mô hình nghe thì nói đúng lời của bộ máy, không dặn thêm lần hai', () => {
  const { L } = load();
  const note = L.autoSplitNote({ kind: 'video', ready: true, split: { state: 'done', model_missing: true, problems: [MODEL_MSG] } });
  assert.equal(note.tone, 'warn');
  assert.ok(note.text.includes('mô hình nghe'));
  assert.equal((note.text.match(/Tách đề/g) || []).length, 1, `lời dặn "Tách đề" chỉ một lần: ${note.text}`);
  assert.doesNotMatch(note.text, /chưa trọn vẹn/);
});

test('thu-vien-5: model_missing mà bộ máy không kèm lời báo thì thẻ vẫn nói vì sao chưa có chữ và cách làm', () => {
  const { L } = load();
  const note = L.autoSplitNote({ kind: 'video', ready: true, split: { state: 'done', model_missing: true, problems: [] } });
  assert.ok(note);
  assert.match(note.text, /mô hình nghe/);
  assert.match(note.text, /tự gõ|Tách đề/);
});

test('thu-vien-5: chữ đã đủ (không câu nào cần xem) thì thôi không nhắc thiếu mô hình', () => {
  const { L } = load();
  assert.equal(L.autoSplitNote({ kind: 'video', ready: true, counts: { review: 0 }, split: { state: 'done', model_missing: true, problems: [MODEL_MSG] } }), null);
});

test('thu-vien-16: câu hỏi trước khi thay gói nói rõ tên đã đặt được giữ, không nói tên trở về mặc định', () => {
  const { L } = load();
  const msg = L.replacePackMessage('Đề Cô Lan');
  assert.match(msg, /Đề Cô Lan/);
  assert.match(msg, /thay nó bằng bản mới/);
  assert.match(msg, /giữ/);
  assert.doesNotMatch(msg, /trở về|ban đầu|mặc định/);
});

test('thu-vien-16: lời báo sau khi xuất lấy tên bộ máy trả, kể cả khi danh sách chưa tải lại kịp', () => {
  const { L } = load();
  assert.equal(L.exportDoneName({ pack_id: 'pack:x-pack', title: 'Đề Cô Lan' }, null), '"Đề Cô Lan"');
  assert.equal(L.exportDoneName({ pack_id: 'pack:x-pack', title: '' }, { title: 'Tên trong danh sách' }), '"Tên trong danh sách"');
  assert.equal(L.exportDoneName({ pack_id: 'pack:x-pack' }, null), 'mới');
});

test('xem-lai-6: hộp xoá đề nói đúng điều được giữ: bài đã làm cùng tranh và tài liệu; video thì chỉ xem lại khi đề còn trong thư viện', () => {
  const { L } = load();
  const video = L.deleteExamMessage({ kind: 'video', title: 'Đề V' });
  assert.match(video, /thùng rác/);
  assert.match(video, /7 ngày/);
  assert.match(video, /bài đã làm vẫn được giữ/i);
  assert.match(video, /tranh và tài liệu/);
  assert.match(video, /video của đề/);
  const pack = L.deleteExamMessage({ kind: 'pack', title: 'Đề P' });
  assert.match(pack, /tranh và tài liệu/);
  assert.doesNotMatch(pack, /video/i);
  const writing = L.deleteExamMessage({ kind: 'writing', title: 'Đề W' });
  assert.match(writing, /bài đã làm vẫn được giữ/i);
  assert.doesNotMatch(writing, /video|tranh và tài liệu/i);
  assert.match(L.deleteExamMessage({ kind: 'pack', title: 'Đề "lạ"' }), /Đề "lạ"/);
});
