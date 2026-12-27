/**
 * Đóng gói Nhịp: `npm run package` → dist/Nhip-<phiên bản>-windows-<x64|arm64>.zip (+ .sha256); `--mac` → dist/Nhip-<phiên bản>-macos.zip.
 * `--setup` → dist/Nhip-Setup-<phiên bản>.exe (+ .sha256): trình cài một tệp (Inno Setup 6, script sinh bởi tools/lib/setup-iss.mjs;
 * `--setup-thu`: bản thử tên "Nhịp TOEIC (thử)", AppId và thư mục riêng; `--iss-only`: chỉ dựng thư mục và script, không gọi ISCC).
 *   node tools/package.mjs [--mac | --setup | --setup-thu] [--iss-only] [--no-runtime] [--out <thư mục>]
 *
 * Gói gồm ứng dụng, công cụ, hướng dẫn cho trợ lý AI, và runtime\node.exe (Node.js, giấy phép MIT, chép từ Node đang chạy
 * lệnh này) để máy người dùng không cần cài gì. Người dùng giải nén rồi nhấp đúp "Cai-dat-Nhip.cmd" (hoặc "Nhip.cmd" để
 * chạy ngay tại chỗ, không cài).
 *
 * RIÊNG TƯ: chỉ chép theo DANH SÁCH CHO PHÉP; dữ liệu học (du-lieu/), bài học (content/sessions/), tệp gửi lên
 * (content/_inbox/), tài liệu lớp (tai-lieu/) không bao giờ vào gói; data/content.js được dựng lại RỖNG. Trong data/ chỉ
 * thêm lõi từ điển data/tu-dien-loi.js kèm NOTICE (nguồn mở, docs/luu-tru/ke-hoach-v3.md §A1). Kiểm tra lần hai trước khi ghi
 * (assertClean): có đường dẫn cấm là dừng.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { writeZip } from './lib/zip.mjs';
import { setupIss, findIscc, SETUP_PS1, VIETNAMESE_ISL } from './lib/setup-iss.mjs';
import { SELF_FILES } from './install.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Tệp và thư mục được đưa vào gói (tính từ gốc dự án). */
export const INCLUDE_FILES = ['.claude/settings.json', 'index.html', 'huong-dan.html', 'README.md', 'CHANGELOG.md', 'AGENTS.md', 'CLAUDE.md', 'package.json', 'Nhip.cmd', 'Cai-dat-Noi-Viet.cmd', '.mcp.json',
  'content/sessions/README.md', 'content/_inbox/README.md', 'tai-lieu/README.md', '.vscode/mcp.json', '.cursor/mcp.json',
  'data/tu-dien-loi.js', 'data/tu-dien-loi.NOTICE.md', 'data/tu-dien-hoc-tap.js', 'data/tu-dien-hoc-tap.NOTICE.md',
  'engine/pyproject.toml', 'engine/uv.lock', 'engine/README.md', 'engine/LICENSES.md', 'engine/config.example.toml'];
