#!/usr/bin/env node
/**
 * CLI cục bộ cho Từ điển Hình ảnh "4800 Visual TOEIC Words" (lưu trong tai-lieu/visual-toeic/, không vào git).
 *   node tools/visual-dict.mjs extract <đường-dẫn-pdf> [--force]
 *   node tools/visual-dict.mjs detect --pages 2-25 [--debug-dir <dir>] [--json-out <file>]
 *   node tools/visual-dict.mjs render [--stage 1] [--with-meanings]
 *   node tools/visual-dict.mjs build <đường-dẫn-pdf> [--stage 1]
 *   node tools/visual-dict.mjs status
 *   node tools/visual-dict.mjs pack [--from <thư-mục-có-catalog.js>] [--out <tệp.zip>] [--book 4800|oxford]   gói dữ liệu sách (cả hai hoặc một sách) thành một tệp .zip
 *   node tools/visual-dict.mjs catalog [--root <thư-mục-visual-toeic>] [--out <tệp>]      dựng lại catalog.js từ data/stage-*.json (Node thuần, không cần Python, không dựng ảnh)
 *   node tools/visual-dict.mjs words-merge --in <thư-mục-lô> [--root <thư-mục>] [--force] [--dry-run]   gộp lô từ (Stage chỉ có từ) thành data/stage-NN.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packVisualDict } from './lib/visual-dict-pack.mjs';
import { writeCatalog, mergeWords, formatReport } from './lib/visual-dict-words.mjs';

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

const mb = (n) => `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;

function runPack(rest) {
  let from = OUT_DIR;
  let out = null;
  let book = null;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--from' && rest[i + 1]) from = rest[++i];
    else if (rest[i] === '--out' && rest[i + 1]) out = rest[++i];
    else if (rest[i] === '--book' && rest[i + 1]) book = rest[++i];
    else { console.error(`Tham số không hợp lệ: ${rest[i]}. Dùng: pack [--from <thư-mục>] [--out <tệp.zip>] [--book 4800|oxford]`); process.exit(1); }
  }
  out = out || path.join(ROOT, '.tmp', book ? `goi-sach-${book}.zip` : 'goi-sach-visual-toeic.zip');
  try {
    const r = packVisualDict({ from, out, book });
    console.log(`Đã gói: ${r.out}${book ? ` (chỉ sách ${book}; nhập vào máy đã có sách kia thì sách kia giữ nguyên)` : ''}`);
    console.log(`Dung lượng: ${mb(r.bytes)} · ${r.files} tệp ảnh · ${r.words} từ · Stage ${r.stages.join(', ')}`);
    if (r.skipped) console.log(`Bỏ qua ${r.skipped} mục không thuộc gói (không phải ảnh .webp/.png/.jpg hoặc tên lạ).`);
    if (r.missing) console.log(`Cảnh báo: ${r.missing} ảnh mà catalog.js nhắc tới không có trong thư mục nguồn.`);
    console.log('Chép tệp này sang máy cài Nhịp, mở Từ điển Hình ảnh → "Nhập gói sách…". Gói chỉ dành cho máy của bạn: đừng đăng lên mạng (bản quyền sách).');
  } catch (e) {
    console.error(`Lỗi: ${e.message}`);
    process.exit(1);
  }
}

/** Đọc cờ dạng --khoá giá-trị / --cờ. */
function parseFlags(rest, spec, usage) {
  const out = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    const k = a.startsWith('--') ? a.slice(2) : null;
    if (k && spec[k] === 'value' && rest[i + 1] !== undefined) out[k] = rest[++i];
    else if (k && spec[k] === 'flag') out[k] = true;
    else { console.error(`Tham số không hợp lệ: ${a}. Dùng: ${usage}`); process.exit(1); }
  }
  return out;
}

