/**
 * tools/lib/domain-loader.mjs: bộ đệm loadDomain theo gốc dự án + danh sách tệp + dấu (mtimeMs, cỡ) của từng tệp.
 * Không tệp nào đổi thì mọi lần gọi trả cùng một đối tượng và không đọc lại tệp; tệp js/ đổi thì lần gọi sau nạp lại
 * (máy chủ chạy lâu như MCP, Nhip.cmd không cần khởi động lại). docs/luu-tru/ke-hoach-v3.md mục 0.2, dòng 1(d).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../lib/content.mjs';
import { loadDomain, DICTATION_FILES, LoaderError } from '../lib/domain-loader.mjs';

/** Bản sao tạm chỉ gồm các tệp js/ của lõi chép chính tả (đủ cho loadDomain mặc định). */
function tmpApp() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-loader-'));
  for (const f of DICTATION_FILES) {
    const dest = path.join(dir, ...f.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(ROOT, ...f.split('/')), dest);
  }
  return { dir, file: (f) => path.join(dir, ...f.split('/')), rm: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}
/** Đặt mtime của tệp tới một thời điểm cố định (không phụ thuộc đồng hồ và độ chia thời gian của hệ tệp). */
const setMtime = (f, seconds) => fs.utimesSync(f, seconds, seconds);

test('loadDomain: không tệp nào đổi thì trả cùng một đối tượng và không đọc lại tệp js/ nào', () => {
  const app = tmpApp();
  try {
    const a = loadDomain(undefined, { root: app.dir });
    assert.ok(a.dictation && a.util, 'đã nạp lõi chép chính tả');
    const reads = [];
    const real = fs.readFileSync;
    fs.readFileSync = function (p, ...rest) { reads.push(String(p)); return real.call(this, p, ...rest); };
    try {
      for (let i = 0; i < 50; i++) assert.equal(loadDomain(undefined, { root: app.dir }), a, `lần ${i + 1}`);
      assert.equal(loadDomain([...DICTATION_FILES], { root: app.dir }), a, 'cùng danh sách tệp (mảng khác) vẫn là cùng khoá đệm');
    } finally { fs.readFileSync = real; }
    assert.deepEqual(reads.filter((p) => p.includes(app.dir)), [], 'dùng đệm: không đọc tệp nào');
    assert.notEqual(loadDomain(undefined, { root: ROOT }), a, 'gốc dự án khác thì đối tượng khác');
  } finally { app.rm(); }
});

test('loadDomain: sửa tệp js/ (nội dung, hoặc chỉ mtime) thì lần gọi sau nạp lại và trả đối tượng mới; sau đó lại đệm', () => {
  const app = tmpApp();
  try {
    const utils = app.file('js/core/utils.js');
    setMtime(utils, 1_700_000_000);
    const a = loadDomain(undefined, { root: app.dir });
    assert.equal(a.util.zzMarker, undefined);
    assert.equal(loadDomain(undefined, { root: app.dir }), a);

    // Sửa nội dung (cỡ và mtime đổi): đối tượng mới mang mã mới; đối tượng cũ giữ mã cũ
    fs.appendFileSync(utils, '\nwindow.TA.util.zzMarker = 42;\n');
    setMtime(utils, 1_700_000_100);
    const b = loadDomain(undefined, { root: app.dir });
    assert.notEqual(b, a, 'có tệp đổi: nạp lại');
    assert.equal(b.util.zzMarker, 42);
    assert.equal(a.util.zzMarker, undefined, 'đối tượng cũ không bị đổi');
    assert.equal(loadDomain(undefined, { root: app.dir }), b, 'không đổi tiếp: lại đệm');

    // Chỉ đổi mtime (cùng nội dung, cùng cỡ): vẫn nạp lại
    setMtime(utils, 1_700_000_200);
    const c = loadDomain(undefined, { root: app.dir });
    assert.notEqual(c, b);
    assert.equal(c.util.zzMarker, 42);
    assert.equal(loadDomain(undefined, { root: app.dir }), c);

    // Tệp cuối danh sách đổi cũng được thấy (mọi tệp trong danh sách đều tính)
    const engine = app.file('js/domain/dictation-engine.js');
    fs.appendFileSync(engine, '\nwindow.TA.dictation.zzEngine = 7;\n');
    setMtime(engine, 1_700_000_300);
    const d = loadDomain(undefined, { root: app.dir });
    assert.notEqual(d, c);
    assert.equal(d.dictation.zzEngine, 7);
  } finally { app.rm(); }
});

test('loadDomain: thiếu tệp thì ném LoaderError rõ ràng và không làm hỏng đệm; có lại tệp thì nạp được', () => {
  const app = tmpApp();
  try {
    const engine = app.file('js/domain/dictation-engine.js');
    const keep = fs.readFileSync(engine);
    setMtime(engine, 1_700_000_000);
    const a = loadDomain(undefined, { root: app.dir });
    fs.rmSync(engine);
    assert.throws(() => loadDomain(undefined, { root: app.dir }), (e) => e instanceof LoaderError && /thiếu js\/domain\/dictation-engine\.js/.test(e.message));
    fs.writeFileSync(engine, keep);
    setMtime(engine, 1_700_000_400);
    const b = loadDomain(undefined, { root: app.dir });
    assert.ok(b.dictation, 'nạp lại được');
    assert.notEqual(b, a, 'tệp đã bị xoá rồi chép lại (mtime khác): nạp lại');
    assert.equal(loadDomain(undefined, { root: app.dir }), b);
  } finally { app.rm(); }
});

test('loadDomain: có globals thì không đệm (mỗi lần một ngữ cảnh mới), như trước', () => {
  const app = tmpApp();
  try {
    const a = loadDomain(undefined, { root: app.dir, globals: { zz: 1 } });
    const b = loadDomain(undefined, { root: app.dir, globals: { zz: 1 } });
    assert.notEqual(a, b);
    const plainOne = loadDomain(undefined, { root: app.dir });
    assert.notEqual(plainOne, a, 'bản không globals không lẫn với bản có globals');
    assert.equal(loadDomain(undefined, { root: app.dir }), plainOne);
  } finally { app.rm(); }
});
