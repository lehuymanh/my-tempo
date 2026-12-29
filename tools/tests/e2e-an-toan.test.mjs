/**
 * Script kiểm thử qua trình duyệt không được chạm máy thật: máy chủ thử dùng thư mục người dùng giả, trình duyệt luôn có cờ chống
 * khoá tài khoản Windows, lượt quét nút bỏ qua nút đổi cấu hình máy. (29/12/2026: lượt quét đã bấm "Tự cài" và sửa cấu hình thật.)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { targets } from '../lib/setup-ai.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const scripts = fs.readdirSync(path.join(ROOT, 'tools')).filter((f) => /(-e2e|ui-smoke)\.py$/.test(f)).map((f) => `tools/${f}`);

test('mọi script trình duyệt mở với cờ chống khoá tài khoản và máy chủ có môi trường riêng', () => {
  assert.ok(scripts.length >= 4, `chỉ thấy ${scripts.join(', ')}`);
  assert.match(read('tools/tests/e2e_chung.py'), /--disable-features=AutofillAiWalletPrivatePasses/);
  for (const f of scripts) {
    const s = read(f);
    assert.match(s, /from e2e_chung import CO_TRINH_DUYET, moi_truong_rieng/, f);
    assert.ok(s.split('CO_TRINH_DUYET').length > 2, `${f}: có nạp mà không dùng cờ`);
    const calls = [...s.matchAll(/subprocess\.Popen\(([\s\S]*?server\.mjs[\s\S]*?)\n {0,12}\S*?(?=\n\s*(?:base|han|tmp|results|shot_dir|\)|$))/g)].map((m) => m[0]);
    assert.ok(calls.length, `${f}: không thấy chỗ mở máy chủ`);
    for (const c of calls) assert.match(c, /env=(moi_truong_rieng\(|env\b)/, `${f}: máy chủ thử dùng môi trường thật`);
  }
});

test('lượt quét nút bỏ qua nút đổi cấu hình máy, gọi AI, đặt lịch Windows', () => {
  const block = read('tools/nut-bam-e2e.py').match(/KHONG_BAM = \[\n([\s\S]*?)\n\]/)[1];
  const skip = [...block.matchAll(/\(r"([^"]+)"/g)].map((m) => new RegExp(m[1], 'i'));
  const cam = ['data-ai-apply', 'data-ai-start', 'data-find-start', 'data-tts-download', 'data-tts-delete', 'data-cloud-pick', 'data-cloud-backup', 'data-al-switch', 'data-al-test',
    'data-sw-connect-desktop', 'data-sw-open-folder', 'data-sw-cc-start', 'data-sw-api-run', 'data-yt-sub-install'];
  for (const a of cam) assert.ok(skip.some((r) => r.test(`button[${a}]`)), `lượt quét vẫn bấm ${a}`);
  for (const a of ['data-ai-refresh', 'data-find-image', 'data-action="new"', 'data-al-day']) assert.ok(!skip.some((r) => r.test(`button[${a}]`)), `lượt quét bỏ sót ${a}`);
});

test('môi trường riêng đưa cấu hình trợ lý AI vào thư mục giả', () => {
  const names = [...read('tools/tests/e2e_chung.py').matchAll(/^ {8}"([A-Z_]+)": goc/gm)].map((m) => m[1]);
  for (const n of ['APPDATA', 'LOCALAPPDATA', 'CODEX_HOME', 'USERPROFILE', 'HOME', 'XDG_CONFIG_HOME']) assert.ok(names.includes(n), `thiếu ${n}`);
  const gia = path.join(ROOT, '.tmp', 'khong-co-that');
  assert.deepEqual(targets({ env: { APPDATA: gia, LOCALAPPDATA: gia, CODEX_HOME: path.join(gia, '.codex') }, home: gia }), []);
});
