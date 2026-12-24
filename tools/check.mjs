#!/usr/bin/env node
/**
 * npm run check: build (kiểm tra + ghi data/content.js) rồi chạy toàn bộ test, in gọn.
 * Dòng cuối luôn là tóm tắt build (số buổi, từ, bài, câu, lưu ý) và test (đạt, trượt, bỏ qua),
 * nên đọc phần cuối là đủ. Build lỗi thì không chạy test; test trượt thì in chi tiết phần trượt.
 * Bộ máy Nói & Viết (engine/, Python): chạy thêm pytest khi engine/ có thay đổi chưa commit, khi gõ
 * `npm run check -- --engine`, hoặc trên CI (biến CI); không thì dòng cuối ghi "engine: không đổi" (kế hoạch v4, G4).
 * Cùng lúc chạy ruff (lint + định dạng) của engine/: lỗi ruff làm check trượt như test trượt.
 * Bản cài (gói phát hành không kèm bài kiểm thử): chỉ build và kiểm tra nội dung.
 * Xem từng test: npm test. Mã thoát: 0 đạt · 1 không đạt.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findUv } from './lib/youtube-setup.mjs';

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

/** Python của engine/.venv; null khi chưa cài. */
export function enginePython(root = ROOT) {
  const py = process.platform === 'win32'
    ? path.join(root, 'engine', '.venv', 'Scripts', 'python.exe')
    : path.join(root, 'engine', '.venv', 'bin', 'python');
  return fs.existsSync(py) ? py : null;
}

/**
 * Có chạy pytest của engine/ không. changed: engine/ có thay đổi chưa commit (null: git không trả lời được, chạy cho chắc).
 * null khi dự án không có engine/ (bản sao của test, của eval): dòng tóm tắt không thêm gì.
 */
export function engineDecision({ hasEngine, force, changed, python }) {
  if (!hasEngine) return null;
  if (!force && changed === false) return { run: false, note: 'engine: không đổi, chưa chạy pytest (npm run check -- --engine để chạy)' };
  if (!python) return { run: false, fail: !!force, note: `engine: ${force ? 'thiếu' : 'bỏ qua pytest, chưa cài'} engine/.venv (cd engine; uv sync)` };
  return { run: true };
}

/** Lệnh uv cài nhóm dev (pytest, ruff) vào engine/.venv mà giữ nguyên gói đã có (--inexact: không gỡ yt-dlp của --extra youtube). */
export const DEV_SYNC_ARGS = Object.freeze(['sync', '--locked', '--inexact', '--group', 'dev']);

/**
 * engine/.venv cài bằng Cai-dat-Noi-Viet.cmd (uv sync --no-dev) không có pytest, ruff (F-06). hasDev: venv đã có cả hai;
 * uv: đường tới uv hoặc null. → { ok: true } (chạy luôn), { sync: true } (cài nhóm dev bằng uv rồi chạy) hoặc
 * { fail: true, note } (không tự cài được: hướng dẫn cài tay).
 */
export function devPlan({ hasDev, uv }) {
  if (hasDev) return { ok: true };
  if (uv) return { sync: true };
  return { fail: true, note: 'engine: engine/.venv thiếu pytest, ruff (cài Nói & Viết không kèm nhóm dev) và không tìm thấy uv; chạy: cd engine; uv sync --inexact --group dev' };
}

/** Từ dòng cuối của pytest ("423 passed, 1 skipped, 1 deselected, 1 warning in 328.89s"). found: có dòng đó. */
export function pytestSummary(out) {
  const line = stripAnsi(out).trim().split('\n').reverse().find((l) => /\d+ (passed|failed|errors?)\b/.test(l)) || '';
  const n = (k) => { const m = line.match(new RegExp(`(\\d+) ${k}\\b`)); return m ? Number(m[1]) : 0; };
  return { found: !!line, passed: n('passed'), failed: n('failed'), errors: n('errors?'), skipped: n('skipped') };
}

/** Phần "engine: …" của dòng tóm tắt. */
export function engineLine(p) {
  if (!p.found) return 'engine: pytest không chạy được (xem ở trên)';
  return `engine: ${p.passed} đạt${p.failed ? `, ${p.failed} trượt` : ''}${p.errors ? `, ${p.errors} lỗi` : ''}${p.skipped ? `, ${p.skipped} bỏ qua` : ''}`;
}

/**
 * Kết quả ruff của engine/ từ hai lần chạy (lint `ruff check`, định dạng `ruff format --check`): { status, out }.
 * Venv thiếu ruff (cài không kèm nhóm dev) thì chỉ ghi chú, không làm trượt; CI cài đủ bằng `uv sync --locked`.
 */
export function ruffResult(lint, format) {
  const missing = (r) => /No module named ruff/.test(r.out || '');
  if (missing(lint) || missing(format)) return { ok: true, note: 'ruff: chưa cài trong engine/.venv (cd engine; uv sync)' };
  const bad = [];
  if (lint.status !== 0) bad.push('lỗi lint (cd engine; uv run ruff check .)');
  if (format.status !== 0) bad.push('chưa định dạng (cd engine; uv run ruff format .)');
  return { ok: !bad.length, note: bad.length ? `ruff: ${bad.join(', ')}` : 'ruff: đạt' };
}

