/**
 * Hộp thoại và Thùng rác của hệ điều hành, không thư viện (tools/launch.mjs, tools/install.mjs):
 *   alert(msg, { title, kind })                  → hiện thông báo, chờ bấm OK
 *   choose(msg, buttons, { title, def, cancel }) → nhãn nút được bấm, null khi đóng hộp thoại hoặc không hỏi được
 *   trash(dir)                                   → chuyển thư mục vào Thùng rác (khôi phục được); { ok, how, error }
 *
 * Windows: PowerShell + WinForms (nút mang chữ tiếng Việt, cửa sổ luôn ở trên), Thùng rác bằng SHFileOperation với
 *   FOF_ALLOWUNDO | FOF_WANTNUKEWARNING. Windows vẫn có thể XOÁ VĨNH VIỄN mà báo thành công (mục lớn hơn sức chứa Thùng rác,
 *   ổ NukeOnDelete, đường dẫn quá dài), nên trash() kiểm trước (recycleVerdict: không an toàn thì không đụng gì, unsafe: true)
 *   và kiểm sau (mục phải thật sự nằm trong Thùng rác, không thì nuked: true).
 * macOS: osascript -l JavaScript (hộp thoại gốc), Thùng rác bằng NSFileManager trashItemAtURL (không cần quyền điều khiển Finder).
 * Linux: hỏi trên dòng lệnh; Thùng rác bằng `gio trash` nếu có.
 * Chữ (tiêu đề, nội dung, nhãn nút) đi qua biến môi trường, không ghép vào mã lệnh: không phải thoát ký tự, giữ đúng dấu.
 * NHIP_DIALOG_AUTO=<số thứ tự nút, từ 0> (kiểm thử tự động, tools/install-e2e.mjs): không hiện hộp thoại, in câu hỏi rồi chọn nút đó.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline';

/** Chỗ cắm cho kiểm thử (tools/tests/mac-go-cai-dat.test.mjs): thay spawnSync và hệ điều hành. Chạy thật thì để nguyên. */
export const _seam = { spawn: (...a) => spawnSync(...a), platform: null };
const plat = () => _seam.platform || process.platform;

/** Biến môi trường cho powershell.exe: bỏ PSModulePath (giữ nội bộ vì dialog.mjs được chép độc lập cùng install.mjs, không kèm win.mjs). */
const psEnv = (extra = {}) => Object.fromEntries(Object.entries({ ...process.env, ...extra }).filter(([k]) => k.toLowerCase() !== 'psmodulepath'));
function powershell(script, env, timeout = 24 * 3600 * 1000) {
  return _seam.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout, env: psEnv(env) });
}

function jxa(script, env, timeout = 24 * 3600 * 1000) {
  return _seam.spawn('osascript', ['-l', 'JavaScript', '-e', script], { encoding: 'utf8', timeout, env: { ...process.env, ...env } });
}

