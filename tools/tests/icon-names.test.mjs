/**
 * Mọi tên biểu tượng dùng trong js/ đều có trong bảng PATHS của js/core/icons.js.
 * Tên lạ không báo lỗi: TA.icon() lặng lẽ vẽ biểu tượng "info", nên một lỗi gõ tên chỉ hiện thành hình sai.
 * Quét: TA.icon('tên'…) (kể cả biểu thức ba ngôi) và thuộc tính icon: 'tên'.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
  });
}

function iconNames() {
  const win = { TA: {} };
  win.window = win;
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/namespace.js'), 'utf8'), vm.createContext(win));
  const ctx = vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/core/icons.js'), 'utf8'), ctx);
  return new Set(win.TA.icon.names);
}

const NAME = /^[a-z][a-z0-9-]*$/;
// bỏ vế so sánh (x === 'ok'): đó là giá trị đem so, không phải tên biểu tượng
const quoted = (s) => [...s.replace(/[!=]==?\s*(?:'[^'\n]*'|"[^"\n]*")/g, '').matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)].map((m) => m[1] ?? m[2]);

function usages(file, src) {
  const out = [];
  const add = (name, index) => out.push({ name, file: path.relative(ROOT, file), line: src.slice(0, index).split('\n').length });
  for (const m of src.matchAll(/\bTA\.icon\(\s*([^)\n]*)/g)) {
    // chỉ chuỗi nằm sau dấu ( hoặc ? hoặc : (kết quả của biểu thức), không lấy tham số thứ hai ({ size: … })
    const first = m[1].split(/,\s*\{/)[0];
    for (const q of quoted(first)) add(q, m.index);
  }
  for (const m of src.matchAll(/\bicon:\s*((?:[^,}\n'"]*\?\s*)?(?:'[^'\n]*'|"[^"\n]*")(?:\s*:\s*(?:'[^'\n]*'|"[^"\n]*"))?)/g)) {
    for (const q of quoted(m[1])) add(q, m.index);
  }
  return out;
}

test('mọi tên biểu tượng dùng trong js/ đều có trong js/core/icons.js', () => {
  const known = iconNames();
  assert.ok(known.size > 20 && known.has('check'), 'đọc được bảng biểu tượng');
  const all = walk(path.join(ROOT, 'js')).flatMap((f) => usages(f, fs.readFileSync(f, 'utf8')));
  assert.ok(all.length > 50, `quét được ${all.length} chỗ dùng biểu tượng`);
  const bad = all.filter((u) => NAME.test(u.name) && !known.has(u.name));
  assert.deepEqual(bad.map((u) => `${u.file}:${u.line} icon '${u.name}'`), []);
});

test('bộ quét bắt được tên lạ (kể cả trong biểu thức ba ngôi)', () => {
  const src = "x(TA.icon('nope'));\ny(TA.icon(a ? 'check' : 'zzz', { size: 14 }));\nz({ icon: ok ? 'plus' : 'qqq' });\nw(TA.icon(s === 'ok' ? 'check' : 'bolt'));\n";
  assert.deepEqual(usages('a.js', src).map((u) => u.name).sort(), ['bolt', 'check', 'check', 'nope', 'plus', 'qqq', 'zzz']);
});
