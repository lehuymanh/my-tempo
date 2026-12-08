/**
 * Trình cài của gói Windows (chạy từ "Cai-dat-Nhip.cmd" trong gói đã giải nén, bằng runtime\node.exe kèm gói):
 *   node tools/install.mjs [--target <thư mục>] [--no-shortcuts] [--no-open] [--uninstall] [--xoa-du-lieu]
 *
 * - Cài cho riêng người dùng này, không cần quyền quản trị: mặc định %LOCALAPPDATA%\Programs\Nhip.
 * - Cài bản mới đè bản cũ: chép tệp ứng dụng, KHÔNG BAO GIỜ đụng dữ liệu học và tài liệu lớp (du-lieu/,
 *   content/sessions/, content/_inbox/, tai-lieu/); dựng lại data/content.js từ content/sessions/ của máy đó.
 * - Tệp được chép theo nội dung (không kèm nhãn "tải từ Internet" của tệp zip), như mọi trình cài, để Windows không hỏi
 *   lại mỗi lần mở Nhip.cmd.
 * - Lối tắt "Nhịp TOEIC" trên Desktop và Start Menu (biểu tượng assets\nhip.ico, cửa sổ máy chủ thu nhỏ).
 * - --uninstall: gỡ lối tắt và tệp ứng dụng; giữ dữ liệu học trừ khi thêm --xoa-du-lieu.
 * Không sửa registry, không sửa PATH, không cần mạng.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Dữ liệu của người học trong thư mục cài: không ghi đè, không xoá khi cập nhật. */
export const USER_DATA = ['du-lieu', 'content/sessions', 'content/_inbox', 'tai-lieu'];
const APP_NAME = 'Nhịp TOEIC';

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const k = a.slice(2);
    if (['no-shortcuts', 'no-open', 'uninstall', 'xoa-du-lieu', 'yes'].includes(k)) out[k] = true; else out[k] = argv[++i];
  }
  return out;
}

export function defaultTarget(env = process.env) {
  const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'Programs', 'Nhip');
}

/** Thư mục dữ liệu của TOEIC Grader độc lập trước đây (%LOCALAPPDATA%\toeic-grader). */
export function legacyGraderDir(env = process.env) {
  const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'toeic-grader');
}

/**
 * Chuyển dữ liệu TOEIC Grader cũ sang <target>\du-lieu\noi-viet (ADR-006 Q9).
 * Chỉ sao chép một chiều khi chưa có dữ liệu đích; không xoá hay sửa bản gốc.
 */
export function migrateLegacyGraderData(target, { legacyDir = null, env = process.env } = {}) {
  const src = legacyDir ? path.resolve(legacyDir) : legacyGraderDir(env);
  const dest = path.join(target, 'du-lieu', 'noi-viet');
  if (!fs.existsSync(path.join(src, 'toeic.sqlite3'))) {
    return { migrated: false, reason: 'no-legacy', copied: 0 };
  }
  if (fs.existsSync(path.join(dest, 'toeic.sqlite3'))) {
    return { migrated: false, reason: 'already-exists', copied: 0 };
  }
  let copied = 0;
  const walkAndCopy = (fromDir, toDir) => {
    fs.mkdirSync(toDir, { recursive: true });
    for (const d of fs.readdirSync(fromDir, { withFileTypes: true })) {
      if (d.name === '.tmp' || d.name.endsWith('.tmp')) continue;
      const fromPath = path.join(fromDir, d.name);
      const toPath = path.join(toDir, d.name);
      if (d.isDirectory()) {
        walkAndCopy(fromPath, toPath);
      } else if (d.isFile()) {
        if (fs.existsSync(toPath)) continue;
        fs.mkdirSync(path.dirname(toPath), { recursive: true });
        fs.copyFileSync(fromPath, toPath);
        copied++;
      }
    }
  };
  walkAndCopy(src, dest);
  return { migrated: true, from: src, to: dest, copied };
}

const rel = (p) => p.split(path.sep).join('/');
const isUserData = (r) => USER_DATA.some((d) => r === d || r.startsWith(`${d}/`));