const WIN_FORM = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$labels = @($env:NHIP_BUTTONS -split [char]31)
$global:choice = -1
$f = New-Object System.Windows.Forms.Form
$f.Text = $env:NHIP_TITLE
$f.StartPosition = 'CenterScreen'
$f.FormBorderStyle = 'FixedDialog'
$f.MaximizeBox = $false
$f.MinimizeBox = $false
$f.TopMost = $true
$f.ShowInTaskbar = $true
$f.AutoSize = $true
$f.AutoSizeMode = 'GrowAndShrink'
$f.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$f.Padding = New-Object System.Windows.Forms.Padding(12)
$ico = $env:NHIP_ICON
if ($ico -and (Test-Path -LiteralPath $ico)) { try { $f.Icon = New-Object System.Drawing.Icon($ico) } catch { } }
$t = New-Object System.Windows.Forms.TableLayoutPanel
$t.AutoSize = $true
$t.ColumnCount = 1
$l = New-Object System.Windows.Forms.Label
$l.Text = $env:NHIP_MSG
$l.AutoSize = $true
$l.MaximumSize = New-Object System.Drawing.Size(560, 0)
$l.Margin = New-Object System.Windows.Forms.Padding(4, 4, 4, 16)
[void]$t.Controls.Add($l)
$p = New-Object System.Windows.Forms.FlowLayoutPanel
$p.AutoSize = $true
$p.FlowDirection = 'LeftToRight'
$p.Anchor = 'Right'
for ($i = 0; $i -lt $labels.Length; $i++) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $labels[$i]
  $b.AutoSize = $true
  $b.Padding = New-Object System.Windows.Forms.Padding(8, 2, 8, 2)
  $b.Tag = $i
  $b.Add_Click({ $global:choice = [int]$this.Tag; $f.Close() })
  [void]$p.Controls.Add($b)
  if ([string]$i -eq $env:NHIP_DEFAULT) { $f.AcceptButton = $b }
  if ([string]$i -eq $env:NHIP_CANCEL) { $f.CancelButton = $b }
}
[void]$t.Controls.Add($p)
[void]$f.Controls.Add($t)
$f.Add_Shown({ $f.Activate(); if ($f.AcceptButton) { $f.AcceptButton.Focus() } })
[void]$f.ShowDialog()
[Console]::Out.Write([string]$global:choice)`;

const MAC_DIALOG = `
ObjC.import('Foundation');
const env = $.NSProcessInfo.processInfo.environment;
const get = (k) => { const v = env.objectForKey(k); return v ? ObjC.unwrap(v) : ''; };
const app = Application.currentApplication();
app.includeStandardAdditions = true;
const buttons = JSON.parse(get('NHIP_BUTTONS_JSON'));
const opts = { withTitle: get('NHIP_TITLE'), buttons: buttons, withIcon: get('NHIP_MAC_ICON') || 'note' };
if (get('NHIP_DEFAULT') !== '') opts.defaultButton = buttons[Number(get('NHIP_DEFAULT'))];
if (get('NHIP_CANCEL') !== '') opts.cancelButton = buttons[Number(get('NHIP_CANCEL'))];
let out = '';
try { app.activate(); out = String(buttons.indexOf(app.displayDialog(get('NHIP_MSG'), opts).buttonReturned)); } catch (e) { out = '-1'; }
out;`;

/** Hỏi trên dòng lệnh (Linux, hoặc khi không hiện được hộp thoại): in các lựa chọn, đọc số. Không có bàn phím: chọn mặc định. */
async function askConsole(msg, buttons, def) {
  if (!process.stdin.isTTY) return def ?? -1;
  console.log(`\n${msg}`);
  buttons.forEach((b, i) => console.log(`  ${i + 1}. ${b}${i === def ? ' (mặc định)' : ''}`));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = await new Promise((r) => rl.question('Chọn số rồi Enter: ', r));
  rl.close();
  const n = Number(String(ans).trim()) - 1;
  return Number.isInteger(n) && n >= 0 && n < buttons.length ? n : (def ?? -1);
}

/**
 * Hỏi người dùng. Trả nhãn nút được bấm; null khi đóng hộp thoại (Esc, nút X) mà không có nút Huỷ, hoặc không hỏi được.
 * def, cancel: số thứ tự nút mặc định (Enter) và nút huỷ (Esc, nút X). timeoutMs > 0 (Windows): quá hạn thì tự đóng hộp thoại,
 * không để tiến trình gọi chờ mãi (trình mở báo lỗi lúc không ai ngồi trước máy).
 */
export async function choose(msg, buttons, { title = 'Nhịp TOEIC', def = 0, cancel = null, icon = '', macIcon = 'caution', timeoutMs = 0 } = {}) {
  const auto = process.env.NHIP_DIALOG_AUTO;
  if (auto !== undefined && auto !== '') {
    const i = Number(auto);
    console.log(`[hộp thoại tự trả lời] ${msg.replace(/\s+/g, ' ')} → ${buttons[i] ?? '(đóng)'}`);
    return buttons[i] ?? null;
  }
  let idx = -1;
  const env = { NHIP_TITLE: title, NHIP_MSG: msg, NHIP_DEFAULT: def == null ? '' : String(def), NHIP_CANCEL: cancel == null ? '' : String(cancel) };
  if (plat() === 'win32') {
    const r = powershell(WIN_FORM, { ...env, NHIP_BUTTONS: buttons.join('\u001f'), NHIP_ICON: icon }, timeoutMs || undefined);
    // Quá hạn (spawnSync: status null, signal/ETIMEDOUT): trả mặc định, không chuyển sang hỏi trên dòng lệnh (chờ mãi trên TTY)
    const timedOut = r.status === null && (r.error?.code === 'ETIMEDOUT' || !!r.signal);
    idx = r.status === 0 ? Number(String(r.stdout).trim()) : timedOut ? (def ?? -1) : await askConsole(msg, buttons, def);
  } else if (plat() === 'darwin') {
    const r = jxa(MAC_DIALOG, { ...env, NHIP_BUTTONS_JSON: JSON.stringify(buttons), NHIP_MAC_ICON: macIcon }, timeoutMs || undefined);
    // Như Windows: quá hạn thì trả mặc định, không hỏi trên dòng lệnh (chờ mãi khi không ai ngồi trước máy)
    const timedOut = r.status === null && (r.error?.code === 'ETIMEDOUT' || !!r.signal);
    idx = r.status === 0 ? Number(String(r.stdout).trim()) : timedOut ? (def ?? -1) : await askConsole(msg, buttons, def);
  } else {
    idx = await askConsole(msg, buttons, def);
  }
  if (!Number.isInteger(idx) || idx < 0 || idx >= buttons.length) return cancel == null ? null : buttons[cancel];
  return buttons[idx];
}

/** Thông báo một nút OK. kind: 'info' | 'error' (biểu tượng). Luôn in ra dòng lệnh; tự trả lời (kiểm thử) thì không hiện hộp thoại. */
export async function alert(msg, { title = 'Nhịp TOEIC', kind = 'info', icon = '', timeoutMs = 0 } = {}) {
  console.log(msg);
  if (process.env.NHIP_DIALOG_AUTO !== undefined && process.env.NHIP_DIALOG_AUTO !== '') return;
  if (plat() === 'win32' || plat() === 'darwin') await choose(msg, ['OK'], { title, def: 0, cancel: 0, icon, macIcon: kind === 'error' ? 'stop' : 'note', timeoutMs });
}

const WIN_RECYCLE_CS = String.raw`
using System;
using System.Runtime.InteropServices;
namespace NhipBin {
  public static class Bin {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SHFILEOPSTRUCT { public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags; public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref SHFILEOPSTRUCT op);
    // FO_DELETE = 3; FOF_NOCONFIRMATION 0x10 (đã hỏi trong hộp thoại của Nhịp) | FOF_ALLOWUNDO 0x40 (vào Thùng rác)
    // | FOF_WANTNUKEWARNING 0x4000 (không vào được Thùng rác thì Windows hỏi trước khi xoá vĩnh viễn)
    public static string Recycle(string path) {
      var op = new SHFILEOPSTRUCT();
      op.wFunc = 3; op.pFrom = path + "\0\0"; op.fFlags = (ushort)(0x10 | 0x40 | 0x4000);
      int r = SHFileOperation(ref op);
      if (op.fAnyOperationsAborted) return "huy";
      return r == 0 ? "ok" : ("loi " + r);
    }
  }
}`;

// Sức chứa Thùng rác của ổ chứa NHIP_TRASH (byte), NukeOnDelete, SID: như Get-BinLimit của tools/setup/nhip-setup.ps1
const WIN_BIN_INFO_PS = String.raw`
$ErrorActionPreference = 'Stop'
$cap = [int64]0; $nuke = $false
try {
  $root = [IO.Path]::GetPathRoot($env:NHIP_TRASH)
  $vol = @(Get-CimInstance Win32_Volume | Where-Object { $_.Name -eq $root })[0]
  if ($vol) {
    $guid = ([regex]::Match([string]$vol.DeviceID, '\{[0-9a-fA-F-]+\}')).Value
    $key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$guid"
    $set = $false
    if ($guid -and (Test-Path -LiteralPath $key)) {
      $p = Get-ItemProperty -LiteralPath $key
      if ($p.NukeOnDelete -eq 1) { $nuke = $true; $set = $true }
      elseif ($p.MaxCapacity) { $cap = [int64]$p.MaxCapacity * 1MB; $set = $true }
    }
    if (-not $set) { $cap = [int64]([double]$vol.Capacity * 0.05) }
  }
} catch { }
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
[Console]::Out.Write((@{ capacity = $cap; nuke = $nuke; sid = $sid } | ConvertTo-Json -Compress))`;

// Chuyển vào Thùng rác rồi kiểm mục có thật trong đó (Shell: thư mục đặc biệt 10): khớp tên, nơi xoá và giờ xoá
const WIN_RECYCLE_PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition $env:NHIP_BIN_CS
$path = $env:NHIP_TRASH
$leaf = [IO.Path]::GetFileName($path.TrimEnd('\'))
$parent = [IO.Path]::GetDirectoryName($path.TrimEnd('\'))
$start = Get-Date
$res = [NhipBin.Bin]::Recycle($path)
if ($res -ne 'ok') { [Console]::Out.Write($res); exit 0 }
$found = 0
if (-not [IO.Directory]::Exists($path)) {
  try {
    $bin = (New-Object -ComObject Shell.Application).NameSpace(10)
    foreach ($i in $bin.Items()) {
      if ($i.Name -ne $leaf) { continue }
      $df = [string]$i.ExtendedProperty('System.Recycle.DeletedFrom')
      if ($df -and $df.TrimEnd('\') -ne $parent.TrimEnd('\')) { continue }
      $dd = $i.ExtendedProperty('System.Recycle.DateDeleted')
      if ($dd -and [math]::Abs((([datetime]$dd) - $start).TotalHours) -gt 26) { continue }
      $found = 1; break
    }
  } catch { }
}
[Console]::Out.Write("ok|$found")`;

