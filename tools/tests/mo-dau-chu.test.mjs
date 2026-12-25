/**
 * Nhóm mở đầu, ghi chép, chép chính tả: chữ trên màn hình và các quyết định nhỏ.
 * gy-lan-dau-2: không thuật ngữ "Nếu–Thì", "Nhịp tối thiểu", "Điểm đầu vào" trên màn (principles.js giữ tên khoa học).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('gy-lan-dau-2: chữ khó hiểu không còn trong dashboard, settings, stats', () => {
  for (const f of ['js/features/dashboard.js', 'js/features/settings.js', 'js/domain/stats.js']) {
    const src = read(f);
    // Chú thích trong mã (dòng bắt đầu bằng // hoặc *) được giữ; chỉ kiểm chữ hiển thị.
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    for (const bad of ['Nếu–Thì', 'Nhịp tối thiểu', 'Điểm đầu vào']) {
      assert.ok(!code.includes(bad), `${f} còn chữ "${bad}"`);
    }
  }
  assert.match(read('js/features/dashboard.js'), /Lời hẹn với chính mình|lời hẹn/i);
  assert.match(read('js/domain/stats.js'), /Đặt mục tiêu và lời hẹn học/);
  assert.match(read('js/features/settings.js'), /Điểm lúc bắt đầu/);
});

test('gy-lan-dau-1: điện thoại ẩn ba bước giới thiệu; file:// chỉ thêm một dòng nhỏ, không khối thứ hai', () => {
  const css = read('css/pages.css');
  // Ở ≤640 px, .welcome__steps đứng sau nút nên bị ẩn để nút học đầu và liên kết tài liệu nằm trong màn đầu.
  const m = css.match(/@media \(max-width: 640px\)\s*\{[^}]*\.welcome__steps\s*\{\s*display:\s*none/);
  assert.ok(m, 'thiếu quy tắc ẩn .welcome__steps ở ≤640 px');
  const dash = read('js/features/dashboard.js');
  const welcome = dash.slice(dash.indexOf('function welcome('), dash.indexOf('function backupReminder'));
  assert.ok(!/V\.callout/.test(welcome), 'welcome() không dựng khối callout thứ hai cho file://');
  assert.match(welcome, /Sổ này nằm riêng trong trình duyệt/);
  assert.match(welcome, /class="xs muted"[^>]*><strong>Sổ này nằm riêng/);
  assert.match(welcome, /Bắt đầu \(khoảng 5 phút\)/);
});
