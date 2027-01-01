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

function extract(head) {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'features', 'exam.js'), 'utf8').replace(/\r\n/g, '\n');
  const i = src.indexOf(`  function ${head} {`);
  assert.ok(i >= 0, `${head}: nhận bài qua tham số`);
  const end = src.indexOf('\n  }\n', i);
  return src.slice(i, end + 4);
}

test('exam paintPractice: chạy được ngoài mount (không dùng biến ngoài phạm vi), truyền bài vào practiceTime và ghi số phút', () => {
  const fn = [extract('formMinutes(form)'), extract('formTime(form, ex)'), extract('paintPractice(form, ex, typing = null)')].join('\n');
  const seen = [];
  const X = {
    scopeParts: () => ['5'], // phạm vi Luyện chọn nhiều Part
    cleanMinutes: (m) => m,
    practiceTime: (parts, extra, ex, custom) => { seen.push({ parts, ex, custom }); return { minutes: custom['5'] }; },
  };
  const el = () => ({ textContent: '', hidden: false, disabled: false, value: '', checked: false });
  const nodes = { '[data-practice]': el(), '[name="mode"]:checked': { value: 'luyen' }, '[data-time-now]': el(), '[data-time-hint]': el() };
  const form = {
    querySelector: (s) => nodes[s] || el(),
    querySelectorAll: () => [],
    scope: { value: 'p5' },
    minutes: { value: '{"5":17}' },
    untimed: { checked: false, disabled: false },
  };
  // eslint-disable-next-line no-new-func
  // Chỉ cấp các tên cấp tệp mà hàm được phép dùng (X, timeHint, minutesNow, paintMinutes); biến cục bộ của mount() như get() không có ở đây
  const paintPractice = new Function('X', 'timeHint', 'minutesNow', 'paintMinutes', `${fn}\nreturn paintPractice;`)(X, () => 'gợi ý', (t) => `${t.minutes} phút`, () => {});
  const exam = { id: 'ex1' };
  assert.doesNotThrow(() => paintPractice(form, exam));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].ex, exam);
  assert.equal(nodes['[data-time-now]'].textContent, '17 phút');
});