function runCatalog(rest) {
  const f = parseFlags(rest, { root: 'value', out: 'value' }, 'catalog [--root <thư-mục>] [--out <tệp>]');
  const root = path.resolve(f.root || OUT_DIR);
  try {
    const r = writeCatalog(root, f.out ? path.resolve(f.out) : null);
    console.log(`Đã dựng: ${r.out}`);
    console.log(`${r.stages} Stage · ${r.pages} trang · ${r.words} từ · ${mb(r.bytes)}`);
  } catch (e) {
    console.error(`Lỗi: ${e.message}`);
    process.exit(1);
  }
}

function runWordsMerge(rest) {
  const usage = 'words-merge --in <thư-mục-lô> [--root <thư-mục>] [--force] [--dry-run]';
  const f = parseFlags(rest, { in: 'value', root: 'value', force: 'flag', 'dry-run': 'flag' }, usage);
  if (!f.in) { console.error(`Thiếu --in. Dùng: ${usage}`); process.exit(1); }
  const root = path.resolve(f.root || OUT_DIR);
  const r = mergeWords({ inDir: path.resolve(f.in), root, force: !!f.force, dryRun: !!f['dry-run'] });
  console.log(formatReport(r, { dryRun: !!f['dry-run'] }));
  if (r.errors.length) process.exit(2);
  if (r.written.length) {
    for (const w of r.written) console.log(`Đã ghi: ${w}`);
    console.log('Tiếp theo: node tools/visual-dict.mjs catalog   (dựng lại catalog.js; trang chỉ có từ hiện ảnh gốc, chưa Việt hoá trên tranh).');
  }
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || 'status';
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log('Cách dùng:\n  node tools/visual-dict.mjs extract <pdf> [--force]\n  node tools/visual-dict.mjs detect --pages 2-25 [--debug-dir <dir>] [--json-out <file>]\n  node tools/visual-dict.mjs render [--stage 1] [--with-meanings]\n  node tools/visual-dict.mjs build <pdf> [--stage 1]\n  node tools/visual-dict.mjs status\n  node tools/visual-dict.mjs pack [--from <thư-mục-có-catalog.js>] [--out <tệp.zip>] [--book 4800|oxford]\n  node tools/visual-dict.mjs catalog [--root <thư-mục>] [--out <tệp>]\n  node tools/visual-dict.mjs words-merge --in <thư-mục-lô> [--root <thư-mục>] [--force] [--dry-run]\n\nLệnh catalog: dựng lại catalog.js từ data/stage-*.json + pages/manifest.json bằng Node thuần (giống bước cuối của render, không dựng ảnh).\n  Mặc định --root tai-lieu/visual-toeic của dự án, --out <root>/catalog.js.\nLệnh words-merge: gộp các tệp lô từ (pAAA-BBB.json) của Stage chỉ có từ (không toạ độ, không ảnh Việt hoá) thành data/stage-NN.json.\n  Điền stage cho trang nội dung từ trang bìa đứng trước, kiểm bắt buộc/chữ Hàn/NFC/trang thiếu; lỗi thì thoát mã 2 và không ghi gì.\n  Không ghi đè stage đã có nếu thiếu --force (stage có toạ độ dựng tay không bao giờ bị ghi đè). --dry-run chỉ kiểm tra.\n\nLệnh pack: gói catalog.js, vi/, crops/, pages/ (không có work/, data/) thành MỘT tệp zip kèm nhip-goi-sach.json.\n  Mặc định --from tai-lieu/visual-toeic của dự án, --out .tmp/goi-sach-visual-toeic.zip (--book: .tmp/goi-sach-<sách>.zip, chỉ một sách; nhập vào máy đã có sách kia thì sách kia giữ nguyên).\n  Chép tệp sang máy cài Nhịp, mở Từ điển Hình ảnh → "Nhập gói sách…" (dữ liệu chỉ ở trên máy, không gửi đi đâu).');
    return;
  }
  if (cmd === 'status') { showStatus(); return; }
  if (cmd === 'pack') { runPack(argv.slice(1)); return; }
  if (cmd === 'catalog') { runCatalog(argv.slice(1)); return; }
  if (cmd === 'words-merge') { runWordsMerge(argv.slice(1)); return; }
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
