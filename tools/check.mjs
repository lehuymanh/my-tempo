#!/usr/bin/env node
/**
 * npm run check: build (kiểm tra + ghi data/content.js) rồi chạy toàn bộ test, in gọn.
 * Dòng cuối luôn là tóm tắt build (số buổi, từ, bài, câu, lưu ý) và test (đạt, trượt, bỏ qua),
 * nên đọc phần cuối là đủ. Build lỗi thì không chạy test; test trượt thì in chi tiết phần trượt.
 * Xem từng test: npm test. Mã thoát: 0 đạt · 1 không đạt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Bỏ mã màu ANSI (FORCE_COLOR bật màu cả khi đầu ra là ống dẫn), để đọc được dòng tóm tắt. */
export const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');

/** Từ đầu ra của `content.mjs build`: phần đếm ("1 buổi · 4 từ · 1 bài tập · 6 câu hỏi") và số lưu ý. */
export function buildSummary(out) {
  out = stripAnsi(out);
  const m = String(out).match(/^✔ data\/content\.js · (.+?) · hash /m);
  return { counts: m ? m[1] : '', warnings: (String(out).match(/^▲ lưu ý/gm) || []).length };
}

/** Từ đầu ra của node --test (spec "ℹ pass 84" hoặc TAP "# pass 84"). Không đọc được thì null. */
export function testSummary(out) {
  out = stripAnsi(out);
  const n = (k) => { const m = String(out).match(new RegExp(`^[ℹ#] ${k} (\\d+)`, 'm')); return m ? Number(m[1]) : null; };
  return { tests: n('tests'), pass: n('pass'), fail: n('fail'), skipped: n('skipped') };
}

/** Lý do (không trùng) của các test bị bỏ qua: spec "﹣ tên (0.1ms) # lý do" hoặc TAP "# SKIP lý do". */
export function skipReasons(out) {
  out = stripAnsi(out);
  const found = [...out.matchAll(/^\s*﹣ .*? # (.+)$/gm), ...out.matchAll(/# SKIP\s+(.+)$/gm)].map((m) => m[1].trim()).filter(Boolean);
  return [...new Set(found)];
}

/** Dòng tóm tắt. Test bỏ qua kèm lý do (vd. bản sao eval không có tools/evals/) không phải lỗi, nên in lý do ngay đó. */
export function summaryLine(ok, b, t, reasons = []) {
  const build = `build: ${b.counts || '?'} · ${b.warnings} lưu ý${b.warnings ? ' (xem ▲ ở trên)' : ''}`;
  const skipped = t.skipped ? `, ${t.skipped} bỏ qua (${reasons.length ? `${reasons.join('; ')}; không phải lỗi` : 'xem npm test'})` : '';
  const test = t.tests == null ? 'test: không đọc được kết quả (chạy npm test để xem)'
    : `test: ${t.pass}/${t.tests} đạt${t.fail ? `, ${t.fail} trượt` : ''}${skipped}`;
  return `${ok ? '✔ check đạt' : '✖ check KHÔNG đạt'} · ${build} · ${test}`;
}

/** Các tệp test: tools/test.mjs và mọi tools/tests/*.test.mjs (mỗi phần mới có tệp test riêng). */
export function testFiles(root = ROOT) {
  const dir = path.join(root, 'tools', 'tests');
  let extra = [];
  try { extra = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => path.join('tools', 'tests', f)); } catch { /* chưa có thư mục */ }
  return [path.join('tools', 'test.mjs'), ...extra];
}

function main() {
  // NODE_TEST_CONTEXT (có khi check.mjs được chạy từ trong một test) đổi cách node --test in kết quả: bỏ đi
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  if (process.argv.includes('--test')) {
    // npm test: chỉ chạy test, in đầy đủ từng test
    const r = spawnSync(process.execPath, ['--test', ...testFiles()], { cwd: ROOT, stdio: 'inherit', env });
    return r.status ?? 1;
  }
  const node = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env });
  const b = node([path.join('tools', 'content.mjs'), 'build']);
  const bOut = `${b.stdout || ''}${b.stderr || ''}`.trimEnd();
  if (bOut) console.log(bOut);
  if (b.status !== 0) {
    console.log('✖ check KHÔNG đạt · build lỗi (danh sách ở trên), data/content.js chưa được ghi, chưa chạy test');
    return 1;
  }
  // Đầu ra bị thu (không phải TTY) thì node --test mặc định in TAP, không có đoạn "✖ failing tests" để trích: ép spec
  // (--test-reporter có từ Node 18.15; bản cũ hơn giữ mặc định, bộ đọc tóm tắt hiểu cả hai dạng)
  const [major, minor] = process.versions.node.split('.').map(Number);
  const reporter = major > 18 || (major === 18 && minor >= 15) ? ['--test-reporter=spec'] : [];
  const t = node(['--test', ...reporter, ...testFiles()]);
  const tOut = stripAnsi(`${t.stdout || ''}${t.stderr || ''}`);
  const ts = testSummary(tOut);
  // Mã thoát của node --test là căn cứ chính; dòng tóm tắt chỉ để in (không đọc được thì không làm trượt)
  const ok = t.status === 0 && !ts.fail;
  if (!ok) {
    const i = tOut.indexOf('✖ failing tests');
    console.log(`\n${(i >= 0 ? tOut.slice(i) : tOut).trimEnd()}\n`);
  }
  console.log(summaryLine(ok, buildSummary(bOut), ts, skipReasons(tOut)));
  return ok ? 0 : 1;
}

// Chạy trực tiếp (không phải import từ tools/test.mjs)
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  process.exitCode = main();
}