/** Các tệp test: tools/test.mjs và mọi tools/tests/*.test.mjs (mỗi phần mới có tệp test riêng). */
export function testFiles(root = ROOT) {
  const dir = path.join(root, 'tools', 'tests');
  let extra = [];
  try { extra = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => path.join('tools', 'tests', f)); } catch { /* chưa có thư mục */ }
  return [path.join('tools', 'test.mjs'), ...extra];
}

/**
 * Bản cài từ gói phát hành: có PHIEN-BAN.txt (tools/package.mjs ghi), không có tools/test.mjs. Kho mã thiếu tools/test.mjs vì lý do
 * khác thì không tính, để check vẫn trượt.
 */
export const isInstalled = (root = ROOT) => fs.existsSync(path.join(root, 'PHIEN-BAN.txt')) && !fs.existsSync(path.join(root, 'tools', 'test.mjs')) && !fs.existsSync(path.join(root, '.git'));

function main() {
  // NODE_TEST_CONTEXT (có khi check.mjs được chạy từ trong một test) đổi cách node --test in kết quả: bỏ đi
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  if (process.argv.includes('--test')) {
    if (isInstalled()) { console.log('Bản cài không kèm bài kiểm thử. Kiểm nội dung: npm run check.'); return 0; }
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
  if (isInstalled()) {
    const s = buildSummary(bOut);
    console.log(`✔ check đạt · build: ${s.counts || '?'} · ${s.warnings} lưu ý${s.warnings ? ' (xem ▲ ở trên)' : ''} · bản cài không kèm bài kiểm thử (không phải lỗi)`);
    return 0;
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
  const eng = runEngine(env);
  const line = summaryLine(ok && eng.ok, buildSummary(bOut), ts, skipReasons(tOut));
  console.log(eng.note ? `${line} · ${eng.note}` : line);
  return ok && eng.ok ? 0 : 1;
}

/** pytest của engine/ theo engineDecision; in phần trượt nếu có. */
function runEngine(env) {
  const git = spawnSync('git', ['status', '--porcelain', '--', 'engine'], { cwd: ROOT, encoding: 'utf8' });
  const d = engineDecision({
    hasEngine: fs.existsSync(path.join(ROOT, 'engine', 'pyproject.toml')),
    force: process.argv.includes('--engine') || !!env.CI,
    changed: git.status === 0 ? git.stdout.trim() !== '' : null,
    python: enginePython(),
  });
  if (!d) return { ok: true, note: '' };
  if (!d.run) return { ok: !d.fail, note: d.note };
  // Venv thiếu nhóm dev: cài bằng uv (lần đầu cần mạng tới PyPI, theo đúng engine/uv.lock), không thì báo cách cài tay
  const engineDir = path.join(ROOT, 'engine');
  const probe = spawnSync(enginePython(), ['-c', 'import importlib.util as u, sys; sys.exit(0 if u.find_spec("pytest") and u.find_spec("ruff") else 1)'], { cwd: engineDir, encoding: 'utf8', env });
  const uv = probe.status === 0 ? null : findUv({ env });
  const plan = devPlan({ hasDev: probe.status === 0, uv });
  if (plan.fail) return { ok: false, note: plan.note };
  if (plan.sync) {
    console.log('engine/.venv chưa có pytest, ruff: đang cài nhóm dev bằng uv (giữ các gói đã có)…');
    const s = spawnSync(uv, DEV_SYNC_ARGS, { cwd: engineDir, encoding: 'utf8', env: { ...env, NO_COLOR: '1', UV_NO_PROGRESS: '1' }, maxBuffer: 16 * 1024 * 1024 });
    if (s.status !== 0) {
      console.log(`\n${stripAnsi(`${s.stdout || ''}${s.stderr || ''}`).trim().split('\n').slice(-20).join('\n')}\n`);
      return { ok: false, note: 'engine: không cài được nhóm dev bằng uv (xem ở trên; lần đầu cần mạng): cd engine; uv sync --inexact --group dev' };
    }
  }
  const p = spawnSync(enginePython(), ['-m', 'pytest', '-q', '-p', 'no:cacheprovider'], { cwd: path.join(ROOT, 'engine'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env });
  const out = stripAnsi(`${p.stdout || ''}${p.stderr || ''}`);
  const ok = p.status === 0;
  if (!ok) {
    const i = out.indexOf('short test summary info');
    console.log(`\n${(i >= 0 ? out.slice(out.lastIndexOf('\n', i) + 1) : out.split('\n').slice(-40).join('\n')).trimEnd()}\n`);
  }
  const r = runRuff(env);
  return { ok: ok && r.ok, note: `${engineLine(pytestSummary(out))} · ${r.note}` };
}

/** ruff check + ruff format --check trong engine/ (như cấu hình [tool.ruff] của engine/pyproject.toml); in lỗi nếu có. */
function runRuff(env) {
  const run = (args) => {
    const p = spawnSync(enginePython(), ['-m', 'ruff', ...args], { cwd: path.join(ROOT, 'engine'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env });
    return { status: p.status ?? 1, out: stripAnsi(`${p.stdout || ''}${p.stderr || ''}`) };
  };
  const lint = run(['check', '--quiet', '--no-cache', '.']);
  const format = run(['format', '--check', '--quiet', '--no-cache', '.']);
  const r = ruffResult(lint, format);
  if (!r.ok) for (const x of [lint, format]) if (x.status !== 0 && x.out.trim()) console.log(`\n${x.out.trim().split('\n').slice(0, 40).join('\n')}\n`);
  return r;
}

// Chạy trực tiếp (không phải import từ tools/test.mjs)
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  process.exitCode = main();
}