const MAC_TRASH = `
ObjC.import('Foundation');
const env = $.NSProcessInfo.processInfo.environment;
const p = ObjC.unwrap(env.objectForKey('NHIP_TRASH'));
const err = Ref();
const ok = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(p), null, err);
ok ? 'ok' : ('loi ' + (err[0] ? ObjC.unwrap(err[0].localizedDescription) : ''));`;

/**
 * Quyết định thuần (kiểm thử được trên mọi hệ điều hành): thư mục này vào Thùng rác Windows được không, hay Windows sẽ xoá
 * vĩnh viễn? size: byte; capacity: sức chứa Thùng rác của ổ (0: không có/không biết); nuke: ổ đặt "xoá thẳng";
 * longestRel: độ dài đường dẫn tương đối dài nhất bên trong; dirLen: độ dài đường dẫn thư mục; binBase: độ dài
 * `<ổ>\$Recycle.Bin\<SID>\$Rxxxxxx`. Trả { ok, reason } (reason là tiếng Việt khi không an toàn).
 */
export function recycleVerdict({ size = 0, capacity = 0, nuke = false, longestRel = 0, dirLen = 0, binBase = 0 } = {}) {
  if (nuke || !(capacity > 0)) return { ok: false, reason: 'ổ đĩa này không có Thùng rác (Windows xoá thẳng), nên không chuyển vào được' };
  if (dirLen + 1 + longestRel >= 248 || binBase + 1 + longestRel >= 248) return { ok: false, reason: 'có đường dẫn quá dài để vào Thùng rác' };
  if (size >= capacity * 0.9) return { ok: false, reason: `dữ liệu (${Math.round(size / 1048576)} MB) lớn hơn sức chứa Thùng rác (${Math.round(capacity / 1048576)} MB)` };
  return { ok: true, reason: '' };
}