// .claude/: chỉ phần harness dùng chung có trong git (settings.json ở INCLUDE_FILES, skill them-bai-hoc). Không lấy cả thư mục:
// trên máy người đóng gói nó còn trạng thái riêng của công cụ AI (autoharness: khoá, hàng đợi, ý định; skill tự học)
export const INCLUDE_DIRS = ['assets', 'css', 'js', 'tools', 'content/schema', 'content/examples', 'docs', '.claude/skills/them-bai-hoc', 'engine/src'];
/** Không bao giờ vào gói, kể cả khi nằm trong thư mục được phép. */
// *.private.json: bộ vàng phiên âm riêng của người học (tools/tests/ipa-gold.test.mjs), không bao giờ vào gói
// .claude/worktrees/: bản sao làm việc của agent (gitignore), có thể chứa bản thử; không bao giờ vào gói
// Chỉ dùng khi phát triển trong kho mã: bài kiểm thử, eval, kịch bản kiểm thử cài đặt và giao diện, bộ dựng khung hình linh vật, bộ tạo linh vật tự động (tools/linh-vat.mjs và tools/linh-vat/; tools/lib/linh-vat-ds.mjs thì CÓ vào gói vì báo thức đọc danh sách). `npm run check` trong bản cài
// tự biết không có bài kiểm thử (tools/check.mjs isInstalled). install.mjs dọn chúng khỏi bản cài cũ khi cập nhật (pruneStale).
const DEV_ONLY = [/^tools\/(tests|evals)\//, /^tools\/test\.mjs$/, /^tools\/[^/]*(-e2e|ui-smoke)\.(mjs|py)$/, /^tools\/linh-vat-khung\.py$/, /^tools\/linh-vat(?:\.mjs|\/)/];
// docs/: chỉ tài liệu mà AGENTS.md, docs/agent/, README.md, huong-dan.html dẫn tới; báo cáo, nghiên cứu, kế hoạch cũ ở lại kho mã
const DOCS_KEEP = /^docs\/(agent\/|mau\/|ADR-[^/]+\.md$|khoa-hoc-hoc-tap\.md$|ke-hoach\.md$|nghien-cuu-phu-de-whisper\.md$)/;
const EXCLUDE = [/^docs\/thu-nghiem\//, /^\.claude\/launch\.json$/, /^\.claude\/worktrees\//, /(^|\/)settings\.local\.json$/, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/i, /(^|\/)~\$/, /\.tmp$/, /\.private\.json$/, /(^|\/)__pycache__\//, /\.py[co]$/, /^engine\/\.venv\//, /^engine\/\.(?:pytest|ruff)_cache\//];
/** Đường dẫn cấm (dữ liệu và tài liệu riêng của người học). Chỉ README.md giữ chỗ được phép. */
const FORBIDDEN = [/^du-lieu\//, /^\.git\//, /^\.tmp\//, /^dist\//, /^node_modules\//, /^engine\/\.venv\//, /^data\/(?!(content\.js|tu-dien-loi\.js|tu-dien-loi\.NOTICE\.md|tu-dien-hoc-tap\.js|tu-dien-hoc-tap\.NOTICE\.md)$)/];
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
  return [...names].filter((n) => ![...EXCLUDE, ...DEV_ONLY].some((re) => re.test(n)) && (!n.startsWith('docs/') || DOCS_KEEP.test(n))).sort();
}

/** data/content.js rỗng (0 buổi): gói không mang bài học của máy đóng gói. */
function emptyContent(version) {
  const content = { version: 1, hash: 'goi-rong', generatedAt: '', sessions: [] };
  return `/* TỰ SINH bởi tools/content.mjs — KHÔNG SỬA TAY. Nguồn: content/sessions/. Chạy: npm run build */\n`
    + `/* Gói Nhịp ${version}: chưa có bài học; trình cài dựng lại từ content/sessions/ của máy người dùng. */\n`
    + `window.TA_CONTENT = ${JSON.stringify(content, null, 1)};\n`;
}

const CRLF = (s) => s.replace(/\r?\n/g, '\r\n');
// Cai-dat-Nhip.cmd: chỉ ASCII, CRLF (cmd.exe đọc theo bảng mã OEM). Cài xong thì cửa sổ tự đóng và Nhịp tự mở (không còn
// "bấm phím bất kỳ"); lỗi thì dừng lại để người học đọc. Không có runtime\node.exe (gói --no-runtime, bản git clone) và máy
// không có Node.js đủ mới (>= 22.13, có node:sqlite): tự tải Node.js 24 LTS từ nodejs.org (tools\tai-node.ps1, kiểm SHA-256).
// Dùng nhãn và goto thay cho khối ( ) lồng nhau: dòng `node -e "…"` có ngoặc trong chuỗi, để ngoài khối cho chắc.
// "node" trên PATH có thể là node.cmd, node.bat (tệp bọc của nvm, trình quản lý phiên bản): .cmd gọi .cmd mà thiếu call thì không
// quay lại, tệp cài dừng im lặng sau lệnh đó (lỗi CAI-5). Nên gọi node trên PATH bằng call; runtime\node.exe gọi thẳng như cũ
// (call nhân đôi dấu ^ trong tham số).
export const INSTALL_CMD = CRLF(`@echo off
rem Cai Nhip vao may cho rieng nguoi dung nay, khong can quyen quan tri. Nhap dup de chay.
rem Xong thi cua so tu dong va Nhip tu mo. Loi thi cua so dung lai de ban doc.
chcp 65001 >nul
cd /d "%~dp0"
if not exist "tools\\install.mjs" goto chua_giai_nen
set "NODE="
if exist "runtime\\node.exe" set "NODE=runtime\\node.exe"
if defined NODE goto co_node
rem Node.js tren may co the la tep boc node.cmd hay node.bat, vi du cua nvm: goi bang call de chay tiep cac dong sau
call node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" >nul 2>nul
if not errorlevel 1 set "NODE=node"
if defined NODE goto co_node
echo Chua co Node.js: dang tai Node.js 24 LTS tu nodejs.org, kiem ma SHA-256...
rem Bo PSModulePath: mo tu cua so PowerShell 7 thi bien nay tro sang module cua ban 7, Windows PowerShell nap nham
set "PSModulePath="
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\\tai-node.ps1"
if exist "runtime\\node.exe" set "NODE=runtime\\node.exe"
if defined NODE goto co_node
echo Khong tai duoc Node.js. Kiem tra ket noi mang roi chay lai, hoac cai Node.js 24 LTS tu https://nodejs.org
pause
exit /b 1
:co_node
set "GOI="
if "%NODE%"=="node" set "GOI=call"
%GOI% "%NODE%" tools\\install.mjs %*
if errorlevel 1 goto loi
exit /b 0
:loi
echo.
echo Cai dat chua xong: xem thong bao o tren.
pause
exit /b 1
:chua_giai_nen
echo Khong thay tools\\install.mjs. Hay giai nen ca tep zip: chuot phai vao tep zip, chon Extract All, roi nhap dup Cai-dat-Nhip.cmd trong thu muc vua giai nen.
pause
exit /b 1
`);
// Go-cai-dat-Nhip.cmd nằm trong thư mục cài mà bước gỡ lại xoá cả thư mục đó, kể cả chính tệp này. cmd.exe đọc tệp .cmd từng
// dòng một lúc đang chạy, nên tệp bị xoá giữa chừng báo "The batch file cannot be found" và bỏ các dòng còn lại (pause): cửa sổ
// tắt trước khi người học kịp đọc kết quả. Cách chuẩn: chạy hai giai đoạn. Tệp gốc chép chính nó sang thư mục tạm rồi chạy bản
// sao (không dùng call nên tệp gốc dừng hẳn); bản sao gỡ, dọn tệp tạm, rồi tự xoá. Câu hỏi giữ hay gỡ sạch dữ liệu học là hộp
// thoại của install.mjs (--hoi, tools/lib/dialog.mjs, có nút Huỷ), nên tệp này chép kèm các mô-đun install.mjs nạp (SELF_FILES:
// lib\dialog.mjs, lib\ps.mjs, lib\cookie.mjs). Kết quả hiện trong
// hộp thoại; chỉ khi lỗi cửa sổ mới dừng ở pause. Mục "Nhịp TOEIC" trong Cài đặt → Ứng dụng chạy chính tệp này (UninstallString;
// QuietUninstallString thêm --yes). Chỉ ASCII (không dấu tiếng Việt trong .cmd), CRLF; trong dòng rem không dùng % & | < > ^ ( )
// vì cmd vẫn đọc chúng (tools/tests/package.test.mjs kiểm). Tham số --yes: gỡ, giữ dữ liệu học, không hỏi (chạy tự động). Không
// chạy được trên Linux: test cấu trúc chạy ở mọi nơi, còn test chạy tệp thật (cmd.exe, --yes) chỉ chạy trên Windows.
export const UNINSTALL_CMD = CRLF(`@echo off
rem Go Nhip khoi may. Hop thoai hoi: go va giu du lieu hoc, go sach voi du lieu hoc vao Thung rac, hoac huy.
rem
rem Tep nay nam trong thu muc cai dat ma buoc go lai xoa ca thu muc do, ke ca chinh tep nay. cmd.exe doc tep .cmd tung dong
rem mot luc dang chay, nen tep bi xoa giua chung se bao The batch file cannot be found va bo qua cac dong con lai, ke ca
rem pause: cua so tat truoc khi nguoi hoc kip doc ket qua. Vi vay tep chay hai giai doan.
rem   Giai doan 1, tu thu muc cai dat: chep node.exe, tools\\install.mjs, cac tep tools\\lib no nap va chinh tep nay sang thu muc
rem     tam TEMP, roi chay ban sao kem thu muc cai dat. Khong dung call, nen tep goc dung han o do. Tham so --yes: go, giu
rem     du lieu hoc, khong hoi, dung khi chay tu dong, vi du kiem tra tren GitHub Actions.
rem   Giai doan 2, ban sao trong TEMP, tham so 1 la --ban-sao, 2 la thu muc cai dat, 3 la node, 4 la --hoi hoac --yes: go,
rem     don tep tam, loi thi cho bam phim, roi tu xoa. Ban sao khong nam trong thu muc cai dat nen thu muc do xoa duoc.
chcp 65001 >nul
if /i "%~1"=="--ban-sao" goto ban_sao

rem ---------- Giai doan 1: chay tu thu muc cai dat ----------
rem Hop thoai do install.mjs hien o giai doan 2 va co nut Huy: huy thi chua go gi
set "MODE=--hoi"
if /i "%~1"=="--yes" set "MODE=--yes"
rem node.exe dang chay thi khong tu xoa duoc, install.mjs cung bi xoa luc go: chay ban sao cua chung trong thu muc tam
set "NODE=node"
if exist "%~dp0runtime\\node.exe" (
  copy /y "%~dp0runtime\\node.exe" "%TEMP%\\nhip-go-cai-dat-node.exe" >nul
  if errorlevel 1 (
    echo Khong chep duoc sang thu muc tam. Chua go gi ca.
    pause
    exit /b 1
  )
  set "NODE=%TEMP%\\nhip-go-cai-dat-node.exe"
)
if not exist "%TEMP%\\nhip-go-cai-dat\\lib" mkdir "%TEMP%\\nhip-go-cai-dat\\lib"
copy /y "%~dp0tools\\install.mjs" "%TEMP%\\nhip-go-cai-dat\\install.mjs" >nul
if errorlevel 1 (
  echo Khong chep duoc sang thu muc tam. Chua go gi ca.
  pause
  exit /b 1
)
${SELF_FILES.filter((f) => f.startsWith('tools/lib/')).map((f) => { const n = f.slice('tools/lib/'.length); return `copy /y "%~dp0tools\\lib\\${n}" "%TEMP%\\nhip-go-cai-dat\\lib\\${n}" >nul
if errorlevel 1 (
  echo Khong chep duoc sang thu muc tam. Chua go gi ca.
  pause
  exit /b 1
)
`; }).join('')}rem Chep chinh tep nay sang thu muc tam roi chay ban sao, truyen thu muc cai dat, node va cach hoi
copy /y "%~f0" "%TEMP%\\Go-cai-dat-Nhip-tam.cmd" >nul
if errorlevel 1 (
  echo Khong chep duoc sang thu muc tam. Chua go gi ca.
  pause
  exit /b 1
)
"%TEMP%\\Go-cai-dat-Nhip-tam.cmd" --ban-sao "%~dp0." "%NODE%" %MODE%
exit /b

rem ---------- Giai doan 2: ban sao trong thu muc tam ----------
:ban_sao
rem Roi khoi thu muc cai dat: thu muc dang la thu muc hien tai cua mot tien trinh thi khong xoa duoc
cd /d "%TEMP%"
rem Node.js tren may co the la tep boc node.cmd: goi bang call de quay lai day don tep tam
set "GOI="
if /i "%~3"=="node" set "GOI=call"
%GOI% "%~3" "%TEMP%\\nhip-go-cai-dat\\install.mjs" --target "%~2" --uninstall %4
set "RC=%ERRORLEVEL%"
rmdir /s /q "%TEMP%\\nhip-go-cai-dat" >nul 2>nul
if /i not "%~3"=="node" del "%~3" >nul 2>nul
if not "%RC%"=="0" echo Go chua xong: xem thong bao o tren.
if not "%RC%"=="0" pause
rem Tu xoa ban sao nay. Dong sau bo ngu canh tep .cmd truoc nen del khong gay loi The batch file cannot be found
(goto) 2>nul & del "%~f0"
`);

// macOS: tệp .command (bash) mở được bằng nhấp đúp hoặc `bash <tệp>` trong Terminal (cách này không vướng Gatekeeper, quyền
// thực thi). Phần việc nằm trong tools/mac/*.sh của kho (có test); gói chỉ thêm tệp gọi chúng, quyền 0755 trong zip.
export const MAC_INSTALL = `#!/bin/bash
# Cài Nhịp trên macOS. Cách nhanh nhất: mở Terminal, gõ "bash " (có dấu cách), kéo tệp này vào cửa sổ Terminal, nhấn Enter.
# Tự tải Node.js (nodejs.org, kiểm mã SHA-256), cài vào ~/Nhip, tạo ứng dụng "Nhịp TOEIC" trong Launchpad, mở Nhịp.
exec /bin/bash "$(cd "$(dirname "$0")" && pwd)/tools/mac/cai-dat.sh" "$@"
`;
export const MAC_NOI_VIET = `#!/bin/bash
# Cài bộ máy Nói & Viết trên macOS (uv + Python 3.12): mở Terminal, gõ "bash " rồi kéo tệp này vào, nhấn Enter.
exec /bin/bash "$(cd "$(dirname "$0")" && pwd)/tools/mac/cai-noi-viet.sh" "$@"
`;
export const MAC_UNINSTALL = `#!/bin/bash
# Gỡ Nhịp khỏi máy (macOS), như ứng dụng "Gỡ cài đặt Nhịp TOEIC": hộp thoại hỏi giữ dữ liệu học, gỡ sạch (dữ liệu học vào
# Thùng rác) hay huỷ.
D="$(cd "$(dirname "$0")" && pwd)"
N="$D/runtime/node"
# runtime/node tải về có thể không chạy được (macOS cũ, tệp hỏng): chỉ dùng khi chạy được, không thì node trên máy
if [ ! -x "$N" ] || ! "$N" -e 0 >/dev/null 2>&1; then N="$(command -v node || true)"; fi
if [ -z "$N" ]; then
  echo "Không thấy Node.js chạy được để gỡ. Cài Node.js từ https://nodejs.org rồi chạy lại, hoặc dùng ứng dụng Gỡ cài đặt Nhịp TOEIC trong ~/Applications."
  exit 1
fi
# Rời thư mục cài đặt trước khi gỡ để tiến trình không giữ thư mục đang xoá làm cwd
cd /tmp || true
exec "$N" "$D/tools/install.mjs" --target "$D" --uninstall --hoi "$@"
`;
/** Tệp chỉ dành cho Windows, không vào gói macOS. */
const WINDOWS_ONLY = ['Nhip.cmd', 'Cai-dat-Noi-Viet.cmd', 'tools/tai-node.ps1'];
/** Tệp chỉ dành cho macOS, không vào gói Windows. */
const MAC_ONLY = /^tools\/mac\//;

/** Ngày của commit hiện tại (không có git thì bỏ trống): gói không mang giờ đóng gói, để đóng lại ra đúng tệp cũ. */
function sourceDate(root) {
  const r = spawnSync('git', ['log', '-1', '--format=%cs'], { cwd: root, encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : '';
}

function versionText({ version, arch, withRuntime, files, date, os }) {
  if (os === 'setup') {
    return `Nhịp, sổ học TOEIC ${version} (Windows ${arch}, trình cài một tệp)${date ? `
Mã nguồn ngày ${date}` : ''}
Kèm Node.js ${process.version} (runtime\\node.exe, giấy phép trong runtime\\LICENSE).
Số tệp: ${files}

Cài: nhấp đúp Nhip-Setup-${version}.exe (cài vào %LOCALAPPDATA%\\Programs\\Nhip, không cần quyền quản trị).
Mở: bấm lối tắt "Nhịp TOEIC" ở Start Menu hoặc trên Desktop. Đóng mọi trang Nhịp thì Nhịp tự tắt sau ít phút.
Cập nhật: chạy trình cài của bản mới; dữ liệu học, bài học và tài liệu lớp được giữ nguyên.
Nói & Viết (tuỳ chọn): đánh dấu ô "Cài thêm Nói & Viết" ở bước cuối của trình cài, hoặc nhấp đúp "Cai-dat-Noi-Viet.cmd" trong thư mục cài.
Gỡ: Cài đặt → Ứng dụng → Nhịp TOEIC → Gỡ cài đặt; chọn giữ dữ liệu học hay gỡ sạch (dữ liệu học vào Thùng rác).
Windows có thể hỏi "Windows protected your PC" vì trình cài chưa có chữ ký số: bấm "More info" → "Run anyway".
Hướng dẫn đầy đủ: huong-dan.html
`;
  }
  if (os === 'macos') {
    return `Nhịp, sổ học TOEIC ${version} (macOS)${date ? `
Mã nguồn ngày ${date}` : ''}
Không kèm Node.js: trình cài tự tải Node.js 24 LTS từ nodejs.org (kiểm mã SHA-256).
Số tệp: ${files}

Cài: mở Terminal, gõ "bash " (có dấu cách), kéo tệp Cai-dat-Nhip.command vào cửa sổ Terminal, nhấn Enter.
  Gói giải nén bằng Archive Utility mang dấu "tải từ Internet" và không có chữ ký, nên nhấp đúp có thể bị macOS chặn. Hai cách mở:
  1. Cài đặt hệ thống → Quyền riêng tư & Bảo mật → kéo xuống bấm "Vẫn mở" (Open Anyway) cho Cai-dat-Nhip.command, hoặc
  2. Trong Terminal gõ: xattr -dr com.apple.quarantine <thư mục Nhip đã giải nén> rồi nhấp đúp lại (hoặc: bash Cai-dat-Nhip.command).
  Cần macOS 13.5 trở lên (Node.js 24); thư mục nằm trong Downloads mà Terminal hỏi quyền thì bấm Cho phép.
  Cài vào ~/Nhip, tạo ứng dụng "Nhịp TOEIC" (mở) và "Gỡ cài đặt Nhịp TOEIC" (gỡ) trong ~/Applications, có trong Launchpad.
Mở: bấm "Nhịp TOEIC". Đóng mọi trang Nhịp thì Nhịp tự tắt sau ít phút.
Cập nhật: giải nén bản mới, cài lại như trên; dữ liệu học và bài học được giữ nguyên.
Nói & Viết (tuỳ chọn): trong Terminal chạy: bash ~/Nhip/Cai-dat-Noi-Viet.command
Gỡ: bấm "Gỡ cài đặt Nhịp TOEIC", chọn giữ dữ liệu học hay gỡ sạch (dữ liệu học vào Thùng rác).
Hướng dẫn đầy đủ: huong-dan.html
`;
  }
  return `Nhịp, sổ học TOEIC ${version} (Windows ${arch})${date ? `
Mã nguồn ngày ${date}` : ''}
${withRuntime ? `Kèm Node.js ${process.version} (runtime\\node.exe, giấy phép trong runtime\\LICENSE).` : 'Không kèm Node.js: trình cài tự tải Node.js 24 LTS từ nodejs.org khi máy chưa có.'}
Số tệp: ${files}

Cài: nhấp đúp "Cai-dat-Nhip.cmd" (cài vào %LOCALAPPDATA%\\Programs\\Nhip, tạo lối tắt "Nhịp TOEIC"). Xong thì Nhịp tự mở.
Mở: bấm lối tắt "Nhịp TOEIC" trên Desktop hoặc Start Menu. Đóng mọi trang Nhịp thì Nhịp tự tắt sau ít phút.
Chạy ngay không cài: nhấp đúp "Nhip.cmd".
Cập nhật: giải nén bản mới, chạy "Cai-dat-Nhip.cmd"; dữ liệu học và bài học được giữ nguyên.
Nói & Viết (tuỳ chọn): nhấp đúp "Cai-dat-Noi-Viet.cmd" (tự cài uv & Python 3.12), rồi bấm "Kiểm tra lại" trong mục Nói & Viết.
Gỡ: Cài đặt → Ứng dụng → Nhịp TOEIC → Gỡ cài đặt; chọn giữ dữ liệu học hay gỡ sạch (dữ liệu học vào Thùng rác).
Windows có thể hỏi "Windows protected your PC" vì gói không có chữ ký số: bấm "More info" → "Run anyway".
Hướng dẫn đầy đủ: huong-dan.html
`;
}

/**
 * Đóng gói. os: 'windows' (mặc định; kèm runtime\node.exe trừ khi withRuntime: false) hoặc 'macos' (không kèm Node.js: trình
 * cài tự tải; tệp .command và tools/mac/*.sh mang quyền thực thi trong zip).
 */
function packageEntries({ root, withRuntime, nodeExe, os }) {
  const mac = os === 'macos', setup = os === 'setup';
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = pkg.version || '0.0.0';
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const names = collect(root).filter((n) => (mac ? !WINDOWS_ONLY.includes(n) : !MAC_ONLY.test(n)));
  const entries = names.map((n) => ({ name: `Nhip/${n}`, file: path.join(root, ...n.split('/')), ...(MAC_ONLY.test(n) && /\.sh$/.test(n) ? { mode: 0o755 } : {}) }));
  entries.push({ name: 'Nhip/data/content.js', data: emptyContent(version) });
  if (mac) {
    entries.push({ name: 'Nhip/Cai-dat-Nhip.command', data: MAC_INSTALL, mode: 0o755 });
    entries.push({ name: 'Nhip/Cai-dat-Noi-Viet.command', data: MAC_NOI_VIET, mode: 0o755 });
    entries.push({ name: 'Nhip/Go-cai-dat-Nhip.command', data: MAC_UNINSTALL, mode: 0o755 });
  } else if (!setup) {
    // Trình cài một tệp có cách cài, gỡ riêng (Inno Setup, unins000.exe): không kèm hai tệp .cmd của gói zip
    entries.push({ name: 'Nhip/Cai-dat-Nhip.cmd', data: INSTALL_CMD });
    entries.push({ name: 'Nhip/Go-cai-dat-Nhip.cmd', data: UNINSTALL_CMD });
  }
  const runtime = !mac && (withRuntime || setup);
  if (runtime) {
    if (!fs.existsSync(nodeExe)) throw new Error(`không thấy node.exe: ${nodeExe}`);
    entries.push({ name: `Nhip/runtime/${path.basename(nodeExe)}`, file: nodeExe });
    const lic = path.join(path.dirname(nodeExe), 'LICENSE');
    entries.push(fs.existsSync(lic) ? { name: 'Nhip/runtime/LICENSE', file: lic }
      : { name: 'Nhip/runtime/LICENSE', data: 'Node.js is licensed under the MIT license: https://github.com/nodejs/node/blob/main/LICENSE\n' });
  }
  entries.push({ name: 'Nhip/PHIEN-BAN.txt', data: versionText({ version, arch, withRuntime: runtime, files: entries.length + 1, date: sourceDate(root), os }) });
  assertClean(entries.map((e) => e.name.replace(/^Nhip\//, '')));
  return { entries, version, arch, runtime };
}

export function buildPackage({ root = ROOT, out = path.join(root, 'dist'), withRuntime = true, nodeExe = process.execPath, log = console.log, os = 'windows' } = {}) {
  const mac = os === 'macos';
  const { entries, version, arch, runtime } = packageEntries({ root, withRuntime, nodeExe, os });
  fs.mkdirSync(out, { recursive: true });
  const zip = path.join(out, mac ? `Nhip-${version}-macos.zip` : `Nhip-${version}-windows-${arch}${runtime ? '' : '-khong-node'}.zip`);
  const t0 = Date.now();
  // tools/lib/zip.mjs: ngày giờ cố định trong zip, nên cùng mã nguồn và cùng node.exe cho ra cùng tệp (kiểm được bằng SHA-256)
  const buf = writeZip(entries.map((e) => ({ name: e.name, data: e.data !== undefined ? Buffer.from(e.data) : fs.readFileSync(e.file), mode: e.mode })));
  fs.writeFileSync(zip, buf);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  fs.writeFileSync(`${zip}.sha256`, `${sha}  ${path.basename(zip)}\n`);
  log(`✔ ${path.relative(root, zip)} · ${entries.length} tệp · ${(buf.length / 1048576).toFixed(1)} MB · ${Math.round((Date.now() - t0) / 1000)} giây`);
  log(`  SHA-256 ${sha}`);
  return { zip, sha, entries: entries.length, bytes: buf.length, names: entries.map((e) => e.name) };
}

/** Ghi tệp văn bản UTF-8 có BOM (Inno Setup chỉ đọc .iss, .isl Unicode khi có BOM). */
const writeBom = (f, text) => fs.writeFileSync(f, `﻿${text.replace(/\r?\n/g, '\r\n')}`, 'utf8');

/**
 * Trình cài một tệp (Windows): dựng cây tệp của bản cài trong <work>/stage/Nhip (cùng danh sách cho phép với gói zip, không có
 * Cai-dat-Nhip.cmd, Go-cai-dat-Nhip.cmd), ghi <work>/nhip-setup.iss + Vietnamese.isl, rồi gọi ISCC → <out>/Nhip-Setup-<bản>.exe
 * (+ .sha256). test: bản thử (tools/lib/setup-iss.mjs). issOnly: không gọi ISCC (máy không có Inno Setup, test). Trả
 * { iss, stage, exe, sha, names }.
 */
export function buildSetup({ root = ROOT, out = path.join(root, 'dist'), work = path.join(root, '.tmp', 'setup'), nodeExe = process.execPath, log = console.log, test = false, issOnly = false } = {}) {
  const { entries, version, arch } = packageEntries({ root, withRuntime: true, nodeExe, os: 'setup' });
  const stageRoot = path.join(work, 'stage');
  fs.rmSync(work, { recursive: true, force: true });
  for (const e of entries) {
    const to = path.join(stageRoot, ...e.name.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (e.data !== undefined) fs.writeFileSync(to, e.data); else fs.copyFileSync(e.file, to);
  }
  const stage = path.join(stageRoot, 'Nhip');
  const isl = path.join(work, 'Vietnamese.isl');
  writeBom(isl, fs.readFileSync(path.join(root, path.relative(ROOT, VIETNAMESE_ISL)), 'utf8'));
  const iss = path.join(work, test ? 'nhip-setup-thu.iss' : 'nhip-setup.iss');
  fs.mkdirSync(out, { recursive: true });
  writeBom(iss, setupIss({ version, arch, stage, out: path.resolve(out), isl, icon: path.join(stage, 'assets', 'nhip.ico'),
    ps1: fs.readFileSync(path.join(root, path.relative(ROOT, SETUP_PS1)), 'utf8'), test }));
  const names = entries.map((e) => e.name);
  if (issOnly) { log(`✔ ${path.relative(root, iss)} · ${entries.length} tệp trong ${path.relative(root, stage)}`); return { iss, stage, names }; }
  const iscc = findIscc();
  if (!iscc) throw new Error('chưa có Inno Setup 6 (ISCC.exe). Cài: winget install JRSoftware.InnoSetup, rồi chạy lại');
  const t0 = Date.now();
  const r = spawnSync(iscc, ['/Q', iss], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`ISCC báo lỗi (mã ${r.status}):\n${`${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-15).join('\n')}`);
  const exe = path.join(out, `Nhip-Setup-${version}${arch === 'x64' ? '' : `-${arch}`}${test ? '-thu' : ''}.exe`);
  const buf = fs.readFileSync(exe);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  fs.writeFileSync(`${exe}.sha256`, `${sha}  ${path.basename(exe)}\n`);
  log(`✔ ${path.relative(root, exe)} · ${entries.length} tệp · ${(buf.length / 1048576).toFixed(1)} MB · ${Math.round((Date.now() - t0) / 1000)} giây`);
  log(`  SHA-256 ${sha}`);
  return { iss, stage, exe, sha, names };
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  const argv = process.argv.slice(2);
  const outIdx = argv.indexOf('--out');
  const out = outIdx >= 0 ? path.resolve(argv[outIdx + 1]) : undefined;
  try {
    if (argv.includes('--setup') || argv.includes('--setup-thu')) buildSetup({ out, test: argv.includes('--setup-thu'), issOnly: argv.includes('--iss-only') });
    else buildPackage({ withRuntime: !argv.includes('--no-runtime'), out, os: argv.includes('--mac') ? 'macos' : 'windows' });
  } catch (e) {
    console.error(`✖ ${e.message}`);
    process.exitCode = 1;
  }
}
