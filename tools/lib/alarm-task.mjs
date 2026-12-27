/**
 * Lịch Windows của báo thức học (Task Scheduler): đặt, đọc lại, chạy thử, gỡ, đối chiếu lúc Nhịp khởi động.
 * Thiết kế: mục 8 và luật 15–21 của docs/ADR-009-bao-thuc.md; hợp đồng với tools/lib/alarm.mjs (cấu hình, quyết định reo).
 *
 *   taskName(root)                  → "Nhip TOEIC bao thuc" + ' ' + 8 ký tự băm của đường dẫn cài đã chuẩn hoá
 *   taskXml({ root, node, cfg, sid, build, now })
 *   setTask({ root, node, cfg, ps, now })      → { ok, name, fingerprint, nextRunAt, error }   (đặt rồi ĐỌC LẠI)
 *   readTask({ root, name, ps })               → { exists, enabled, nextRunAt, fingerprint, target }
 *   removeTask({ name, root, ps })             → chỉ xoá lịch đúng tên VÀ trỏ vào đúng thư mục
 *   runTask({ name, ps }), reconcile({ … }), schedulable({ root, dataDir, platform })
 *
 * Cách làm:
 * - Mọi lời gọi Windows đi qua `ps(script, env)` (bất đồng bộ, hạn 60 giây, makePs/defaultPs dùng startPs: không chặn máy chủ). Dữ liệu
 *   (tên, XML, đường dẫn) đi qua biến môi trường, không ghép vào mã lệnh; kết quả là một dòng JSON ở cuối stdout.
 * - An toàn với mọi ngôn ngữ Windows: không đọc chữ hiển thị của Windows. Chỉ đọc thuộc tính đối tượng (Exists, Enabled, State dạng số,
 *   DaysOfWeek dạng bit, StartBoundary theo dạng ISO, NextRunTime ra 'o'). Lỗi quy về mã HRESULT, câu báo do chính Nhịp viết.
 * - Lịch gọi `conhost.exe --headless node alarm.mjs` (Windows 10 1809 trở lên; không có cửa sổ đen), thấp hơn thì gọi thẳng node.
 *   Đăng nhập tương tác (InteractiveToken), quyền thường (LeastPrivilege), chạy cả khi dùng pin, chạy bù khi lỡ giờ (StartWhenAvailable).
 * - Tệp này chạy trong máy chủ Nhịp. Trình gỡ (tools/install.mjs, tools/setup/nhip-setup.ps1) KHÔNG nạp nó (danh sách SELF_FILES chỉ có
 *   bốn tệp), nên mã gỡ lịch được viết lại ở đó theo cùng luật: liệt kê theo tiền tố, so thư mục đích của hành động với thư mục cài.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startPs } from './ps.mjs';

/** Tiền tố tên lịch. Biến môi trường NHIP_TIEN_TO_BAO_THUC đổi được (kiểm thử không chạm lịch thật). */
export const TASK_PREFIX = 'Nhip TOEIC bao thuc';
/** Windows 10 1809 (17763) trở lên có conhost --headless. */
export const HEADLESS_BUILD = 17763;
export const PS_TIMEOUT_MS = 60000; // lần đầu PowerShell chạy trên máy chậm (Windows 11 ARM của GitHub) có lúc hơn 25 giây
const END_BOUNDARY = '2099-12-31T23:59:00';
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Tiền tố đang dùng (đọc mỗi lần gọi, để kiểm thử đặt biến môi trường sau khi nạp mô-đun). */
export function prefixNow(env = process.env) {
  const v = String(env.NHIP_TIEN_TO_BAO_THUC || '').trim();
  return /^[A-Za-z0-9 _.-]{1,60}$/.test(v) ? v : TASK_PREFIX;
}

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const isWinPath = (p) => /^[a-zA-Z]:[\\/]/.test(p) || /^\\\\/.test(p);

/**
 * Đường dẫn cài đã chuẩn hoá để so sánh và băm: dạng dài (8.3 → tên dài khi thư mục có thật trên Windows), dấu \, bỏ dấu \ cuối,
 * NFC, chữ thường. Đường dẫn kiểu Windows được xử lý như Windows ở mọi hệ (kiểm thử trên Linux).
 */
