/**
 * Đóng gói Nhịp cho người dùng Windows: `npm run package` → dist/Nhip-<phiên bản>-windows-<x64|arm64>.zip (+ .sha256).
 *   node tools/package.mjs [--no-runtime] [--out <thư mục>]
 *
 * Gói gồm ứng dụng, công cụ, hướng dẫn cho trợ lý AI, và runtime\node.exe (Node.js, giấy phép MIT, chép từ Node đang chạy
 * lệnh này) để máy người dùng không cần cài gì. Người dùng giải nén rồi nhấp đúp "Cai-dat-Nhip.cmd" (hoặc "Nhip.cmd" để
 * chạy ngay tại chỗ, không cài).
 *
 * RIÊNG TƯ: chỉ chép theo DANH SÁCH CHO PHÉP; dữ liệu học (du-lieu/), bài học (content/sessions/), tệp gửi lên
 * (content/_inbox/), tài liệu lớp (tai-lieu/) không bao giờ vào gói; data/content.js được dựng lại RỖNG. Trong data/ chỉ
 * thêm lõi từ điển data/tu-dien-loi.js kèm NOTICE (nguồn mở, docs/ke-hoach-v3.md §A1). Kiểm tra lần hai trước khi ghi
 * (assertClean): có đường dẫn cấm là dừng.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { writeZip } from './lib/zip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Tệp và thư mục được đưa vào gói (tính từ gốc dự án). */
export const INCLUDE_FILES = ['index.html', 'huong-dan.html', 'README.md', 'CHANGELOG.md', 'AGENTS.md', 'CLAUDE.md', 'package.json', 'Nhip.cmd', 'Cai-dat-Noi-Viet.cmd', '.mcp.json',
  'content/sessions/README.md', 'content/_inbox/README.md', 'tai-lieu/README.md', '.vscode/mcp.json', '.cursor/mcp.json',
  'data/tu-dien-loi.js', 'data/tu-dien-loi.NOTICE.md',
  'engine/pyproject.toml', 'engine/uv.lock', 'engine/README.md', 'engine/LICENSES.md', 'engine/config.example.toml'];