/**
 * Mọi tệp của gói (đường dẫn tương đối, dấu "/"). links: kể cả liên kết tượng trưng, không đi vào chúng. Môi trường Python
 * của Nói & Viết (engine/.venv) trên macOS, Linux có liên kết (bin/python → python3.12, lib64 → lib); bỏ qua chúng thì gỡ
 * cài đặt để sót engine/.venv và không xoá được thư mục cài, kể cả với --xoa-du-lieu.
 */
function listFiles(dir, base = dir, { links = false } = {}) {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...listFiles(p, base, { links }));
    else if (d.isFile() || (links && d.isSymbolicLink())) out.push(rel(path.relative(base, p)));
  }
  return out;
}

/**
 * Chép gói vào target. Tệp trong vùng dữ liệu người học: chỉ chép khi chưa có (README.md giữ chỗ).
 * data/content.js đã có (dựng từ bài của người học) thì giữ, dựng lại sau. Trả { copied, kept }.
 */
export function copyApp(src, target) {
  let copied = 0, kept = 0;
  for (const r of listFiles(src)) {
    const to = path.join(target, ...r.split('/'));
    if ((isUserData(r) || r === 'data/content.js') && fs.existsSync(to)) { kept++; continue; }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // Chép theo nội dung, không kèm luồng dữ liệu phụ (Zone.Identifier) của tệp zip tải về
    fs.writeFileSync(to, fs.readFileSync(path.join(src, ...r.split('/'))));
    copied++;
  }
  return { copied, kept };
}

/** node dùng cho lối tắt và MCP: runtime\node.exe của gói nếu có, không thì node trên PATH. */
export function nodeFor(target) {
  const rt = path.join(target, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
  return fs.existsSync(rt) ? rt : 'node';
}

/** Cấu hình MCP trong thư mục cài (Claude Code, Cursor, VS Code): trỏ tới node kèm gói khi máy không có node trên PATH. */
export function pointMcpToRuntime(target, { onPath = hasNodeOnPath() } = {}) {
  const node = nodeFor(target);
  if (onPath || node === 'node') return 0;
  let n = 0;
  for (const f of ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json']) {
    const file = path.join(target, ...f.split('/'));
    if (!fs.existsSync(file)) continue;
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const key of ['mcpServers', 'servers']) {
      if (j[key] && j[key].nhip && j[key].nhip.command === 'node') { j[key].nhip.command = node; n++; }
    }
    fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n');
  }
  return n;
}

function hasNodeOnPath(env = process.env) {
  const exe = process.platform === 'win32' ? ['node.exe'] : ['node'];
  return String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
    .some((d) => exe.some((e) => { try { return fs.statSync(path.join(d, e)).isFile(); } catch { return false; } }));
}

/** Dựng lại data/content.js trong thư mục cài bằng tools/content.mjs của bản mới. */
function rebuild(target) {
  const r = spawnSync(nodeFor(target), [path.join(target, 'tools', 'content.mjs'), 'build'], { cwd: target, encoding: 'utf8', windowsHide: true, timeout: 120000 });
  return { ok: r.status === 0, text: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

// Lối tắt qua IShellLinkW (Unicode). WScript.Shell ghi đường dẫn bằng bảng mã ANSI: tên tài khoản có dấu
// (C:\Users\Nguyễn Văn A\…) thành "Nguy?n" và lối tắt hỏng.
const SHELL_LINK_CS = String.raw`
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
namespace NhipLink {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class CShellLink {}
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
  interface IShellLinkW {
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder f, int cch, IntPtr fd, uint flags);
    void GetIDList(out IntPtr pidl);
    void SetIDList(IntPtr pidl);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch);
    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch);
    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetHotkey(out short k);
    void SetHotkey(short k);
    void GetShowCmd(out int c);
    void SetShowCmd(int c);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch, out int i);
    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r);
    void Resolve(IntPtr hwnd, uint flags);
    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
  }
  public static class Link {
    public static void Save(string file, string target, string args, string dir, string icon, int show, string desc) {
      var l = (IShellLinkW)new CShellLink();
      l.SetPath(target); l.SetArguments(args); l.SetWorkingDirectory(dir); l.SetIconLocation(icon, 0); l.SetShowCmd(show); l.SetDescription(desc);
      ((IPersistFile)l).Save(file, true);
    }
    public static string[] Read(string file) {
      var l = (IShellLinkW)new CShellLink();
      ((IPersistFile)l).Load(file, 0);
      var t = new StringBuilder(1024); l.GetPath(t, t.Capacity, IntPtr.Zero, 0);
      var a = new StringBuilder(2048); l.GetArguments(a, a.Capacity);
      var w = new StringBuilder(1024); l.GetWorkingDirectory(w, w.Capacity);
      var ic = new StringBuilder(1024); int i; l.GetIconLocation(ic, ic.Capacity, out i);
      int sc; l.GetShowCmd(out sc);
      return new string[] { t.ToString(), a.ToString(), ic.ToString() + "," + i, sc.ToString(), w.ToString() };
    }
  }
}`;

function runLinkScript(body, env) {
  const script = `$ErrorActionPreference = 'Stop'\nAdd-Type -TypeDefinition $env:NHIP_LINK_CS\n[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false\n${body}`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout: 60000, env: { ...process.env, NHIP_LINK_CS: SHELL_LINK_CS, ...env } });
  if (r.status !== 0) throw new Error(psError(r.stderr));
  return String(r.stdout || '');
}

