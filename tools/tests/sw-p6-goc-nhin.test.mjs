/**
 * Kiểm thử Speaking đa góc nhìn (P6, 2026-12-09): micro im lặng, micro mở sau khi kiểm, lời báo lỗi micro theo hệ
 * điều hành, chữ "session" lẫn tiếng Anh. Chạy thật bằng Playwright trên máy chủ thử .tmp/ (báo cáo PR).
 * Phía bộ máy (lời báo 404): engine/tests/test_api.py.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadRecorder(userAgent) {
  const window = { addEventListener() {} };
  const ctx = vm.createContext({
    window, console, Math, JSON, Date, setTimeout, clearTimeout, URL, Blob: class {}, Float32Array, Int16Array, DataView, ArrayBuffer, Uint8Array,
    navigator: { userAgent }, document: { addEventListener() {}, visibilityState: 'visible' },
    performance: { now: () => 0 },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js', 'js/features/sw-recorder.js']) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA.swRecorder;
}
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0';

test('lời báo lỗi micro theo hệ điều hành: macOS không còn chữ Windows, có chỗ bật quyền Micrô của máy', () => {
  const mac = loadRecorder(MAC);
  const notFoundMac = mac.micError({ name: 'NotFoundError' }).message;
  assert.doesNotMatch(notFoundMac, /Windows/);
  assert.match(notFoundMac, /Cài đặt hệ thống/);
  assert.match(mac.micError({ name: 'NotAllowedError' }).message, /Quyền riêng tư & Bảo mật → Micrô/);
  const win = loadRecorder(WIN);
  assert.match(win.micError({ name: 'NotFoundError' }).message, /Windows/);
  assert.match(win.micError({ name: 'NotAllowedError' }).message, /Quyền riêng tư & bảo mật → Micrô/);
  // Tham số thứ hai ép hệ điều hành (test, trang khác)
  assert.doesNotMatch(win.micError({ name: 'NotFoundError' }, 'mac').message, /Windows/);
});

test('kiểm tra micro: không thu được tiếng nào thì báo, có tiếng (kể cả tiếng ồn phòng) thì đạt', () => {
  const rec = loadRecorder(WIN);
  assert.equal(typeof rec.micCheckVerdict, 'function');
  assert.equal(rec.micCheckVerdict([]), 'quiet');
  assert.equal(rec.micCheckVerdict([0, 0, 0, 1e-6]), 'quiet'); // micro tắt tiếng, chọn nhầm thiết bị
  assert.equal(rec.micCheckVerdict([0.0004, 0.0003]), 'quiet');
  assert.equal(rec.micCheckVerdict([0.0008, 0.001]), 'ok'); // tiếng ồn phòng yên tĩnh
  assert.equal(rec.micCheckVerdict([0.001, 0.05, 0.002]), 'ok'); // có nói
});

test('phòng luyện Speaking: đo mức tiếng khi kiểm micro, báo khi im lặng, đo xong thì tắt micro', () => {
  const src = read('js/features/sw-speaking-practice.js');
  const start = src.indexOf('async function initMic()');
  const body = src.slice(start, src.indexOf('\n      }\n', start));
  assert.ok(start > 0);
  assert.match(body, /micCheckVerdict\(/);
  assert.match(body, /setMic\(false\)/, 'đo xong phải tắt micro: chỉ bật khi tới RESPONSE TIME');
  assert.match(src, /Mic không thu được tiếng nào/);
  // Tải đề lỗi: dòng phụ đầu trang không còn "Đang tải đề…"
  const err = src.slice(src.indexOf("setPhase('Lỗi', 'timeup');") - 200, src.indexOf("setPhase('Lỗi', 'timeup');") + 200);
  assert.match(err, /subEl/);
});
