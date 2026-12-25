/**
 * Màn bắt đầu đề, chế độ Luyện (js/features/exam.js paintPractice): tính giờ chuẩn theo Part và bài đang mở.
 * Trước đây hàm gọi get() vốn chỉ có trong mount() → ReferenceError mỗi lần đổi lựa chọn, ô thời gian không cập nhật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function extractPaintPractice() {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'features', 'exam.js'), 'utf8');
  const i = src.indexOf('  function paintPractice(form, ex) {');
  assert.ok(i >= 0, 'paintPractice(form, ex) nhận bài qua tham số');
  const end = src.indexOf('\n  }\n', i);
  return src.slice(i, end + 4);
}

test('exam paintPractice: chạy được ngoài mount (không dùng biến ngoài phạm vi), truyền bài vào practiceTime và ghi số phút', () => {
  const fn = extractPaintPractice();
  const seen = [];
  const X = {
    EXTRA_MAX: 6,
    EXTRA_STEP: 5,
    scopeParts: () => ['5'], // Luyện chọn nhiều Part (C3-02): phạm vi từ nút chọn cụm và ô Part
    practiceTime: (parts, extra, ex) => { seen.push({ parts, extra, ex }); return { minutes: 10 + extra * 5, standard: 10, extra, clock: 'reading', tape: false }; },
  };
  const el = () => ({ textContent: '', hidden: false, disabled: false, value: '', checked: false });
  const nodes = { '[data-practice]': el(), '[name="mode"]:checked': { value: 'luyen' }, '[data-time-now]': el(), '[data-time-hint]': el(), '[data-extra-count]': el() };
  const form = {
    querySelector: (s) => nodes[s] || el(),
    querySelectorAll: () => [],
    scope: { value: 'p5' },
    extra: { value: '1' },
    untimed: { checked: false, disabled: false },
  };
  // eslint-disable-next-line no-new-func
  // Chỉ cấp các tên cấp tệp mà hàm được phép dùng (X, timeHint); biến cục bộ của mount() như get() không có ở đây
  const paintPractice = new Function('X', 'timeHint', `${fn}\nreturn paintPractice;`)(X, () => 'gợi ý');
  const exam = { id: 'ex1' };
  assert.doesNotThrow(() => paintPractice(form, exam));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].ex, exam);
  assert.equal(nodes['[data-time-now]'].textContent, '15 phút');
});
