/**
 * Mọi tệp trong git phải lấy về được trên Windows. Tên thiết bị (con, prn, aux, nul, com1–9, lpt1–9), kể cả khi có đuôi hay là tên
 * thư mục, và các ký tự < > : " | ? * \ hoặc dấu chấm, dấu cách ở cuối làm `git checkout` và việc giải nén gói cài hỏng trên
 * Windows, trong khi Linux và macOS không báo gì. Hai đường dẫn chỉ khác hoa thường cũng đè nhau trên Windows và macOS.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CAM = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/** Lý do Windows không nhận đường dẫn, '' khi dùng được. */
export function lyDoCam(rel) {
  for (const phan of rel.split('/')) {
    if (CAM.test(phan)) return `"${phan}" là tên thiết bị của Windows`;
    if (/[<>:"|?*\\\u0000-\u001f]/.test(phan)) return `"${phan}" có ký tự Windows cấm`;
    if (/[ .]$/.test(phan)) return `"${phan}" kết thúc bằng dấu chấm hoặc dấu cách`;
  }
  return '';
}

test('nhận ra tên Windows cấm', () => {
  for (const x of ['assets/linh-vat/con/ket.js', 'aux.txt', 'a/NUL', 'a/com1.log', 'a/b?.md', 'a/b. ', 'a/b.']) assert.ok(lyDoCam(x), x);
  for (const x of ['assets/linh-vat/hinh/ket.js', 'con-vat.js', 'icon/x.js', 'console.js', 'lpt.md', '.gitignore']) assert.equal(lyDoCam(x), '', x);
});

test('mọi tệp trong git lấy về được trên Windows', (t) => {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return t.skip('không phải kho git (bản cài, gói zip)');
  const ds = r.stdout.split('\0').filter(Boolean);
  assert.ok(ds.length > 100);
  assert.deepEqual(ds.map((x) => [x, lyDoCam(x)]).filter(([, l]) => l), []);
  const thay = new Map(); const trung = [];
  for (const x of ds) { const k = x.normalize('NFC').toLowerCase(); if (thay.has(k)) trung.push([thay.get(k), x]); else thay.set(k, x); }
  assert.deepEqual(trung, []);
  return undefined;
});