/** Lối tắt Desktop và Start Menu; dirs: thư mục khác (test). Trả danh sách tệp .lnk đã tạo. */
export function makeShortcuts(target, { dirs = null } = {}) {
  try {
    const out = runLinkScript(`
$dirs = if ($env:NHIP_LNK_DIRS) { $env:NHIP_LNK_DIRS -split '\\|' } else { @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) }
$made = @()
foreach ($dir in $dirs) {
  if (-not $dir) { continue }
  $file = Join-Path $dir '${APP_NAME}.lnk'
  [NhipLink.Link]::Save($file, (Join-Path $env:SystemRoot 'System32\\cmd.exe'), ('/c "' + (Join-Path $env:NHIP_TARGET 'Nhip.cmd') + '"'), $env:NHIP_TARGET, (Join-Path $env:NHIP_TARGET 'assets\\nhip.ico'), 7, 'Sổ học TOEIC')
  $made += $file
}
[Console]::Out.Write(($made -join [char]10))`, { NHIP_TARGET: target, NHIP_LNK_DIRS: dirs ? dirs.join('|') : '' });
    return out.split('\n').map((s) => s.trim()).filter(Boolean);
  } catch (e) { throw new Error(`không tạo được lối tắt: ${e.message}`); }
}

/** Đọc lối tắt: [đích, tham số, biểu tượng, kiểu cửa sổ, thư mục làm việc] (test). */
export function readShortcut(file) {
  return runLinkScript("[Console]::Out.Write(([NhipLink.Link]::Read($env:NHIP_LNK)) -join '|')", { NHIP_LNK: file }).split('|');
}

/** Thông báo lỗi của PowerShell (dạng CLIXML "#< CLIXML <Objs>…") thành một dòng chữ. */
function psError(stderr) {
  const t = String(stderr || '');
  const parts = [...t.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => m[1]);
  const text = (parts.length ? parts.join('') : t).replace(/_x000D_/g, '').replace(/_x000A_/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return text.slice(0, 300) || 'PowerShell báo lỗi';
}

// Gỡ lối tắt trên Desktop và Start Menu. NHIP_LNK_DIRS (các thư mục cách nhau bằng |) thay cho hai nơi đó, như makeShortcuts: để
// test chạy trình gỡ thật mà không xoá lối tắt "Nhịp TOEIC" thật của người chạy test.
function removeShortcuts() {
  const script = `
$dirs = if ($env:NHIP_LNK_DIRS) { $env:NHIP_LNK_DIRS -split '\\|' } else { @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) }
foreach ($dir in $dirs) {
  if (-not $dir) { continue }
  $f = Join-Path $dir '${APP_NAME}.lnk'
  if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
}`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 60000 });
}

