/**
 * Lượt rà giao diện 25/12/2026, nút xác nhận: việc làm mất chữ, ảnh người học thì hỏi trước (nút đỏ, nói rõ không lấy lại được) hoặc có
 * nút Hoàn tác; việc không mất gì thì không dùng nút đỏ. Bấm thật trên trình duyệt ở tools/ui-smoke.py và lượt rà tay.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, 'js', rel), 'utf8');
/** Đoạn mã của một bộ nghe sự kiện, từ chỗ khai báo tới bộ nghe kế tiếp. */
const handler = (src, mark, len = 900) => { const i = src.indexOf(mark); assert.ok(i >= 0, `thiếu ${mark}`); return src.slice(i, i + len); };
const before = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b); assert.ok(i >= 0 && j >= 0 && i < j, `"${a}" phải đứng trước "${b}"`); };

test('Xoá không lấy lại được thì hỏi trước: nháp bài Viết, ảnh của bạn ở thẻ từ, tự đánh giá Nói & Viết', () => {
  const nhap = handler(read('features/sw-writing-practice.js'), "ctx.on('click', '[data-sw-wr-clear-draft]'");
  before(nhap, 'await confirmUntil(', 'clearLocalDraft(examId)');
  assert.match(nhap, /không lấy lại được[^}]*confirmLabel: 'Xoá nháp'[^}]*danger: true/);
  const anh = handler(read('features/shared/forms.js'), "e.target.closest('[data-image-remove]')");
  before(anh, 'TA.ui.confirm(', 'TA.media.clearImage(card.id)');
  assert.match(anh, /confirmLabel: 'Bỏ ảnh'[^}]*danger: true/);
  const tu = handler(read('features/sw-self-check.js'), "const delBtn = e.target.closest('[data-sw-sc-del]')");
  before(tu, 'TA.ui.confirm(', 'TA.sw.api.del(');
  assert.match(tu, /danger: true/);
});

test('Sửa đề Viết: bỏ câu thừa, khôi phục đề mẫu gốc đều hỏi trước', () => {
  const src = read('features/sw-writing-edit.js');
  before(handler(src, "ctx.on('click', '[data-we-drop-extra]'"), 'await TA.ui.confirm(', 'extras = []');
  const goc = handler(src, "ctx.on('click', '[data-we-restore-sample]'");
  before(goc, 'await TA.ui.confirm(', "'/writing/draft/restore-sample'");
  assert.match(goc, /danger: true/);
});

test('Bỏ bản mình sửa, xoá liên kết: làm ngay nhưng có nút Hoàn tác', () => {
  const exam = read('features/exam.js');
  assert.match(handler(exam, 'const undoExplain ='), /label: 'Hoàn tác'/);
  assert.match(handler(exam, "ctx.on('click', '[data-explain-reset]'", 700), /undoExplain\([\s\S]*action \}/);
  assert.match(handler(exam, "ctx.on('submit', '[data-explain-form]'", 1000), /undoExplain\([\s\S]*action \}/);
  for (const [f, mark] of [['features/dictation.js', "ctx.on('click', '[data-edit-reset]'"], ['features/dictation-new.js', "ctx.on('click', '[data-edit-reset]'"], ['features/session/lesson.js', "ctx.on('click', '[data-remove-res]'"]]) assert.match(handler(read(f), mark, 1100), /label: 'Hoàn tác'/, f);
});

test('Huỷ lần thi: hai nút không trùng chữ "Huỷ"; xoá tệp đính kèm nêu tên tệp', () => {
  const huy = handler(read('features/exam.js'), "ctx.on('click', '[data-action=\"abandon\"]'", 420);
  assert.match(huy, /confirmLabel: 'Bỏ lần thi này', cancelLabel: 'Tiếp tục làm bài', danger: true/);
  assert.match(handler(read('features/session/lesson.js'), "ctx.on('click', '[data-remove-file]'", 700), /message: `[^`]*\$\{/);
});

test('Rời bài đã tự lưu (làm bài, ôn xoáy): không dùng nút đỏ; rời chỗ có chữ chưa lưu vẫn đỏ', () => {
  assert.match(handler(read('features/quiz.js'), "title: 'Rời bài đang làm?'", 260), /danger: false/);
  assert.match(handler(read('features/mistakes.js'), "title: 'Rời phiên ôn xoáy?'", 260), /danger: false/);
  assert.match(read('core/router.js'), /cancelLabel: 'Ở lại', danger: true, \.\.\.msg/);
});

test('Khôi phục sao lưu: nói rõ dữ liệu hiện tại có được giữ lại không, theo cách đang mở Nhịp', () => {
  assert.match(handler(read('features/settings.js'), "title: 'Khôi phục từ bản sao lưu?'", 520), /TA\.storage\.mode === 'server' \? '[^']*giữ một bản sao[^']*' : '[^']*xuất sao lưu trước/);
});