/** Đo thư mục (không đi theo liên kết): { size, longestRel }. */
function measureDir(dir) {
  let size = 0, longestRel = 0;
  const walk = (d, relLen) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rl = (relLen ? relLen + 1 : 0) + e.name.length;
      if (rl > longestRel) longestRel = rl;
      if (e.isDirectory()) walk(path.join(d, e.name), rl);
      else if (e.isFile()) { try { size += fs.statSync(path.join(d, e.name)).size; } catch { /* bỏ qua */ } }
    }
  };
  walk(dir, 0);
  return { size, longestRel };
}

/** Kiểm trước khi chuyển vào Thùng rác Windows. Không hỏi được thông tin thì coi là không an toàn. */
function winPrecheck(dir) {
  let info = null;
  try {
    const r = powershell(WIN_BIN_INFO_PS, { NHIP_TRASH: dir }, 120 * 1000);
    info = JSON.parse(String(r.stdout || '').trim());
  } catch { /* xuống dưới */ }
  if (!info || typeof info !== 'object') return { ok: false, reason: 'không xác định được sức chứa Thùng rác của ổ đĩa' };
  let m;
  try { m = measureDir(dir); } catch (e) { return { ok: false, reason: `không đo được dữ liệu: ${e.message}` }; }
  const root = path.parse(path.resolve(dir)).root;
  const binBase = root.length + '$Recycle.Bin\\'.length + String(info.sid || '').length + 1 + 8 + 4;
  return recycleVerdict({ size: m.size, capacity: Number(info.capacity) || 0, nuke: !!info.nuke, longestRel: m.longestRel, dirLen: dir.length, binBase });
}

