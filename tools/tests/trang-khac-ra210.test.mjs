/**
 * Rà giao diện 2.10.0, nhóm "trang khác": Hôm nay, Tiến độ, Đề & sách, Sổ lỗi sai, Ghi chép, Cài đặt.
 *  - nhin-chung-1: "~3 phút" ở cỡ nhỏ đọc ra "-3 phút" (dấu ngã sát chữ số) -> "khoảng N phút" / "≈ N phút".
 *  - nhin-chung-5/7, bo-cuc-4/7, loi-chu-8, tiep-can-1: lề thẻ, dòng hero, cờ ghim thừa, nút ôn khi trống, chữ trống, tiêu điểm ô tiêu đề.
 *  - loi-chu-6: một kiểu ngày giờ dd/mm/yyyy hh:mm (U.fmtDateTime).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadUtil() {
  const window = {}; window.window = window;
  const ctx = vm.createContext({ window, console, Intl, Date, Math, Number, String, Array, Object, JSON, Set, Map, RegExp, Promise, setTimeout, clearTimeout, URL, location: { href: 'http://127.0.0.1/' }, document: undefined, navigator: {} });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js']) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA.util;
}

test('nhin-chung-1: không còn "~" đứng trước số phút ở Hôm nay, Tiến độ, Đề & sách (chip dùng chữ "khoảng", không dùng ≈ vì ở cỡ nhỏ trông như "=")', () => {
  for (const f of ['js/features/dashboard.js', 'js/features/progress.js', 'js/features/practice.js']) assert.doesNotMatch(read(f), /≈ \$\{/, `${f}: ≈ trước số`);
  for (const f of ['js/features/dashboard.js', 'js/features/progress.js', 'js/features/practice.js']) {
    assert.doesNotMatch(read(f), /~\$\{/, `${f}: còn "~\${…}"`);
  }
  assert.match(read('js/features/dashboard.js'), /Đã giữ nhịp hôm nay \(khoảng \$\{tp\.minutes\} phút\)/);
  assert.match(read('js/features/dashboard.js'), /`khoảng \$\{Math\.round\(Number\(it\.minutes\)\)\} phút`/);
});

test('nhin-chung-5: thẻ "Điểm bài làm trên giấy" dùng lề thẻ chuẩn, không padding inline', () => {
  assert.doesNotMatch(read('js/features/practice.js'), /class="card" style="margin-top:24px;padding-top:8px/);
  assert.match(read('js/features/practice.js'), /<section class="card" style="margin-top:24px">/);
});

test('nhin-chung-7: hết thẻ đến hạn thì dòng đầu là "Học N từ mới", không "Ôn 0 thẻ"', () => {
  const s = read('js/features/dashboard.js');
  assert.match(s, /q\.due\.length \? `Ôn \$\{q\.due\.length\} thẻ đến hạn/);
  assert.match(s, /Học \$\{q\.fresh\.length\} từ mới/);
});

test('bo-cuc-4: hàng ghi chép đã ghim chỉ có một cờ (cột trái)', () => {
  assert.doesNotMatch(read('js/features/notes.js'), /title="Đã ghim"/);
});

test('bo-cuc-7 + loi-chu-8: sổ lỗi trống không dựng nút ôn thứ hai, chữ trống nói với người học', () => {
  const s = read('js/features/mistakes.js');
  assert.doesNotMatch(s, /drillAvail === 0 \? html`<button[^`]*data-drill="10"/);
  assert.doesNotMatch(s, /Ôn 10 lỗi/);
  assert.doesNotMatch(s, /thêm từng câu sai kèm đáp án đúng và lý do/);
  assert.match(s, /Làm một bài tập hoặc đề thi, câu sai sẽ tự vào đây kèm đáp án đúng\./);
  assert.match(s, /title: 'Chưa có lỗi nào'/);
  assert.match(s, /all\.length \? 'Không còn lỗi nào chưa sửa\.' : 'Chưa có gì để phân loại\./, 'dòng "Không còn lỗi nào chưa sửa" chỉ hiện khi đã có lỗi; sổ trống có dòng riêng');
});

test('tiep-can-1: ô tiêu đề ghi chép mới có data-autofocus, ghi chép cũ thì không', () => {
  assert.match(read('js/features/notes.js'), /<textarea id="note-title"[^>]*\$\{attr\('data-autofocus', isNew\)\}/);
});

test('loi-chu-6: U.fmtDateTime cho dd/mm/yyyy hh:mm, Cài đặt không còn dateStyle', () => {
  const U = loadUtil();
  assert.equal(typeof U.fmtDateTime, 'function');
  assert.equal(U.fmtDateTime('2026-12-26T06:09:00'), '26/12/2026 06:09');
  assert.equal(U.fmtDateTime(new Date(2026, 0, 5, 18, 3)), '05/01/2026 18:03');
  assert.equal(U.fmtDateTime(''), '');
  assert.equal(U.fmtDateTime('không phải ngày'), '');
  assert.doesNotMatch(read('js/features/settings.js'), /dateStyle/);
});