export const INCLUDE_DIRS = ['assets', 'css', 'js', 'tools', 'content/schema', 'content/examples', 'docs', '.claude', 'engine/src'];
/** Không bao giờ vào gói, kể cả khi nằm trong thư mục được phép. */
// *.private.json: bộ vàng phiên âm riêng của người học (tools/tests/ipa-gold.test.mjs), không bao giờ vào gói
// .claude/worktrees/: bản sao làm việc của agent (gitignore), có thể chứa bản thử; không bao giờ vào gói
const EXCLUDE = [/^docs\/thu-nghiem\//, /^\.claude\/launch\.json$/, /^\.claude\/worktrees\//, /(^|\/)settings\.local\.json$/, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i, /(^|\/)~\$/, /\.tmp$/, /\.private\.json$/, /(^|\/)__pycache__\//, /\.py[co]$/, /^engine\/\.venv\//, /^engine\/\.(?:pytest|ruff)_cache\//];
/** Đường dẫn cấm (dữ liệu và tài liệu riêng của người học). Chỉ README.md giữ chỗ được phép. */
const FORBIDDEN = [/^du-lieu\//, /^\.git\//, /^\.tmp\//, /^dist\//, /^node_modules\//, /^engine\/\.venv\//, /^data\/(?!(content\.js|tu-dien-loi\.js|tu-dien-loi\.NOTICE\.md)$)/];
const PRIVATE_DIRS = ['content/sessions/', 'content/_inbox/', 'tai-lieu/'];

/** Mọi đường dẫn trong gói phải sạch: không dữ liệu học, không tài liệu lớp. Ném lỗi nếu có. */
export function assertClean(names) {
  const bad = names.filter((n) => FORBIDDEN.some((re) => re.test(n))
    || PRIVATE_DIRS.some((d) => n.startsWith(d) && n !== `${d}README.md`)
    || /(^|\/)settings\.local\.json$/.test(n));
  if (bad.length) throw new Error(`gói có tệp riêng tư, dừng: ${bad.slice(0, 5).join(', ')}`);
  return true;
}

function walk(dir, base) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...walk(p, base));
    else if (d.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

/** Danh sách tệp nguồn của gói (tên trong zip → tệp trên đĩa). */
export function collect(root = ROOT) {
  const names = new Set();
  for (const f of INCLUDE_FILES) if (fs.existsSync(path.join(root, f))) names.add(f);
  for (const d of INCLUDE_DIRS) for (const n of walk(path.join(root, ...d.split('/')), root)) names.add(n);
  return [...names].filter((n) => !EXCLUDE.some((re) => re.test(n))).sort();
}

/** data/content.js rỗng (0 buổi): gói không mang bài học của máy đóng gói. */
function emptyContent(version) {
  const content = { version: 1, hash: 'goi-rong', generatedAt: '', sessions: [] };
  return `/* TỰ SINH bởi tools/content.mjs — KHÔNG SỬA TAY. Nguồn: content/sessions/. Chạy: npm run build */\n`
    + `/* Gói Nhịp ${version}: chưa có bài học; trình cài dựng lại từ content/sessions/ của máy người dùng. */\n`
    + `window.TA_CONTENT = ${JSON.stringify(content, null, 1)};\n`;
}

const CRLF = (s) => s.replace(/\r?\n/g, '\r\n');
export const INSTALL_CMD = CRLF(`@echo off
rem Cai Nhip vao may (cho rieng nguoi dung nay, khong can quyen quan tri). Nhap dup de chay.
chcp 65001 >nul
cd /d "%~dp0"
if not exist "runtime\\node.exe" (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Goi nay khong kem Node.js. Cai Node.js 24 LTS tu https://nodejs.org roi chay lai.
    pause
    exit /b 1
  )
  node tools\\install.mjs %*
) else (
  "runtime\\node.exe" tools\\install.mjs %*
)
echo.
pause
`);
// Go-cai-dat-Nhip.cmd nằm trong thư mục cài mà bước gỡ lại xoá cả thư mục đó, kể cả chính tệp này. cmd.exe đọc tệp .cmd từng
// dòng một lúc đang chạy, nên tệp bị xoá giữa chừng báo "The batch file cannot be found" và bỏ các dòng còn lại (pause): cửa sổ
// tắt trước khi người học kịp đọc kết quả. Cách chuẩn: chạy hai giai đoạn. Tệp gốc chép chính nó sang thư mục tạm rồi chạy bản
// sao (không dùng call nên tệp gốc dừng hẳn); bản sao gỡ, hiện kết quả, pause, rồi tự xoá. Chỉ ASCII (không dấu tiếng Việt trong
// .cmd), CRLF; trong dòng rem không dùng % & | < > ^ ( ) vì cmd vẫn đọc chúng (tools/tests/package.test.mjs kiểm). Tham số --yes
// bỏ qua câu hỏi xác nhận (chạy tự động); nhấp đúp không tham số thì vẫn hỏi. Không chạy được trên Linux: test cấu trúc chạy ở
// mọi nơi, còn test chạy tệp thật (cmd.exe, --yes) chỉ chạy trên Windows, như GitHub Actions (.github/workflows/dong-goi-windows.yml).
export const UNINSTALL_CMD = CRLF(`@echo off
rem Go Nhip khoi may. Du lieu hoc, thu muc du-lieu, duoc giu lai.
rem
rem Tep nay nam trong thu muc cai dat ma buoc go lai xoa ca thu muc do, ke ca chinh tep nay. cmd.exe doc tep .cmd tung dong
rem mot luc dang chay, nen tep bi xoa giua chung se bao The batch file cannot be found va bo qua cac dong con lai, ke ca
rem pause: cua so tat truoc khi nguoi hoc kip doc ket qua. Vi vay tep chay hai giai doan.
rem   Giai doan 1, nhap dup, khong co tham so: hoi xac nhan, chep node.exe, tools\\install.mjs va chinh tep nay sang thu muc
rem     tam TEMP, roi chay ban sao kem thu muc cai dat. Khong dung call, nen tep goc dung han o do. Tham so --yes bo qua
rem     cau hoi xac nhan, dung khi chay tu dong, vi du kiem tra tren GitHub Actions.
rem   Giai doan 2, ban sao trong TEMP, tham so 1 la --ban-sao, 2 la thu muc cai dat, 3 la node: go, hien ket qua, cho bam
rem     phim, roi tu xoa. Ban sao khong nam trong thu muc cai dat nen thu muc do xoa duoc.
chcp 65001 >nul
if /i "%~1"=="--ban-sao" goto ban_sao

rem ---------- Giai doan 1: chay tu thu muc cai dat ----------
echo Go Nhip? Du lieu hoc trong thu muc du-lieu duoc giu lai.
rem Chi hoi khi nhap dup, khong co tham so --yes. Tra loi N thi thoat, chua chep gi
if /i not "%~1"=="--yes" (
  choice /c YN /m "Tiep tuc"
  if errorlevel 2 exit /b 0
)
rem node.exe dang chay thi khong tu xoa duoc, install.mjs cung bi xoa luc go: chay ban sao cua ca hai trong thu muc tam
set "NODE=node"
if exist "%~dp0runtime\\node.exe" (
  copy /y "%~dp0runtime\\node.exe" "%TEMP%\\nhip-go-cai-dat-node.exe" >nul
  set "NODE=%TEMP%\\nhip-go-cai-dat-node.exe"
)
copy /y "%~dp0tools\\install.mjs" "%TEMP%\\nhip-go-cai-dat.mjs" >nul
rem Chep chinh tep nay sang thu muc tam roi chay ban sao, truyen thu muc cai dat va node
copy /y "%~f0" "%TEMP%\\Go-cai-dat-Nhip-tam.cmd" >nul
if errorlevel 1 (
  echo Khong chep duoc sang thu muc tam. Chua go gi ca.
  pause
  exit /b 1
)
"%TEMP%\\Go-cai-dat-Nhip-tam.cmd" --ban-sao "%~dp0." "%NODE%"
exit /b

rem ---------- Giai doan 2: ban sao trong thu muc tam ----------
:ban_sao
rem Roi khoi thu muc cai dat: thu muc dang la thu muc hien tai cua mot tien trinh thi khong xoa duoc
cd /d "%TEMP%"
"%~3" "%TEMP%\\nhip-go-cai-dat.mjs" --target "%~2" --uninstall
if errorlevel 1 echo Go chua xong: xem thong bao o tren, dong cac cua so Nhip roi chay lai.
del "%TEMP%\\nhip-go-cai-dat.mjs" >nul 2>nul
if /i not "%~3"=="node" del "%~3" >nul 2>nul
echo.
pause
rem Tu xoa ban sao nay. Dong sau bo ngu canh tep .cmd truoc nen del khong gay loi The batch file cannot be found
(goto) 2>nul & del "%~f0"
`);

/** Ngày của commit hiện tại (không có git thì bỏ trống): gói không mang giờ đóng gói, để đóng lại ra đúng tệp cũ. */
function sourceDate(root) {
  const r = spawnSync('git', ['log', '-1', '--format=%cs'], { cwd: root, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : '';
}

function versionText({ version, arch, withRuntime, files, date }) {
  return `Nhịp, sổ học TOEIC ${version} (Windows ${arch})${date ? `
Mã nguồn ngày ${date}` : ''}
${withRuntime ? `Kèm Node.js ${process.version} (runtime\\node.exe, giấy phép trong runtime\\LICENSE).` : 'Không kèm Node.js: cần cài Node.js 24 LTS.'}
Số tệp: ${files}

Cài: nhấp đúp "Cai-dat-Nhip.cmd" (cài vào %LOCALAPPDATA%\\Programs\\Nhip, tạo lối tắt "Nhịp TOEIC").
Chạy ngay không cài: nhấp đúp "Nhip.cmd".
Cập nhật: giải nén bản mới, chạy "Cai-dat-Nhip.cmd"; dữ liệu học và bài học được giữ nguyên.
Nói & Viết (tuỳ chọn): nhấp đúp "Cai-dat-Noi-Viet.cmd" (tự cài uv & Python 3.12), rồi bấm "Kiểm tra lại" trong mục Nói & Viết.
Windows có thể hỏi "Windows protected your PC" vì gói không có chữ ký số: bấm "More info" → "Run anyway".
Hướng dẫn đầy đủ: huong-dan.html
`;
}

export function buildPackage({ root = ROOT, out = path.join(root, 'dist'), withRuntime = true, nodeExe = process.execPath, log = console.log } = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = pkg.version || '0.0.0';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const names = collect(root);
  const entries = names.map((n) => ({ name: `Nhip/${n}`, file: path.join(root, ...n.split('/')) }));
  entries.push({ name: 'Nhip/data/content.js', data: emptyContent(version) });
  entries.push({ name: 'Nhip/Cai-dat-Nhip.cmd', data: INSTALL_CMD });
  entries.push({ name: 'Nhip/Go-cai-dat-Nhip.cmd', data: UNINSTALL_CMD });
  if (withRuntime) {
    if (!fs.existsSync(nodeExe)) throw new Error(`không thấy node.exe: ${nodeExe}`);
    entries.push({ name: `Nhip/runtime/${path.basename(nodeExe)}`, file: nodeExe });
    const lic = path.join(path.dirname(nodeExe), 'LICENSE');
    entries.push(fs.existsSync(lic) ? { name: 'Nhip/runtime/LICENSE', file: lic }
      : { name: 'Nhip/runtime/LICENSE', data: 'Node.js is licensed under the MIT license: https://github.com/nodejs/node/blob/main/LICENSE\n' });
  }
  entries.push({ name: 'Nhip/PHIEN-BAN.txt', data: versionText({ version, arch, withRuntime, files: entries.length + 1, date: sourceDate(root) }) });
  assertClean(entries.map((e) => e.name.replace(/^Nhip\//, '')));
  fs.mkdirSync(out, { recursive: true });
  const zip = path.join(out, `Nhip-${version}-windows-${arch}${withRuntime ? '' : '-khong-node'}.zip`);
  const t0 = Date.now();
  // tools/lib/zip.mjs: ngày giờ cố định trong zip, nên cùng mã nguồn và cùng node.exe cho ra cùng tệp (kiểm được bằng SHA-256)
  const buf = writeZip(entries.map((e) => ({ name: e.name, data: e.data !== undefined ? Buffer.from(e.data) : fs.readFileSync(e.file) })));
  fs.writeFileSync(zip, buf);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  fs.writeFileSync(`${zip}.sha256`, `${sha}  ${path.basename(zip)}\n`);
  log(`✔ ${path.relative(root, zip)} · ${entries.length} tệp · ${(buf.length / 1048576).toFixed(1)} MB · ${Math.round((Date.now() - t0) / 1000)} giây`);
  log(`  SHA-256 ${sha}`);
  return { zip, sha, entries: entries.length, bytes: buf.length, names: entries.map((e) => e.name) };
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  const argv = process.argv.slice(2);
  const outIdx = argv.indexOf('--out');
  try {
    buildPackage({ withRuntime: !argv.includes('--no-runtime'), out: outIdx >= 0 ? path.resolve(argv[outIdx + 1]) : undefined });
  } catch (e) {
    console.error(`✖ ${e.message}`);
    process.exitCode = 1;
  }
}