export function normRoot(root, { platform = process.platform, realpath = (p) => fs.realpathSync.native(p) } = {}) {
  let p = String(root || '');
  if (!p) return '';
  if (isWinPath(p)) p = path.win32.normalize(p); else p = path.resolve(p);
  if (platform === 'win32') { try { p = realpath(p); } catch { /* thư mục không còn: giữ nguyên */ } }
  return p.replace(/\//g, '\\').replace(/\\+$/, '').normalize('NFC').toLowerCase();
}

/** Tên lịch của bản cài ở `root`: tiền tố + 8 ký tự băm của đường dẫn đã chuẩn hoá (bản thử, bản cài khác không đè nhau). */
export function taskName(root, opts) {
  return `${prefixNow()} ${sha1(normRoot(root, opts)).slice(0, 8)}`;
}

/** Số bản dựng Windows (10.0.<bản dựng>); 0 khi không phải Windows. */
export function windowsBuild(release = os.release(), platform = process.platform) {
  if (platform !== 'win32') return 0;
  const n = Number(String(release).split('.')[2]);
  return Number.isFinite(n) ? n : 0;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const p2 = (n) => String(n).padStart(2, '0');
const toMs = (now) => (now instanceof Date ? now.getTime() : Number.isFinite(Number(now)) ? Number(now) : Date.now());

/** Giờ hẹn hợp lệ, không trùng, theo thứ tự; ngày 0..6 (0 = Chủ nhật). */
export function cleanSlots(cfg) {
  const times = [...new Set((Array.isArray(cfg && cfg.times) ? cfg.times : []).map(String).filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort();
  const days = [...new Set((Array.isArray(cfg && cfg.days) ? cfg.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
  return { times, days };
}

/** Lần hẹn kế tiếp (trong tương lai, giờ máy) của một giờ `HH:MM` theo các ngày cho trước. */
export function nextSlot(time, days, now) {
  const base = new Date(toMs(now));
  const [h, m] = time.split(':').map(Number);
  for (let i = 0; i <= 7; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, h, m, 0, 0);
    if (d.getTime() > base.getTime() && days.includes(d.getDay())) return d;
  }
  return null;
}

const stamp = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}:00`;

/** Dấu vân tay của phần quan trọng trong lịch (lệnh, tham số, giờ, ngày): đọc lại từ Windows hay tính trước đều ra cùng một chuỗi. */
export function taskFingerprint({ cmd, args, times, days }) {
  const t = [...new Set(times || [])].sort();
  const d = [...new Set(days || [])].sort((a, b) => a - b);
  return sha1(JSON.stringify({ v: 1, cmd: String(cmd || ''), args: String(args || ''), times: t, days: d })).slice(0, 12);
}

/** Lệnh và tham số của lịch. node và root đi trong ngoặc kép (dấu cách, dấu &, chữ có dấu, dấu nháy đơn đều an toàn). */
export function taskCommand({ root, node, build = 0, sysRoot = '' }) {
  const script = `${String(root).replace(/[\\/]+$/, '')}\\tools\\alarm.mjs`;
  if (build >= HEADLESS_BUILD) {
    const sr = sysRoot || process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    return { cmd: `${sr.replace(/[\\/]+$/, '')}\\System32\\conhost.exe`, args: `--headless "${node}" "${script}"` };
  }
  return { cmd: String(node), args: `"${script}"` };
}

/** Kế hoạch của một lịch: tên, lệnh, giờ, ngày, mốc bắt đầu, dấu vân tay. Ném lỗi khi cấu hình không có giờ hay ngày. */
export function taskPlan({ root, node, cfg, build = 0, now = Date.now(), sysRoot = '' }) {
  const { times, days } = cleanSlots(cfg);
  if (!times.length || !days.length) throw new Error('thiếu giờ hoặc ngày hẹn');
  const { cmd, args } = taskCommand({ root, node, build, sysRoot });
  const starts = times.map((t) => ({ time: t, at: nextSlot(t, days, now) })).filter((s) => s.at);
  return { name: taskName(root), cmd, args, times, days, starts, fingerprint: taskFingerprint({ cmd, args, times, days }) };
}

/** XML của lịch (Register-ScheduledTask -Xml). sid: mã định danh người dùng (thiết kế luật 19); mốc bắt đầu là lần hẹn kế tiếp trong tương lai. */
export function taskXml({ root, node, cfg, sid, build = 0, now = Date.now(), sysRoot = '' }) {
  const plan = taskPlan({ root, node, cfg, build, now, sysRoot });
  const triggers = plan.starts.map((s) => `    <CalendarTrigger>
      <StartBoundary>${stamp(s.at)}</StartBoundary>
      <EndBoundary>${END_BOUNDARY}</EndBoundary>
      <Enabled>true</Enabled>
      <ScheduleByWeek>
        <DaysOfWeek>${plan.days.map((d) => `<${DAY_NAMES[d]}/>`).join('')}</DaysOfWeek>
        <WeeksInterval>1</WeeksInterval>
      </ScheduleByWeek>
    </CalendarTrigger>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>${esc('Nhịp TOEIC: lời nhắc ôn bài. Gỡ Nhịp thì lịch này tự gỡ; tắt hay xoá ở đây cũng được.')}</Description>
  </RegistrationInfo>
  <Triggers>
${triggers}
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${esc(sid)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT2H</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${esc(plan.cmd)}</Command>
      <Arguments>${esc(plan.args)}</Arguments>
      <WorkingDirectory>${esc(path.win32.dirname(plan.cmd))}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

// ---------- PowerShell 5.1 (chỉ ASCII; dữ liệu qua biến môi trường NHIP_*) ----------

const PS_HEAD = "$ErrorActionPreference = 'Stop'\n[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false";

/** Đặt lịch: thay @@SID@@ bằng SID của người đang chạy rồi Register-ScheduledTask -Xml -Force. Không đọc chữ hiển thị. */
export const PS_SET = `${PS_HEAD}
$r = [ordered]@{ ok = $false; hresult = 0 }
try {
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $xml = $env:NHIP_TASK_XML.Replace('@@SID@@', $sid)
  [void](Register-ScheduledTask -TaskName $env:NHIP_TASK_NAME -Xml $xml -Force)
  $r.ok = $true
} catch {
  $r.hresult = [int]$_.Exception.HResult
}
[Console]::Out.Write(($r | ConvertTo-Json -Compress))`;

/** Đọc lịch theo tên: chỉ thuộc tính đối tượng. Giờ lấy bằng regex trên StartBoundary (không phụ thuộc kiểu ngày giờ của máy). */
export const PS_READ = `${PS_HEAD}
$r = [ordered]@{ exists = $false; enabled = $false; state = 0; nextRunAt = $null; cmd = ''; args = ''; times = @(); days = @() }
try {
  $t = Get-ScheduledTask -TaskName $env:NHIP_TASK_NAME -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($t) {
    $r.exists = $true
    $r.enabled = [bool]$t.Settings.Enabled
    $r.state = [int]$t.State
    $nx = ($t | Get-ScheduledTaskInfo).NextRunTime
    if ($nx -and $nx.Year -ge 2000) { $r.nextRunAt = $nx.ToString('o') }
    $a = @($t.Actions)[0]
    if ($a) { $r.cmd = [string]$a.Execute; $r.args = [string]$a.Arguments }
    $times = @(); $days = @()
    foreach ($g in @($t.Triggers)) {
      if ("$($g.StartBoundary)" -match 'T(\\d{2}):(\\d{2})') { $times += ($Matches[1] + ':' + $Matches[2]) }
      if ($g.PSObject.Properties['DaysOfWeek']) { $days += [int]$g.DaysOfWeek }
    }
    $r.times = @($times); $r.days = @($days)
  }
} catch {
  $r.error = [int]$_.Exception.HResult
}
[Console]::Out.Write(($r | ConvertTo-Json -Compress -Depth 4))`;

/** Gỡ lịch theo tên (không thấy lịch cũng là xong). */
export const PS_REMOVE = `${PS_HEAD}
$r = [ordered]@{ ok = $false; removed = $false; hresult = 0 }
try {
  $t = Get-ScheduledTask -TaskName $env:NHIP_TASK_NAME -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($t) {
    Unregister-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath -Confirm:$false
    $r.removed = $true
  }
  $r.ok = $true
} catch {
  $r.hresult = [int]$_.Exception.HResult
}
[Console]::Out.Write(($r | ConvertTo-Json -Compress))`;

/** Chạy lịch ngay (reo thử khi đã có lịch). */
export const PS_RUN = `${PS_HEAD}
$r = [ordered]@{ ok = $false; hresult = 0 }
try {
  Start-ScheduledTask -TaskName $env:NHIP_TASK_NAME
  $r.ok = $true
} catch {
  $r.hresult = [int]$_.Exception.HResult
}
[Console]::Out.Write(($r | ConvertTo-Json -Compress))`;

/**
 * Hàm chạy PowerShell cho máy chủ: bất đồng bộ, hạn 60 giây (quá hạn thì tắt tiến trình). Trả { status, stdout, stderr, timedOut }.
 * start, timeoutMs để kiểm thử.
 */
export function makePs({ start = startPs, timeoutMs = PS_TIMEOUT_MS } = {}) {
  return (script, env = {}) => new Promise((resolve) => {
    let so = '';
    let se = '';
    let done = false;
    let timer = null;
    const finish = (r) => { if (done) return; done = true; if (timer) clearTimeout(timer); resolve({ stdout: so, stderr: se, ...r }); };
    let child;
    try { child = start(script, { env, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { finish({ status: -1, error: e.message }); return; }
    timer = setTimeout(() => { try { child.kill(); } catch { /* đã thoát */ } finish({ status: -1, timedOut: true }); }, timeoutMs);
    if (child.stdout) { child.stdout.setEncoding?.('utf8'); child.stdout.on('data', (d) => { so += d; }); }
    if (child.stderr) { child.stderr.setEncoding?.('utf8'); child.stderr.on('data', (d) => { se += d; }); }
    child.on('error', (e) => finish({ status: -1, error: e.message }));
    child.on('close', (code) => finish({ status: code }));
  });
}

let sharedPs = null;
/** Hàm chạy PowerShell dùng chung (máy chủ không truyền thì dùng cái này). */
export const defaultPs = (script, env) => (sharedPs ||= makePs())(script, env);

/** Dòng JSON cuối của stdout; null khi không có hay hỏng. */
export function parseResult(r) {
  if (!r || r.status !== 0) return null;
  const lines = String(r.stdout || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i][0] === '{') { try { return JSON.parse(lines[i]); } catch { return null; } }
  }
  return null;
}

const hex = (n) => `0x${(Number(n) >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
/** Câu báo lỗi cho người học (không đọc chữ của Windows, chỉ mã). */
export function failText(hresult, { timedOut = false } = {}) {
  if (timedOut) return 'Windows trả lời chậm quá, chưa đặt được lịch. Mở lại Nhịp một lát nữa mình thử lại nhé.';
  const code = Number(hresult) >>> 0;
  if (code === 0x80070005) return 'Windows không cho Nhịp đặt lịch trên tài khoản này (bị từ chối quyền).';
  return `Windows chưa nhận lịch (mã ${hex(hresult)}).`;
}

/** Số bit DaysOfWeek (Chủ nhật = 1 … Thứ bảy = 64) → mảng ngày 0..6. */
export function daysFromMask(mask) {
  const m = Number(mask) || 0;
  return [0, 1, 2, 3, 4, 5, 6].filter((d) => m & (1 << d));
}

/** Thư mục cài mà hành động của lịch trỏ tới: phần trước \tools\alarm.mjs trong cặp ngoặc kép. '' khi không phải lịch của Nhịp. */
export function targetOf(args) {
  const m = /"([^"]*)\\tools\\alarm\.mjs"/i.exec(String(args || ''));
  return m ? m[1] : '';
}

const asList = (x) => (Array.isArray(x) ? x : x === undefined || x === null ? [] : [x]);

/** Đọc lịch theo tên (mặc định tên của `root`). exists false và error khi Windows không trả lời. */
export async function readTask({ root, name, ps = defaultPs } = {}) {
  const nm = name || taskName(root);
  const r = await ps(PS_READ, { NHIP_TASK_NAME: nm });
  const j = parseResult(r);
  if (!j) return { exists: false, enabled: false, nextRunAt: null, fingerprint: '', target: '', error: failText(0, { timedOut: !!(r && r.timedOut) }) };
  if (j.error) return { exists: false, enabled: false, nextRunAt: null, fingerprint: '', target: '', error: failText(j.error) };
  if (!j.exists) return { exists: false, enabled: false, nextRunAt: null, fingerprint: '', target: '' };
  const days = [...new Set(asList(j.days).flatMap(daysFromMask))].sort((a, b) => a - b);
  const times = asList(j.times).map(String);
  let next = null;
  if (j.nextRunAt) { const t = new Date(j.nextRunAt); if (!Number.isNaN(t.getTime())) next = t.toISOString(); }
  return {
    exists: true,
    enabled: !!j.enabled,
    nextRunAt: next,
    fingerprint: taskFingerprint({ cmd: j.cmd, args: j.args, times, days }),
    target: targetOf(j.args),
    cmd: String(j.cmd || ''),
    args: String(j.args || ''),
    times,
    days,
  };
}

/** Đặt lịch rồi đọc lại. ok chỉ true khi Windows nhận và đọc lại thấy lịch bật cùng lần chạy tới. */
export async function setTask({ root, node, cfg, ps = defaultPs, now = Date.now(), build = windowsBuild(), sid = '@@SID@@' }) {
  let plan;
  let xml;
  try {
    plan = taskPlan({ root, node, cfg, build, now });
    xml = taskXml({ root, node, cfg, sid, build, now });
  } catch (e) {
    return { ok: false, name: taskName(root), fingerprint: '', nextRunAt: null, error: `Chưa đặt được lịch: ${e.message}.` };
  }
  const r = await ps(PS_SET, { NHIP_TASK_NAME: plan.name, NHIP_TASK_XML: xml });
  const j = parseResult(r);
  if (!j || !j.ok) return { ok: false, name: plan.name, fingerprint: '', nextRunAt: null, error: failText(j ? j.hresult : 0, { timedOut: !!(r && r.timedOut) }) };
  const back = await readTask({ root, name: plan.name, ps });
  if (!back.exists || !back.enabled || !back.nextRunAt) {
    return { ok: false, name: plan.name, fingerprint: back.fingerprint || '', nextRunAt: back.nextRunAt || null, error: back.error || 'Windows báo đã nhận lịch nhưng đọc lại không thấy lần chạy tới. Nhịp chưa coi là đã đặt.' };
  }
  return { ok: true, name: plan.name, fingerprint: back.fingerprint, nextRunAt: back.nextRunAt, error: null };
}

/** Cùng một thư mục cài (sau khi chuẩn hoá). */
export const sameRoot = (a, b, opts) => !!a && !!b && normRoot(a, opts) === normRoot(b, opts);

/** Gỡ lịch: chỉ khi đúng tên VÀ hành động trỏ vào đúng `root`. Trả { ok, removed, error, skipped }. */
export async function removeTask({ name, root, ps = defaultPs }) {
  if (!name) return { ok: true, removed: false };
  const cur = await readTask({ root, name, ps });
  if (cur.error) return { ok: false, removed: false, error: cur.error };
  if (!cur.exists) return { ok: true, removed: false };
  if (!sameRoot(cur.target, root)) return { ok: true, removed: false, skipped: 'khong-phai-cua-thu-muc-nay' };
  const r = await ps(PS_REMOVE, { NHIP_TASK_NAME: name });
  const j = parseResult(r);
  if (!j || !j.ok) return { ok: false, removed: false, error: failText(j ? j.hresult : 0, { timedOut: !!(r && r.timedOut) }) };
  return { ok: true, removed: !!j.removed };
}

/** Chạy lịch ngay (Start-ScheduledTask). */
export async function runTask({ name, ps = defaultPs }) {
  const r = await ps(PS_RUN, { NHIP_TASK_NAME: name });
  const j = parseResult(r);
  if (!j || !j.ok) return { ok: false, error: failText(j ? j.hresult : 0, { timedOut: !!(r && r.timedOut) }) };
  return { ok: true };
}

/** Có đặt lịch thật được không. false kèm lý do: không phải Windows, thư mục có .git, hoặc Nhịp chạy với --data riêng. */
export function schedulable({ root, dataDir, platform = process.platform, exists = fs.existsSync } = {}) {
  if (platform !== 'win32') return { ok: false, reason: 'Báo thức đặt lịch bằng Windows, nên chỉ dùng được trên Windows.' };
  if (!root) return { ok: false, reason: 'Chưa biết thư mục cài của Nhịp.' };
  const join = isWinPath(String(root)) ? path.win32.join : path.join;
  if (exists(join(root, '.git'))) return { ok: false, reason: 'Đây là thư mục đang phát triển (có .git), nên Nhịp không đặt lịch thật ở đây.' };
  if (dataDir && normRoot(dataDir, { platform: 'x' }) !== normRoot(join(root, 'du-lieu'), { platform: 'x' })) {
    return { ok: false, reason: 'Nhịp đang dùng thư mục dữ liệu riêng (--data), nên không đặt lịch thật.' };
  }
  return { ok: true, reason: '' };
}

const blank = { name: '', root: '', fingerprint: '', state: 'none', error: null, nextRunAt: null };

async function machineNow() {
  try { const m = await import('./alarm.mjs'); return typeof m.machineId === 'function' ? m.machineId() : null; } catch { return null; }
}

/**
 * Lúc Nhịp khởi động, so cấu hình với lịch thật (thiết kế mục 8, luật 16–19). Trả cfg.task mới:
 *  - không đặt lịch được (không phải Windows, có .git, --data riêng): giữ nguyên;
 *  - khác máy hoặc tài khoản (cfg.machine ≠ dấu máy này): state 'other-machine', không đụng gì;
 *  - thư mục cũ trong cfg.task.root vẫn còn và khác thư mục này: đây là bản sao, state 'copy', không đặt lịch;
 *  - thư mục cũ đã mất (dời thư mục): xoá lịch cũ theo task.name đã lưu RỒI mới đặt lịch mới;
 *  - báo thức tắt: gỡ lịch của thư mục này nếu còn;
 *  - bật mà thiếu lịch hoặc lịch khác bản hiện tại: đặt lại; lịch bị tắt tay trong Windows: không tự bật, state 'disabled'.
 * exists, machine, build, sysRoot để kiểm thử.
 */
export async function reconcile({ root, dataDir, node, cfg, ps = defaultPs, now = Date.now(), platform = process.platform, exists = fs.existsSync, machine, build = windowsBuild() }) {
  const old = { ...blank, ...((cfg && cfg.task) || {}) };
  if (!schedulable({ root, dataDir, platform, exists }).ok) return old;
  const mine = machine === undefined ? await machineNow() : machine;
  if (cfg && cfg.machine && mine && cfg.machine !== mine) return { ...old, state: 'other-machine', error: null };

  const name = taskName(root);
  if (old.root && !sameRoot(old.root, root)) {
    const gone = !exists(path.win32.join(old.root, 'tools', 'alarm.mjs')) && !exists(path.join(old.root, 'tools', 'alarm.mjs'));
    if (!gone) return { ...old, state: 'copy', error: null };
    if (old.name) {
      const rm = await removeTask({ name: old.name, root: old.root, ps });
      if (!rm.ok) return { ...blank, root, state: 'error', error: rm.error };
    }
  }

  if (!cfg || !cfg.on) {
    const rm = await removeTask({ name, root, ps });
    if (!rm.ok) return { ...blank, root, name, state: 'error', error: rm.error };
    return { ...blank };
  }

  const cur = await readTask({ root, name, ps });
  if (cur.error) return { ...blank, name, root, state: 'error', error: cur.error };
  let want = '';
  try { want = taskPlan({ root, node, cfg, build, now }).fingerprint; } catch (e) { return { ...blank, name, root, state: 'error', error: `Chưa đặt được lịch: ${e.message}.` }; }
  if (cur.exists && !cur.enabled) return { name, root, fingerprint: cur.fingerprint, state: 'disabled', error: null, nextRunAt: null };
  if (cur.exists && cur.fingerprint === want && sameRoot(cur.target, root)) {
    return { name, root, fingerprint: cur.fingerprint, state: 'ok', error: null, nextRunAt: cur.nextRunAt };
  }
  const set = await setTask({ root, node, cfg, ps, now, build });
  if (!set.ok) return { name, root, fingerprint: set.fingerprint, state: 'error', error: set.error, nextRunAt: null };
  return { name, root, fingerprint: set.fingerprint, state: 'ok', error: null, nextRunAt: set.nextRunAt };
}
