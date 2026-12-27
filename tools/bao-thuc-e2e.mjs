#!/usr/bin/env node
/**
 * Kiểm thử đầu-cuối Báo thức học trên Windows THẬT (máy của GitHub: windows-2022, windows-2025, windows-11-arm). Không chạy trong
 * `npm run check` (tên tệp có "-e2e": tools/package.mjs không đóng gói, kiểm thử thường bỏ qua). Máy khác Windows: thoát mã 2.
 *
 *   node tools/bao-thuc-e2e.mjs [--ra <thư mục ảnh và nhật ký>] [--chap-nhan]
 *
 * Việc làm (mỗi bước in một dòng "BUOC <tên> ok|LOI <ms> <chi tiết>", cuối cùng một dòng "KETQUA {json}"; mã thoát 0 khi mọi bước
 * bắt buộc đạt; thư mục --ra (mặc định .tmp/bao-thuc-e2e) chứa ảnh chụp, nhật ký của báo thức và kết quả, để tải lên làm artifact):
 *   1. thông tin máy (Windows, PowerShell, màn hình, vùng làm việc, quyền);
 *   2. dựng cửa sổ "đang gõ dở" (một ô nhập, ghi lại chữ nhận được và mỗi lần mất tiêu điểm) và đưa lên trước;
 *   3. đặt lịch Windows tên riêng (tiền tố NHIP_TIEN_TO_BAO_THUC), đọc lại, chạy lịch ngay;
 *   4. thấy cửa sổ đúng tiêu đề; trên cùng; đúng góc phải dưới vùng làm việc; gõ 40 phím trong lúc cửa sổ hiện: ô đang gõ nhận đủ,
 *      không mất tiêu điểm lần nào; Windows bật hiệu ứng thì khung hình đổi; chụp dáng reo (giao diện sáng);
 *   5. bấm bằng UI Automation: Tắt nhạc, "10 phút nữa" → dáng báo lại, cửa sổ biến mất (không để trên màn hình lúc chờ), tiến trình báo
 *      thức còn sống; giết tiến trình báo thức → script cửa sổ tự thoát (Node chết thì cửa sổ đóng);
 *   6. lượt thử, giao diện tối: dáng reo tối, hết nhạc (60 giây) → bóng lời thu lại, linh vật ngủ, rê chuột → bóng lời hiện lại,
 *      bấm "Học ngay" → linh vật ăn mừng, chữ "Đang mở Nhịp…", nhật ký ghi "hoc", cửa sổ Nhịp mở;
 *   7. lượt thử lúc Windows tắt hiệu ứng (linh vật đứng yên), bấm ✕ ("Hôm nay thôi") → "Ừ, mai gọi lại", đóng, nhật ký ghi "thoi";
 *   8. gỡ lịch: lịch tên riêng không còn, không còn tiến trình báo thức hay cửa sổ.
 * Máy CI dùng thư mục dữ liệu mặc định (du-lieu/ của bản kiểm ra): CHỈ chạy khi có biến CI hoặc cờ --chap-nhan, và từ chối nếu thấy
 * du-lieu/nhip.db (dữ liệu học thật). Tài khoản của máy CI là quản trị viên: bước đặt lịch ghi rõ có phải quản trị viên không; phần
 * "tài khoản thường tự đặt được lịch cho mình" cần một tài khoản thường thật, không kiểm được ở đây.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startPs, runPs } from './lib/ps.mjs';
import { cmdLine, NHIP_WINDOW } from './lib/alarm-window.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
class StopE2e extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const TASK_PREFIX_E2E = 'Nhip TOEIC bao thuc e2e';

// ---------- Trình điều khiển PowerShell (một tiến trình sống suốt bài kiểm, ASCII hết) ----------
// stdin: mỗi dòng JSON {"id": n, "c": "<lệnh>", ...}; stdout: "r:<id>:<base64 UTF-8 của JSON kết quả>".
export const DRIVER_PS = String.raw`
$ErrorActionPreference = 'Stop'
function Say([string]$s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
function B64([string]$s) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class E {
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowLongW(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")] static extern bool SpiGet(uint a, uint n, out int v, uint f);
  [DllImport("user32.dll", EntryPoint = "SystemParametersInfoW")] static extern bool SpiSet(uint a, uint n, IntPtr v, uint f);
  // Cai dat "Animation effects" cua Windows (SPI_GET/SETCLIENTAREAANIMATION)
  public static bool AnimGet() { int v; SpiGet(0x1042, 0, out v, 0); return v != 0; }
  public static void AnimSet(bool on) { SpiSet(0x1043, 0, on ? new IntPtr(1) : IntPtr.Zero, 2); }
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  public static void Click(int x, int y) { SetCursorPos(x, y); mouse_event(2, 0, 0, 0, UIntPtr.Zero); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int l, t, r, b; }
  delegate bool EnumCb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumCb cb, IntPtr l);
  public static string Text(IntPtr h) { StringBuilder sb = new StringBuilder(300); GetWindowTextW(h, sb, 300); return sb.ToString(); }
  public static IntPtr Find(string part) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (IsWindowVisible(h) && Text(h).IndexOf(part, StringComparison.OrdinalIgnoreCase) >= 0) { found = h; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@
[void][E]::SetProcessDPIAware()
function Info($h) {
  if ($h -eq [IntPtr]::Zero) { return @{ found = $false } }
  $r = New-Object E+RECT
  [void][E]::GetWindowRect($h, [ref]$r)
  $pid2 = 0
  [void][E]::GetWindowThreadProcessId($h, [ref]$pid2)
  $ex = [E]::GetWindowLongW($h, -20)
  return @{ found = $true; title = [E]::Text($h); l = $r.l; t = $r.t; r = $r.r; b = $r.b; topmost = (($ex -band 8) -ne 0); noactivate = (($ex -band 0x08000000) -ne 0); toolwindow = (($ex -band 0x80) -ne 0); fg = ([E]::GetForegroundWindow() -eq $h); pid = $pid2 }
}
function Win-Elem([string]$title) {
  $c = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $title
  return [Windows.Automation.AutomationElement]::RootElement.FindFirst([Windows.Automation.TreeScope]::Children, $c)
}
function Do-Cmd($c) {
  switch ([string]$c.c) {
    'info' {
      $wa = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
      $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
      $adm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
      return @{ ps = $PSVersionTable.PSVersion.ToString(); os = [Environment]::OSVersion.VersionString; session = $env:SESSIONNAME; user = $env:USERNAME; admin = $adm; screen = @{ w = $b.Width; h = $b.Height }; wa = @{ l = $wa.Left; t = $wa.Top; r = $wa.Right; b = $wa.Bottom }; arch = $env:PROCESSOR_ARCHITECTURE }
    }
    'tim' { return (Info ([E]::Find([string]$c.part))) }
    'truoc' { $h = [E]::GetForegroundWindow(); $q = 0; [void][E]::GetWindowThreadProcessId($h, [ref]$q); return @{ title = [E]::Text($h); ten = [string](Get-Process -Id $q -ErrorAction SilentlyContinue).ProcessName } }
    'thu-nho' { $n = 0; for ($i = 0; $i -lt 5; $i++) { $h = [E]::Find([string]$c.part); if ($h -eq [IntPtr]::Zero -or $h -eq $script:da) { break }; $script:da = $h; [void][E]::ShowWindow($h, 6); $n++; Start-Sleep -Milliseconds 400 }; return @{ n = $n } }
    'dong-thiet-lap' { $o = @(Get-Process -Name WWAHost, CloudExperienceHostBroker, UserOOBEBroker -ErrorAction SilentlyContinue); $t = @($o | ForEach-Object { $_.ProcessName }); $o | Stop-Process -Force -ErrorAction SilentlyContinue; return @{ dong = $t } }
    'len' { $h = [E]::Find([string]$c.part); $ok = $false; if ($h -ne [IntPtr]::Zero) { $r = New-Object E+RECT; [void][E]::GetWindowRect($h, [ref]$r); [void][E]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x43); Start-Sleep -Milliseconds 150; [E]::Click([int](($r.l + $r.r) / 2), [int](($r.t + $r.b) / 2)); Start-Sleep -Milliseconds 250; [void][E]::SetWindowPos($h, [IntPtr](-2), 0, 0, 0, 0, 0x13); $ok = ([E]::GetForegroundWindow() -eq $h) }; return @{ ok = $ok } }
    'go' { $ds = if ($c.text -is [string]) { ([string]$c.text).ToCharArray() } else { @($c.text) }; foreach ($ch in $ds) { [Windows.Forms.SendKeys]::SendWait([string]$ch); Start-Sleep -Milliseconds ([int]$c.gap) }; return @{ ok = $true } }
    'chup' {
      $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds
      $x = $b.X; $y = $b.Y; $w = $b.Width; $h = $b.Height
      if ($c.rect) { $x = [int]$c.rect.l; $y = [int]$c.rect.t; $w = [int]$c.rect.r - $x; $h = [int]$c.rect.b - $y }
      $bmp = New-Object Drawing.Bitmap $w, $h
      $g = [Drawing.Graphics]::FromImage($bmp)
      $g.CopyFromScreen($x, $y, 0, 0, (New-Object Drawing.Size $w, $h))
      $bmp.Save([string]$c.file, [Drawing.Imaging.ImageFormat]::Png)
      $g.Dispose(); $bmp.Dispose()
      return @{ file = [string]$c.file; w = $w; h = $h }
    }
    'chuot' { [void][E]::SetCursorPos([int]$c.x, [int]$c.y); [E]::mouse_event(1, 1, 1, 0, [UIntPtr]::Zero); [E]::mouse_event(1, -1, -1, 0, [UIntPtr]::Zero); return @{ ok = $true } }
    'hieu-ung' { $cu = [E]::AnimGet(); if ($null -ne $c.bat) { [E]::AnimSet([bool]$c.bat) }; return @{ truoc = $cu; nay = [E]::AnimGet() } }
    'uia' {
      $w = Win-Elem ([string]$c.title)
      if (-not $w) { return @{ found = $false } }
      if ([string]$c.act -eq 'ds') {
        $all = $w.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        $o = @(); foreach ($e in $all) { $o += ('' + $e.Current.ControlType.ProgrammaticName + '|' + $e.Current.Name + '|' + $e.Current.IsKeyboardFocusable) }
        return @{ found = $true; ten = $w.Current.Name; ds = $o }
      }
      $cn = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), ([string]$c.name)
      $el = $w.FindFirst([Windows.Automation.TreeScope]::Descendants, $cn)
      if (-not $el) { return @{ found = $true; nut = $false } }
      $p = $el.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
      $p.Invoke()
      return @{ found = $true; nut = $true }
    }
    'dem-ps' {
      $n = @(Get-CimInstance Win32_Process -Filter ('ParentProcessId = ' + [int]$c.cha) | Where-Object { $_.Name -eq 'powershell.exe' }).Count
      return @{ n = $n }
    }
    'song' { return @{ song = [bool](Get-Process -Id ([int]$c.pid) -ErrorAction SilentlyContinue) } }
    'ps-con' {
      $ids = @(Get-CimInstance Win32_Process -Filter ('ParentProcessId = ' + [int]$c.cha) | Where-Object { $_.Name -eq 'powershell.exe' } | ForEach-Object { $_.ProcessId })
      return @{ ids = $ids }
    }
    default { return @{ loi = 'lenh la' } }
  }
}
while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $id = 0
  try {
    $c = $line | ConvertFrom-Json
    $id = [int]$c.id
    $r = Do-Cmd $c
    Say ('r:' + $id + ':' + (B64 (ConvertTo-Json -Compress -Depth 5 $r)))
  } catch {
    Say ('r:' + $id + ':' + (B64 (ConvertTo-Json -Compress @{ loi = [string]$_ })))
  }
}
`;

/** Ô nhập "đang gõ dở": ghi chữ nhận được (.chu), mỗi lần mất tiêu điểm (.mat), báo sẵn sàng (.san), tự đóng khi có .dung. */
export const TARGET_PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$out = $env:NHIP_E2E_TARGET
$f = New-Object Windows.Forms.Form
$f.Text = 'NAN-NHAN'; $f.Width = 700; $f.Height = 400; $f.StartPosition = 'Manual'; $f.Left = 40; $f.Top = 40
$t = New-Object Windows.Forms.TextBox; $t.Multiline = $true; $t.Dock = 'Fill'; $f.Controls.Add($t)
$f.Add_Deactivate({ Add-Content -LiteralPath ($out + '.mat') -Value ([DateTimeOffset]::Now.ToUnixTimeMilliseconds()) })
$t.Add_TextChanged({ [IO.File]::WriteAllText(($out + '.chu'), $t.Text) })
# Tien trinh PowerShell duoc mo an, nen lan hien dau cua form cung bi an: an roi hien lai moi thay that
$f.Add_Shown({ $f.Hide(); $f.Show(); $f.Activate(); $t.Focus(); [IO.File]::WriteAllText(($out + '.san'), '1') })
$tm = New-Object Windows.Forms.Timer; $tm.Interval = 200
$tm.Add_Tick({ if (Test-Path ($out + '.dung')) { $f.Close() } }); $tm.Start()
[Windows.Forms.Application]::Run($f)
`;

// ---------- Hàm thuần (kiểm thử được trên máy bất kỳ) ----------

/** Cấu hình cho lượt chạy thật: giờ hẹn là phút hiện tại (lần hẹn gần nhất ≤ bây giờ + 60 giây), mọi ngày. */
export function e2eConfig(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return { on: true, times: [`${p(now.getHours())}:${p(now.getMinutes())}`], days: [0, 1, 2, 3, 4, 5, 6], mascot: 'ket', tune: 'lonton', volume: 55, snoozeMin: 10 };
}

/** Tiêu đề cửa sổ báo thức ứng với giờ hẹn "HH:MM". */
export const e2eTitle = (hhmm) => `Nhịp TOEIC: báo thức ${hhmm}`;

/** Bao nhiêu khung khác nhau trong một dãy ảnh (băm nội dung). */
export function distinct(buffers) { return new Set(buffers.map((b) => crypto.createHash('sha256').update(b).digest('hex'))).size; }

/** Cửa sổ có nằm sát góc phải dưới vùng làm việc không (dung sai px, tính cả viền trong suốt quanh bóng đổ). */
export function nearBottomRight(win, wa, tol = 48) {
  return !!win && !!wa && win.r <= wa.r + 2 && win.b <= wa.b + 2 && wa.r - win.r <= tol && wa.b - win.b <= tol;
}

/** Từ chối chạy khi có thể đụng dữ liệu học thật. */
export function refuseReason({ env = process.env, argv = [], root = ROOT, exists = fs.existsSync } = {}) {
  if (!env.CI && !argv.includes('--chap-nhan')) return 'Chỉ chạy trên máy CI (biến CI) hoặc với --chap-nhan: bài kiểm dùng du-lieu/ của bản kiểm ra.';
  if (exists(path.join(root, 'du-lieu', 'nhip.db'))) return 'Thấy du-lieu/nhip.db (dữ liệu học thật): không chạy.';
  return '';
}

// ---------- Chạy ----------

function createDriver({ log }) {
  const proc = startPs(DRIVER_PS, { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  let id = 0;
  const wait = new Map();
  let err = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      const m = /^r:(\d+):([A-Za-z0-9+/=]*)$/.exec(line);
      if (!m) { if (line) log(`driver: ${line.slice(0, 200)}`); continue; }
      const w = wait.get(Number(m[1]));
      if (w) { wait.delete(Number(m[1])); try { w.resolve(JSON.parse(Buffer.from(m[2], 'base64').toString('utf8'))); } catch (e) { w.resolve({ loi: `JSON hỏng: ${e.message}` }); } }
    }
  });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  proc.on('exit', (code) => { for (const w of wait.values()) w.resolve({ loi: `driver đã thoát mã ${code}: ${err.trim().slice(0, 300)}` }); wait.clear(); });
  return {
    call(cmd, timeoutMs = 20000) {
      id += 1;
      const mine = id;
      return new Promise((resolve) => {
        wait.set(mine, { resolve });
        const t = setTimeout(() => { if (wait.delete(mine)) resolve({ loi: `driver không trả lời lệnh ${cmd.c} sau ${timeoutMs} ms` }); }, timeoutMs);
        t.unref?.();
        try { proc.stdin.write(cmdLine({ id: mine, ...cmd })); } catch (e) { clearTimeout(t); wait.delete(mine); resolve({ loi: e.message }); }
      });
    },
    stop() { try { proc.stdin.end(); } catch { /* bỏ */ } setTimeout(() => { try { proc.kill(); } catch { /* bỏ */ } }, 2000).unref?.(); },
    proc,
  };
}

export async function main(argv = process.argv.slice(2)) {
  if (process.platform !== 'win32') { console.log('Chỉ chạy trên Windows.'); return 2; }
  const reason = refuseReason({ argv });
  if (reason) { console.log(reason); return 2; }
  const outIdx = argv.indexOf('--ra');
  const OUT = path.resolve(outIdx >= 0 ? argv[outIdx + 1] : path.join(ROOT, '.tmp', 'bao-thuc-e2e'));
  fs.mkdirSync(path.join(OUT, 'anh'), { recursive: true });
  const DATA = path.join(ROOT, 'du-lieu');
  fs.mkdirSync(path.join(DATA, 'nhat-ky'), { recursive: true }); // bản kiểm ra từ git không có du-lieu/
  const t00 = Date.now();
  const steps = [];
  const logs = [];
  const log = (m) => { logs.push(`${new Date().toISOString()} ${m}`); };
  const state = { due: '', taskName: '', alarmPid: 0 };

  async function step(name, fn, { required = true } = {}) {
    const t0 = Date.now();
    let ok = false;
    let info;
    try { const r = await fn(); ok = r === undefined ? true : !!r.ok; info = r && r.info !== undefined ? r.info : r; } catch (e) { info = { loi: (e && e.stack) || String(e) }; }
    const ms = Date.now() - t0;
    steps.push({ name, ok, ms, required, info });
    console.log(`BUOC ${name} ${ok ? 'ok' : (required ? 'LOI' : 'canh-bao')} ${ms} ${JSON.stringify(info === undefined ? null : info).slice(0, 1500)}`);
    return ok;
  }
  // Bước mà các bước sau đều dựa vào: hỏng thì chụp màn hình rồi dừng, không chờ hết giờ ở từng bước còn lại
  const must = async (name, fn) => {
    if (await step(name, fn)) return;
    await step(`chup-khi-hong-${name}`, async () => { const x = await shot(driver, `hong-${name}`); return { ok: !x.r.loi, info: x.r }; }, { required: false });
    throw new StopE2e(name);
  };
  const shot = async (d, name, rect) => { const f = path.join(OUT, 'anh', `${name}.png`); const r = await d.call({ c: 'chup', file: f, ...(rect ? { rect } : {}) }); return { f, r }; };
  const waitUntil = async (fn, ms, every = 500) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(every); } };
  const readLog = () => { try { return fs.readFileSync(path.join(DATA, 'nhat-ky', 'bao-thuc.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

  const driver = createDriver({ log });
  let target = null;
  const TARGET = path.join(OUT, 'nan-nhan');
  let alarm = null;
  let task = null;
  let wa = null;
  const killTree = (pid) => { if (pid) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); };
  const finish = async () => {
    try { fs.writeFileSync(`${TARGET}.dung`, '1'); } catch { /* bỏ */ }
    try { if (state.taskName && task) await task.removeTask({ name: state.taskName, root: ROOT }); } catch { /* bỏ */ }
    try { fs.cpSync(path.join(DATA, 'nhat-ky'), path.join(OUT, 'nhat-ky'), { recursive: true }); } catch { /* bỏ */ }
    try { for (const f of ['.alarm.json', '.alarm-today.json', '.alarm.lock']) fs.copyFileSync(path.join(DATA, f), path.join(OUT, f.replace(/^\./, 'du-lieu-'))); } catch { /* bỏ */ }
    try { if (state.hieuUngCu !== undefined) await driver.call({ c: 'hieu-ung', bat: !!state.hieuUngCu }); } catch { /* bỏ */ }
    driver.stop();
    try { target?.kill(); } catch { /* bỏ */ }
  };

  try {
    await step('thong-tin-may', async () => {
      const i = await driver.call({ c: 'info' }, 120000); // lần đầu PowerShell còn biên dịch C#: máy ARM mất hơn 20 giây
      wa = i.wa;
      return { ok: !i.loi && !!i.wa, info: { ...i, node: process.version, cpus: os.cpus().length, tmp: os.tmpdir() } };
    });

    await step('o-dang-go', async () => {
      target = startPs(TARGET_PS, { env: { NHIP_E2E_TARGET: TARGET }, stdio: ['ignore', 'pipe', 'pipe'] });
      target.stderr?.on('data', (d) => log(`nan-nhan: ${d}`));
      const ready = await waitUntil(() => fs.existsSync(`${TARGET}.san`), 30000);
      if (!ready) return { ok: false, info: 'ô nhập không lên sau 30 giây' };
      await sleep(600);
      let fg = await driver.call({ c: 'truoc' });
      const che = /NAN-NHAN/.test(fg.title || '') ? null : fg;
      // Máy Windows 11 ARM của GitHub mở sẵn màn thiết lập lần đầu, phủ kín màn hình: đóng nó (chỉ trên máy CI)
      const dong = che && process.env.CI ? await driver.call({ c: 'dong-thiet-lap' }) : null;
      let up = null;
      for (let i = 0; i < 6; i++) {
        if (dong) await sleep(i ? 5000 : 12000); // đóng xong thì Windows còn dựng lại màn nền, Start, Search một lúc
        up = await driver.call({ c: 'len', part: 'NAN-NHAN' });
        await sleep(400);
        fg = await driver.call({ c: 'truoc' });
        if (/NAN-NHAN/.test(fg.title || '') || !dong) break;
        await driver.call({ c: 'go', text: ['{ESC}'], gap: 200 });
      }
      return { ok: /NAN-NHAN/.test(fg.title || ''), info: { che, dong, len: up, truoc: fg.title } };
    });

    // Máy Server của GitHub tắt sẵn "Animation effects"; linh vật tôn trọng cài đặt đó (đứng yên), nên bật lên để thử phần cử động.
    await step('bat-hieu-ung-windows', async () => {
      const x = await driver.call({ c: 'hieu-ung', bat: true });
      state.hieuUngCu = x.truoc;
      return { ok: x.nay === true, info: x };
    });

    await must('dat-lich', async () => {
      alarm = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'alarm.mjs')).href);
      task = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'alarm-task.mjs')).href);
      process.env.NHIP_TIEN_TO_BAO_THUC = TASK_PREFIX_E2E;
      const now = Date.now();
      const e = e2eConfig(new Date(now));
      state.due = e.times[0];
      const cfg = alarm.mergeConfig(alarm.readConfig(DATA), e, now - 3600_000);
      alarm.writeConfig(DATA, cfg);
      alarm.writeToday(DATA, { theme: 'light', motion: 'full' }, now);
      const r = await task.setTask({ root: ROOT, node: process.execPath, cfg, now });
      state.taskName = r.name || '';
      const back = await task.readTask({ root: ROOT, name: r.name });
      const i = await driver.call({ c: 'info' });
      return { ok: !!r.ok && !!back.exists && !!back.enabled, info: { set: r, read: back, admin: i.admin, giohen: state.due } };
    });

    // ----- Lượt 1: lịch thật, giao diện sáng -----
    const title1 = () => e2eTitle(state.due);
    let win1 = null;
    await must('chay-lich', async () => {
      const r = await task.runTask({ name: state.taskName });
      return { ok: r === undefined || r === true || (r && r.ok !== false), info: r === undefined ? 'đã chạy' : r };
    });

    await must('thay-cua-so', async () => {
      win1 = await waitUntil(async () => { const w = await driver.call({ c: 'tim', part: title1() }); return w.found ? w : null; }, 60000, 700);
      if (!win1) return { ok: false, info: { loi: 'không thấy cửa sổ báo thức sau 60 giây', nhatKy: readText(path.join(DATA, 'nhat-ky', 'bao-thuc.log')).slice(-1500) } };
      const lock = JSON.parse(readText(path.join(DATA, '.alarm.lock')) || '{}');
      state.alarmPid = Number(lock.pid) || 0;
      return { ok: win1.title === title1() && win1.topmost, info: { ...win1, sauMs: Date.now() - t00 } };
    });

    await step('goc-phai-duoi', async () => {
      const w = await driver.call({ c: 'tim', part: title1() });
      return { ok: nearBottomRight(w, wa) && w.topmost && !w.toolwindow, info: { cua: w, vung: wa } };
    });

    // Báo thức lấy tiêu điểm thì trượt ngay; cửa sổ khác của Windows (vd. wsl.exe tự bật trên máy ARM của GitHub) xen vào thì gõ lại, tối đa 4 lượt
    await step('khong-cuop-ban-phim', async () => {
      const text = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmn';
      const keKhac = [];
      for (let lan = 1; ; lan++) {
        const before = (readText(`${TARGET}.mat`).match(/\d+/g) || []).length;
        await driver.call({ c: 'go', text, gap: 60 }, 30000);
        await sleep(400);
        const got = readText(`${TARGET}.chu`);
        const lost = (readText(`${TARGET}.mat`).match(/\d+/g) || []).length - before;
        const fg = await driver.call({ c: 'truoc' });
        const baoThuc = String(fg.title || '').includes(title1());
        const ok = got.endsWith(text) && lost === 0 && /NAN-NHAN/.test(fg.title || '');
        if (ok || baoThuc || lan === 4) return { ok, info: { lan, nhan: got.length, can: text.length, matTieuDiem: lost, truoc: fg.title, keKhac } };
        keKhac.push({ title: fg.title, ten: fg.ten });
        await sleep(3000);
        await driver.call({ c: 'len', part: 'NAN-NHAN' });
        await sleep(400);
      }
    });

    await step('khung-doi', async () => {
      const w = await driver.call({ c: 'tim', part: title1() });
      const rect = { l: w.l, t: w.t, r: w.r, b: w.b };
      const bufs = [];
      for (let i = 0; i < 4; i++) { const s = await shot(driver, `ring-sang-${i}`, rect); bufs.push(fs.readFileSync(s.f)); await sleep(330); }
      const n = distinct(bufs);
      return { ok: n >= 2, info: { khungKhacNhau: n, tren: bufs.length } };
    });

    await step('chup-man-hinh-sang', async () => { const s = await shot(driver, 'toan-man-hinh-sang'); return { ok: !s.r.loi, info: s.r }; }, { required: false });

    await step('uia-ten-nut', async () => {
      const ds = await driver.call({ c: 'uia', title: title1(), act: 'ds' });
      const names = (ds.ds || []).map((s) => s.split('|')[1]).filter(Boolean);
      return { ok: names.includes('Học ngay') && names.includes('10 phút nữa') && names.includes('Hôm nay thôi'), info: { ten: ds.ten, nut: names } };
    });

    await step('tat-nhac-va-bao-lai', async () => {
      const mute = await driver.call({ c: 'uia', title: title1(), act: 'bam', name: 'Tắt nhạc' });
      await sleep(300);
      const snooze = await driver.call({ c: 'uia', title: title1(), act: 'bam', name: '10 phút nữa' });
      await sleep(350);
      const w = await driver.call({ c: 'tim', part: title1() });
      if (w.found) await shot(driver, 'bao-lai-sang', { l: w.l, t: w.t, r: w.r, b: w.b });
      const gone = await waitUntil(async () => !(await driver.call({ c: 'tim', part: title1() })).found, 6000, 400);
      const alive = state.alarmPid ? (await driver.call({ c: 'song', pid: state.alarmPid })).song : false;
      return { ok: !!snooze.nut && !!gone && alive, info: { tatNhac: mute, baoLai: snooze, cuaSoBienMat: !!gone, tienTrinhConSong: alive } };
    });

    await step('node-chet-cua-so-thoat', async () => {
      const kids = (await driver.call({ c: 'ps-con', cha: state.alarmPid })).ids || [];
      killTree(state.alarmPid);
      await sleep(300);
      const left = await waitUntil(async () => { for (const k of kids) if ((await driver.call({ c: 'song', pid: k })).song) return null; return true; }, 15000, 700);
      const lockGone = !alive(state.alarmPid);
      return { ok: !!left, info: { tienTrinhConCuaSo: kids, daThoat: !!left, tienTrinhBaoThucDaChet: lockGone } };
    });
    function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

    // ----- Lượt 2: lượt thử, giao diện tối, Học ngay -----
    const runThu = async (theme) => {
      alarm.writeToday(DATA, { theme, motion: 'full' }, Date.now());
      fs.rmSync(path.join(DATA, '.alarm.lock'), { force: true });
      alarm.putTest(DATA, Date.now());
      await task.runTask({ name: state.taskName });
      const w = await waitUntil(async () => { const x = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' }); return x.found ? x : null; }, 60000, 700);
      const lock = JSON.parse(readText(path.join(DATA, '.alarm.lock')) || '{}');
      return { w, pid: Number(lock.pid) || 0 };
    };
    let second = null;
    await must('luot-thu-toi', async () => {
      second = await runThu('dark');
      if (!second.w) return { ok: false, info: { loi: 'không thấy cửa sổ lượt thử', nhatKy: readText(path.join(DATA, 'nhat-ky', 'bao-thuc.log')).slice(-1500) } };
      await sleep(900);
      const s = await shot(driver, 'ring-toi', { l: second.w.l, t: second.w.t, r: second.w.r, b: second.w.b });
      const full = await shot(driver, 'toan-man-hinh-toi');
      return { ok: !s.r.loi, info: { cua: second.w, anh: s.f, toanMan: full.r.file } };
    });

    await step('het-nhac-linh-vat-ngu', async () => {
      const w0 = second.w;
      const ok = await waitUntil(async () => {
        const w = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' });
        return w.found && (w.r - w.l) < (w0.r - w0.l) - 80 ? w : null;   // bóng lời thu lại thì cửa sổ hẹp đi
      }, 90000, 1500);
      if (ok) await shot(driver, 'ngu-toi', { l: ok.l, t: ok.t, r: ok.r, b: ok.b });
      return { ok: !!ok, info: { truoc: w0.r - w0.l, sau: ok ? ok.r - ok.l : null } };
    });

    await step('re-chuot-bong-loi-hien-lai', async () => {
      const w = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' });
      if (!w.found) return { ok: false, info: 'không thấy cửa sổ' };
      const w0 = w.r - w.l;
      await driver.call({ c: 'chuot', x: Math.round((w.l + w.r) / 2), y: w.b - 70 }); // giữa thân con vật: vùng trong suốt không nhận chuột
      const wide = await waitUntil(async () => { const x = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' }); return x.found && (x.r - x.l) > w0 + 80 ? x : null; }, 6000, 400);
      if (wide) await shot(driver, 'hien-lai-toi', { l: wide.l, t: wide.t, r: wide.r, b: wide.b });
      return { ok: !!wide, info: { hep: w0, rong: wide ? wide.r - wide.l : null } };
    });

    await step('hoc-ngay', async () => {
      const t = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' });
      const title = t.title;
      const press = await driver.call({ c: 'uia', title, act: 'bam', name: 'Học ngay' });
      await sleep(450);
      const w = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' });
      if (w.found) await shot(driver, 'an-mung-toi', { l: w.l, t: w.t, r: w.r, b: w.b });
      const row = await waitUntil(() => readLog().filter((r) => r.kind === 'thu').at(-1) && readLog().filter((r) => r.result === 'hoc').at(-1), 40000, 1000);
      const nhip = await waitUntil(async () => { const x = await driver.call({ c: 'tim', part: NHIP_WINDOW.part }); return x.found ? x : null; }, 40000, 1000);
      if (nhip) await shot(driver, 'nhip-da-mo');
      return { ok: !!press.nut && !!row, info: { bam: press, nhatKy: row || null, cuaSoNhip: nhip ? nhip.title : null } };
    });

    // ----- Lượt 3: ✕ Hôm nay thôi -----
    await step('hom-nay-thoi', async () => {
      killTree(second && second.pid);
      await sleep(1500);
      await driver.call({ c: 'hieu-ung', bat: false });
      await driver.call({ c: 'thu-nho', part: NHIP_WINDOW.part }); // linh vật đi dạo trong cửa sổ Nhịp phía sau làm ảnh khác nhau
      const third = await runThu('light');
      if (!third.w) return { ok: false, info: 'không thấy cửa sổ lượt thứ ba' };
      await sleep(800);
      const yen = [];
      for (let i = 0; i < 3; i++) { const x = await shot(driver, `yen-sang-${i}`, { l: third.w.l, t: third.w.t, r: third.w.r, b: third.w.b }); yen.push(fs.readFileSync(x.f)); await sleep(300); }
      const khungYen = distinct(yen); // tắt hiệu ứng của Windows thì linh vật đứng yên
      const press = await driver.call({ c: 'uia', title: third.w.title, act: 'bam', name: 'Hôm nay thôi' });
      await sleep(350);
      const w = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' });
      if (w.found) await shot(driver, 'tam-biet-sang', { l: w.l, t: w.t, r: w.r, b: w.b });
      const gone = await waitUntil(async () => !(await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' })).found, 6000, 400);
      const row = await waitUntil(() => readLog().filter((r) => r.result === 'thoi').at(-1), 8000, 500);
      return { ok: !!press.nut && !!gone && !!row && khungYen === 1, info: { khungYen, bam: press, dong: !!gone, nhatKy: row || null } };
    });

    await step('go-lich-sach', async () => {
      const r = await task.removeTask({ name: state.taskName, root: ROOT });
      const back = await task.readTask({ root: ROOT, name: state.taskName });
      const w = await driver.call({ c: 'tim', part: 'Nhịp TOEIC: báo thức' });
      return { ok: !back.exists && !w.found, info: { go: r, conTon: back.exists, cuaSoConLai: w.found } };
    });
  } catch (e) {
    if (!(e instanceof StopE2e)) throw e;
    console.log(`DUNG vì bước "${e.message}" hỏng.`);
  } finally {
    await finish();
  }

  const failed = steps.filter((s) => s.required && !s.ok);
  const result = { ok: failed.length === 0, tongMs: Date.now() - t00, thuMuc: OUT, buoc: steps.map(({ name, ok, ms, required }) => ({ name, ok, ms, required })), loi: failed.map((s) => s.name) };
  fs.writeFileSync(path.join(OUT, 'ket-qua.json'), JSON.stringify({ ...result, chiTiet: steps, nhatKy: logs }, null, 1));
  console.log(`KETQUA ${JSON.stringify(result)}`);
  return result.ok ? 0 : 1;
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exit(c); }, (e) => { console.log(`KETQUA ${JSON.stringify({ ok: false, loi: String((e && e.stack) || e).slice(0, 1500) })}`); process.exit(1); });
}