/**
 * Chuyển một thư mục vào Thùng rác. Chỉ trả ok khi thư mục đã thật sự rời chỗ cũ; mọi trường hợp khác (người dùng huỷ,
 * hệ điều hành không hỗ trợ, lỗi) trả ok: false và KHÔNG xoá gì.
 */
export function trash(dir) {
  if (!fs.existsSync(dir)) return { ok: true, how: 'không có gì để chuyển' };
  let how = '', out = '';
  if (plat() === 'win32') {
    how = 'Thùng rác (Recycle Bin)';
    // Tên đầy đủ (không phải 8.3 như C:\Users\OMNIBO~1, %~dp0 của tệp .cmd có thể cho dạng này): Thùng rác ghi nơi xoá bằng
    // tên đầy đủ, so với tên ngắn thì kiểm sau tưởng mục không có trong Thùng rác (báo nhầm "có thể đã xoá vĩnh viễn")
    try { dir = fs.realpathSync.native(dir); } catch { /* giữ nguyên */ }
    const pre = winPrecheck(dir);
    if (!pre.ok) return { ok: false, how, unsafe: true, error: pre.reason };
    const r = powershell(WIN_RECYCLE_PS, { NHIP_BIN_CS: WIN_RECYCLE_CS, NHIP_TRASH: dir });
    out = `${r.stdout || ''}${r.status !== 0 ? r.stderr || '' : ''}`.trim();
    // "ok|1": đã vào Thùng rác; "ok|0": Windows báo xong nhưng không thấy mục trong Thùng rác
    const m = /^ok\|([01])$/.exec(out);
    if (m) {
      if (fs.existsSync(dir)) return { ok: false, how, error: 'không chuyển được' };
      if (m[1] === '0') return { ok: false, how, nuked: true, error: 'Windows báo xong nhưng không thấy trong Thùng rác: có thể đã bị xoá vĩnh viễn' };
      return { ok: true, how };
    }
  } else if (plat() === 'darwin') {
    const r = jxa(MAC_TRASH, { NHIP_TRASH: dir }, 10 * 60 * 1000);
    how = 'Thùng rác (Trash)'; out = `${r.stdout || ''}${r.status !== 0 ? r.stderr || '' : ''}`.trim();
  } else {
    const r = _seam.spawn('gio', ['trash', dir], { encoding: 'utf8' });
    how = 'Thùng rác (gio trash)'; out = r.error ? `loi ${r.error.message}` : r.status === 0 ? 'ok' : `loi ${r.stderr}`;
  }
  if (out === 'huy') return { ok: false, how, error: 'bạn đã huỷ' };
  if (out !== 'ok' || fs.existsSync(dir)) return { ok: false, how, error: out.replace(/^loi\s*/, '') || 'không chuyển được' };
  return { ok: true, how };
}
