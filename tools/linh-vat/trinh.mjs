/**
 * Tìm Python (có Playwright, Pillow) và Chromium để dựng khung, đo và xem; gọi tools/linh-vat/dung.py và tools/linh-vat-khung.py.
 * Không có thì trả null và công cụ vẫn sinh hình, kiểm tĩnh, nói rõ phần chưa kiểm.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(HERE, '..', '..');
export const DUNG_PY = path.join(HERE, 'dung.py');
export const KHUNG_PY = path.join(REPO, 'tools', 'linh-vat-khung.py');

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

/** Các nơi có thể có engine/.venv: biến môi trường, kho này, và kho chính nếu đây là cây làm việc phụ (git worktree). */
function ungVien() {
  const c = [];
  if (process.env.NHIP_PYTHON) c.push(process.env.NHIP_PYTHON);
  const roots = [REPO];
  const common = git(['rev-parse', '--git-common-dir'], REPO);
  if (common) roots.push(path.resolve(REPO, common, '..'));
  for (const r of roots) {
    c.push(path.join(r, 'engine', '.venv', 'bin', 'python'), path.join(r, 'engine', '.venv', 'Scripts', 'python.exe'));
  }
  c.push('python3', 'python');
  return c;
}

let cache;
/** → { py, chromium } hoặc { py: null, vi: lý do }. Kết quả nhớ cho cả tiến trình. */
export function trinhDuyet() {
  if (process.env.NHIP_KHONG_TRINH_DUYET === '1') return { py: null, vi: 'đã tắt bằng NHIP_KHONG_TRINH_DUYET=1' };
  if (cache) return cache;
  for (const py of ungVien()) {
    if (py.includes(path.sep) && !fs.existsSync(py)) continue;
    const ok = spawnSync(py, ['-I', '-c', 'import playwright, PIL'], { encoding: 'utf8' });
    if (ok.status !== 0) continue;
    const r = spawnSync(py, [DUNG_PY, 'thu'], { encoding: 'utf8', env: process.env, timeout: 60000 });
    if (r.status === 0) { cache = { py }; return cache; }
    cache = { py: null, vi: `Python ${py} có Playwright nhưng không mở được Chromium (${(r.stderr || '').split('\n').filter(Boolean).slice(-1)[0] || 'lỗi lạ'})` };
  }
  return cache || (cache = { py: null, vi: 'không tìm thấy Python có Playwright và Pillow (engine/.venv hoặc đặt NHIP_PYTHON)' });
}

/** Chạy một tập lệnh Python; trả { ok, out, err }. */
export function chayPy(py, args, opts = {}) {
  const r = spawnSync(py, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: process.env, timeout: opts.timeout || 600000, cwd: opts.cwd || REPO });
  return { ok: r.status === 0, out: r.stdout || '', err: r.stderr || '', ma: r.status };
}