/** Gỡ tệp ứng dụng (giữ dữ liệu học, trừ khi wipeData). */
export function uninstall(target, { wipeData = false } = {}) {
  let removed = 0;
  // Liên kết tượng trưng: fs.rmSync chỉ xoá chính liên kết, không đụng tới tệp hay thư mục nó trỏ tới
  for (const r of listFiles(target, target, { links: true })) {
    if (!wipeData && isUserData(r)) continue;
    fs.rmSync(path.join(target, ...r.split('/')), { force: true });
    removed++;
  }
  // Xoá thư mục rỗng còn lại
  const prune = (dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) if (d.isDirectory()) prune(path.join(dir, d.name));
    if (dir !== target && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
  };
  prune(target);
  if (!fs.readdirSync(target).length) fs.rmdirSync(target);
  return removed;
}

async function main() {
  const a = args(process.argv.slice(2));
  const target = path.resolve(a.target || defaultTarget());
  if (a.uninstall) {
    if (!fs.existsSync(target)) { console.log(`Không thấy Nhịp ở ${target}.`); return 0; }
    removeShortcuts();
    const n = uninstall(target, { wipeData: !!a['xoa-du-lieu'] });
    console.log(`Đã gỡ Nhịp (${n} tệp)${a['xoa-du-lieu'] ? ', kể cả dữ liệu học.' : `. Dữ liệu học vẫn ở ${path.join(target, 'du-lieu')} (xoá tay nếu không cần nữa).`}`);
    return 0;
  }
  const inPlace = path.resolve(SRC).toLowerCase() === target.toLowerCase();
  console.log(`Cài Nhịp vào ${target}${inPlace ? ' (đang chạy từ chính thư mục này: chỉ tạo lối tắt)' : ''}`);
  const update = !inPlace && fs.existsSync(path.join(target, 'index.html'));
  // Đang mở Nhịp (máy chủ chạy từ thư mục cài) thì runtime\node.exe bị khoá: nhắc đóng trước khi cập nhật
  if (update) {
    try {
      const r = await fetch('http://127.0.0.1:5180/api/health', { signal: AbortSignal.timeout(800) });
      if (r.status === 401 || r.ok) { console.log('▲ Nhịp đang mở. Đóng cửa sổ Nhịp (cửa sổ đen) rồi chạy lại trình cài.'); return 1; }
    } catch { /* không chạy: cập nhật được */ }
  }
  if (!inPlace) {
    fs.mkdirSync(target, { recursive: true });
    const r = copyApp(SRC, target);
    console.log(`  ${update ? 'Cập nhật' : 'Chép'} ${r.copied} tệp${r.kept ? `; giữ nguyên ${r.kept} tệp dữ liệu học và bài học của bạn` : ''}`);
  }
  try {
    const mig = migrateLegacyGraderData(target);
    if (mig.migrated) {
      console.log(`  Đã sao chép dữ liệu Nói & Viết cũ (${mig.copied} tệp) từ ${mig.from} sang ${mig.to} (bản gốc vẫn được giữ nguyên).`);
    }
  } catch (e) { console.log(`  ▲ Chưa sao chép được dữ liệu Nói & Viết cũ: ${e.message}`); }
  const b = rebuild(target);
  console.log(b.ok ? '  Đã dựng lại nội dung lớp (data/content.js)' : `  ▲ Chưa dựng lại được nội dung lớp; giữ bản cũ. Chi tiết:\n${b.text.split('\n').slice(-5).join('\n')}`);
  const m = pointMcpToRuntime(target);
  if (m) console.log(`  Máy chủ MCP cho trợ lý AI dùng Node kèm gói (${m} tệp cấu hình)`);
  if (!a['no-shortcuts'] && process.platform === 'win32') {
    try {
      const made = makeShortcuts(target);
      console.log(`  Lối tắt "${APP_NAME}": ${made.length ? made.join(', ') : 'không tạo được'}`);
    } catch (e) { console.log(`  ▲ ${e.message}`); }
  }
  console.log(`Xong. Mở Nhịp bằng lối tắt "${APP_NAME}" trên Desktop hoặc Start Menu. Dữ liệu học lưu trong ${path.join(target, 'du-lieu')}.`);
  if (!a['no-open'] && process.platform === 'win32') {
    spawnSync('cmd.exe', ['/c', 'start', '', '/min', path.join(target, 'Nhip.cmd')], { cwd: target, windowsHide: true, stdio: 'ignore' });
  }
  return 0;
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(`Lỗi: ${e.message}`); process.exitCode = 1; });
}
