/**
 * Dùng chung cho make-fixtures-dictation.mjs (S13) và make-fixtures-dict.mjs (S15): một bản sao tạm của dự án để chạy
 * CHÍNH lệnh `node tools/content.mjs …` (như tools/tests/dictation-import.test.mjs dựng tmpProject), tạo lời giải mẫu mà không
 * đụng content/, tai-lieu/ của dự án. Mọi hệ điều hành; không gọi mạng, không dùng ffmpeg.
 *
 * Bản sao tạm có: tools/ (bỏ tools/evals, tools/tests), js/ (mã dùng chung với ứng dụng; lệnh dictation nạp từ đó),
 * content/schema/, content/sessions/ rỗng, package.json; data/tu-dien-loi.js khi `core: true` (lệnh dict tra lõi offline).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
export const FIXTURES = path.join(HERE, 'fixtures');
export const GOLDEN = path.join(HERE, 'golden');

/** Thư mục dự án tạm. Trả về { dir, cli, must, put, cleanup }; cli(args, { input }) chạy lệnh trong đó với ngày `today`. */
export function tempProject({ today, core = false } = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-golden-'));
  const copy = (rel, filter) => fs.cpSync(path.join(ROOT, rel), path.join(dir, rel), { recursive: true, filter });
  copy('tools', (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)));
  copy('js');
  copy(path.join('content', 'schema'));
  fs.mkdirSync(path.join(dir, 'content', 'sessions'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(dir, 'package.json'));
  if (core) {
    fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'data', 'tu-dien-loi.js'), path.join(dir, 'data', 'tu-dien-loi.js'));
  }
  const env = { ...process.env, NHIP_TODAY: today, NHIP_NO_SPELL: '1', NO_COLOR: '1' };
  delete env.FORCE_COLOR;
  const cli = (args) => spawnSync(process.execPath, [path.join(dir, 'tools', 'content.mjs'), ...args], { cwd: dir, encoding: 'utf8', env });
  /** Như cli nhưng ném lỗi khi lệnh thoát khác 0: lời giải mẫu phải do lệnh chạy được tạo ra. */
  const must = (args) => {
    const r = cli(args);
    if (r.status !== 0) throw new Error(`node tools/content.mjs ${args.join(' ')} thoát mã ${r.status}:\n${r.stdout}${r.stderr}`);
    return r.stdout;
  };
  const put = (rel, data) => {
    const f = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
    return f;
  };
  return { dir, cli, must, put, cleanup: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

/** Chép thư mục `rel` của dự án tạm sang `dest` (đã xoá trước nếu có). */
export function exportDir(project, rel, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(path.join(project.dir, ...rel.split('/')), dest, { recursive: true });
}

/** Chạy trực tiếp (không phải import): so sánh đường dẫn thật, không phân biệt hoa thường trên Windows. */
export function isMain(metaUrl) {
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  const canon = (p) => (process.platform === 'win32' ? real(p).toLowerCase() : real(p));
  return !!process.argv[1] && canon(process.argv[1]) === canon(fileURLToPath(metaUrl));
}
