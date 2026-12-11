/**
 * Hộp thoại và Thùng rác của hệ điều hành, không thư viện (tools/launch.mjs, tools/install.mjs):
 *   alert(msg, { title, kind })                  → hiện thông báo, chờ bấm OK
 *   choose(msg, buttons, { title, def, cancel }) → nhãn nút được bấm, null khi đóng hộp thoại hoặc không hỏi được
 *   trash(dir)                                   → chuyển thư mục vào Thùng rác (khôi phục được); { ok, how, error }
 *
 * Windows: PowerShell + WinForms (nút mang chữ tiếng Việt, cửa sổ luôn ở trên), Thùng rác bằng SHFileOperation với
 *   FOF_ALLOWUNDO | FOF_WANTNUKEWARNING: thư mục quá lớn để vào Thùng rác thì Windows hỏi lại trước khi xoá vĩnh viễn.
 * macOS: osascript -l JavaScript (hộp thoại gốc), Thùng rác bằng NSFileManager trashItemAtURL (không cần quyền điều khiển Finder).
 * Linux: hỏi trên dòng lệnh; Thùng rác bằng `gio trash` nếu có.
 * Chữ (tiêu đề, nội dung, nhãn nút) đi qua biến môi trường, không ghép vào mã lệnh: không phải thoát ký tự, giữ đúng dấu.
 * NHIP_DIALOG_AUTO=<số thứ tự nút, từ 0> (kiểm thử tự động, tools/install-e2e.mjs): không hiện hộp thoại, in câu hỏi rồi chọn nút đó.
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline';

/** Chỗ cắm cho kiểm thử (tools/tests/mac-go-cai-dat.test.mjs): thay spawnSync và hệ điều hành. Chạy thật thì để nguyên. */
export const _seam = { spawn: (...a) => spawnSync(...a), platform: null };
const plat = () => _seam.platform || process.platform;

/** Biến môi trường cho powershell.exe: bỏ PSModulePath (thừa hưởng từ PowerShell 7 thì Windows PowerShell nạp nhầm module của bản 7). */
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

const MAC_TRASH = `
ObjC.import('Foundation');
const env = $.NSProcessInfo.processInfo.environment;
const p = ObjC.unwrap(env.objectForKey('NHIP_TRASH'));
const err = Ref();
const ok = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(p), null, err);
ok ? 'ok' : ('loi ' + (err[0] ? ObjC.unwrap(err[0].localizedDescription) : ''));`;

/**
 * Chuyển một thư mục vào Thùng rác. Chỉ trả ok khi thư mục đã thật sự rời chỗ cũ; mọi trường hợp khác (người dùng huỷ,
 * hệ điều hành không hỗ trợ, lỗi) trả ok: false và KHÔNG xoá gì.
 */
export function trash(dir) {
  if (!fs.existsSync(dir)) return { ok: true, how: 'không có gì để chuyển' };
  let how = '', out = '';
  if (plat() === 'win32') {
    const r = powershell("$ErrorActionPreference = 'Stop'\nAdd-Type -TypeDefinition $env:NHIP_BIN_CS\n[Console]::Out.Write([NhipBin.Bin]::Recycle($env:NHIP_TRASH))", { NHIP_BIN_CS: WIN_RECYCLE_CS, NHIP_TRASH: dir });
    how = 'Thùng rác (Recycle Bin)'; out = `${r.stdout || ''}${r.status !== 0 ? r.stderr || '' : ''}`.trim();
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
