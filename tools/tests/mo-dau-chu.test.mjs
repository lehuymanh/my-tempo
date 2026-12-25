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
