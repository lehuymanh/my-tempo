#!/usr/bin/env node
/**
 * CLI cục bộ cho Từ điển Hình ảnh "4800 Visual TOEIC Words" (lưu trong tai-lieu/visual-toeic/, không vào git).
 *   node tools/visual-dict.mjs extract <đường-dẫn-pdf> [--force]
 *   node tools/visual-dict.mjs detect --pages 2-25 [--debug-dir <dir>] [--json-out <file>]
 *   node tools/visual-dict.mjs render [--stage 1] [--with-meanings]
 *   node tools/visual-dict.mjs build <đường-dẫn-pdf> [--stage 1]
 *   node tools/visual-dict.mjs status
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PY_SCRIPT = path.join(ROOT, 'tools', 'lib', 'visual-dict-render.py');
const OUT_DIR = path.join(ROOT, 'tai-lieu', 'visual-toeic');

/** Chọn Python chạy được pypdf + pillow + numpy: ưu tiên engine/.venv, kế đến uv run. */
function runPython(pyArgs) {
  const venvPy = process.platform === 'win32'
    ? path.join(ROOT, 'engine', '.venv', 'Scripts', 'python.exe')
    : path.join(ROOT, 'engine', '.venv', 'bin', 'python');
  let cmd;
  let args;
  if (fs.existsSync(venvPy)) {
    cmd = venvPy;
    args = [PY_SCRIPT, ...pyArgs];
  } else {
    cmd = 'uv';
    args = ['run', '--with', 'pypdf', '--with', 'pillow', '--with', 'numpy', 'python', PY_SCRIPT, ...pyArgs];
  }
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', encoding: 'utf8' });
  if (r.error) {
    console.error(`Lỗi chạy công cụ Python (${cmd}): ${r.error.message}`);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status || 1);
}

function showStatus() {
  const pagesDir = path.join(OUT_DIR, 'pages');
  const viDir = path.join(OUT_DIR, 'vi');
  const cropsDir = path.join(OUT_DIR, 'crops');
  const dataDir = path.join(OUT_DIR, 'data');
  const countWebp = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.webp')).length : 0);
  const stages = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).filter((f) => /^stage-\d+\.json$/.test(f)).sort() : [];
  const hasCatalog = fs.existsSync(path.join(OUT_DIR, 'catalog.js'));
  console.log(JSON.stringify({
    outDir: OUT_DIR,
    extractedPages: countWebp(pagesDir),
    localizedPages: countWebp(viDir),
    crops: countWebp(cropsDir),
    stageFiles: stages,
    catalogReady: hasCatalog,
  }, null, 2));
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || 'status';
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log('Cách dùng:\n  node tools/visual-dict.mjs extract <pdf> [--force]\n  node tools/visual-dict.mjs detect --pages 2-25 [--debug-dir <dir>] [--json-out <file>]\n  node tools/visual-dict.mjs render [--stage 1] [--with-meanings]\n  node tools/visual-dict.mjs build <pdf> [--stage 1]\n  node tools/visual-dict.mjs status');
    return;
  }
  if (cmd === 'status') { showStatus(); return; }
  if (cmd === 'extract') {
    const pdf = argv[1];
    if (!pdf) { console.error('Thiếu đường dẫn tệp PDF.'); process.exit(1); }
    const rest = argv.slice(2);
    runPython(['extract', '--pdf', pdf, '--out', OUT_DIR, ...rest]);
    return;
  }
  if (cmd === 'detect') {
    runPython(['detect', '--out', OUT_DIR, ...argv.slice(1)]);
    return;
  }
  if (cmd === 'render') {
    runPython(['render', '--out', OUT_DIR, ...argv.slice(1)]);
    return;
  }
  if (cmd === 'build') {
    const pdf = argv[1];
    if (!pdf) { console.error('Thiếu đường dẫn tệp PDF.'); process.exit(1); }
    const rest = argv.slice(2);
    runPython(['extract', '--pdf', pdf, '--out', OUT_DIR]);
    runPython(['render', '--out', OUT_DIR, ...rest]);
    return;
  }
  console.error(`Lệnh không hợp lệ: ${cmd}`);
  process.exit(1);
}

main();
