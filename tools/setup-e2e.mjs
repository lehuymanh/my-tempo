/**
 * Kiểm thử trình cài một tệp trên Windows thật (Nhip-Setup-<bản>.exe của `npm run package -- --setup`):
 *   node tools/setup-e2e.mjs --exe <Nhip-Setup….exe> [--dir <thư mục cài thử>] [--giao-dien] [--khong-go-sach]
 *
 * Các bước (mỗi bước một dòng ✔ hoặc ✖; trượt một bước thì dừng, mã thoát 1):
 *  1. Cài im lặng vào --dir (mặc định thư mục tạm, KHÔNG BAO GIỜ là %LOCALAPPDATA%\Programs\Nhip): có runtime\node.exe, dấu nhận
 *     bản cài, mục Cài đặt → Ứng dụng của Inno, lối tắt Start Menu; không có Cai-dat-Nhip.cmd, Go-cai-dat-Nhip.cmd của gói zip.
 *  2. Mở Nhịp (tools\launch.mjs --khong-mo), máy chủ trả lời /api/health; ghi một ít "dữ liệu học" giả.
 *  3. Cài đè khi Nhịp đang chạy: trình cài tự tắt Nhịp (POST /api/shutdown), dữ liệu học còn nguyên.
 *  4. Mở lại, khoá một tệp ứng dụng bằng tiến trình khác (FileShare.None), gỡ im lặng: phải báo chưa xong (mã thoát khác 0),
 *     Nhịp đã tắt, mục Ứng dụng, lối tắt, unins000.exe còn nguyên để gỡ lại.
 *  5. Thả khoá, gỡ lại: mã 0, mục Ứng dụng, lối tắt, tệp ứng dụng đã hết; dữ liệu học và dấu nhận bản cài còn.
 *  6. Cài lại: thấy dữ liệu học cũ. Gỡ sạch (/CHEDO=sach): dữ liệu học vào Thùng rác, thư mục cài mất (--khong-go-sach: bỏ qua
 *     bước này và gỡ giữ dữ liệu).
 *  Lịch báo thức: trước bước 4 và trước bước 5 đặt một lịch Windows THẬT của bản cài thử (tools/lib/alarm-task.mjs, tên băm từ thư
 *     mục thử nên không đụng lịch của bản cài thật) cùng một hồ sơ trình duyệt giả của báo thức trong %TEMP%; trình gỡ phải gỡ lịch
 *     (cả khi lượt gỡ bị huỷ vì tệp khoá: lịch gỡ sau khi tắt Nhịp, TRƯỚC khi xoá tệp) và dọn hồ sơ, không động tới lịch khác.
 *  --giao-dien: gỡ bằng đường của người học (không /SILENT): bấm "Gỡ, giữ dữ liệu học" trong hộp thoại bằng UI Automation rồi
 *     đóng báo cáo cuối; kiểm cùng các điều như bước 5.
 *
 * Dùng bản thử (--setup-thu: "Nhịp TOEIC (thử)", AppId riêng) trên máy có bản cài thật, để lối tắt và mục Ứng dụng thật không bị
 * đụng. Máy CI sạch thì dùng bản thật.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { APP_GUID, TEST_GUID } from './lib/setup-iss.mjs';
import { runPs, startPs } from './lib/ps.mjs';
import { makePs, setTask, readTask, removeTask, taskName } from './lib/alarm-task.mjs';
import { cookieHeaderFor } from './lib/cookie.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (['giao-dien', 'khong-go-sach'].includes(k)) o[k] = true; else o[k] = argv[++i];
  }
  return o;
}

function ps(script) {
  const r = runPs(`[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false\n${script}`, { timeout: 600000 });
  return String(r.stdout || '').trim();
}
const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** Mục Cài đặt → Ứng dụng của Inno ({AppId}_is1): { DisplayName, InstallLocation, UninstallString } hoặc null. */
function appEntry(guid) {
  const t = ps(`$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{${guid}}_is1'
if (Test-Path -LiteralPath $k) { Get-ItemProperty -LiteralPath $k | Select-Object DisplayName, DisplayVersion, InstallLocation, UninstallString | ConvertTo-Json -Compress }`);
  return t ? JSON.parse(t) : null;
}
const programsDir = () => ps("[Environment]::GetFolderPath('Programs')");

function run(file, argv, { timeout = 600000, env = process.env } = {}) {
  const r = spawnSync(file, argv, { encoding: 'utf8', windowsHide: true, timeout, env });
  return r.status;
}

/** Mục trong Thùng rác có tên bắt đầu bằng prefix (Shell: thư mục đặc biệt 10). */
const inBin = (prefix) => ps(`foreach ($i in (New-Object -ComObject Shell.Application).NameSpace(10).Items()) { if ($i.Name.StartsWith(${psq(prefix)})) { $i.Name } }`).split(/\r?\n/).filter(Boolean);

async function health(dir, want = true, ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const port = readText(path.join(dir, 'du-lieu', '.cong'));
    const token = readText(path.join(dir, 'du-lieu', '.token'));
    let up = false;
    if (port && token) {
      try { const r = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { cookie: cookieHeaderFor(port, token) }, signal: AbortSignal.timeout(1500) }); up = r.status === 200 && (await r.json()).app === 'nhip-toeic'; } catch { up = false; }
    }
    if (up === want) return true;
    await sleep(500);
  }
  return false;
}

function openNhip(dir) {
  spawn(path.join(dir, 'runtime', 'node.exe'), [path.join(dir, 'tools', 'launch.mjs'), '--khong-mo'], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return health(dir, true);
}

const alarmPs = makePs();
const ALARM_CFG = { on: true, times: ['03:17'], days: [0, 1, 2, 3, 4, 5, 6] };
/** Đặt một lịch báo thức thật cho bản cài ở `dir` và một hồ sơ trình duyệt giả của báo thức trong %TEMP%. Trả { ok, name, profile, error }. */
async function placeAlarm(dir) {
  const r = await setTask({ root: dir, node: path.join(dir, 'runtime', 'node.exe'), cfg: ALARM_CFG, ps: alarmPs });
  const profile = path.join(os.tmpdir(), `nhip-bao-thuc-e2e${String(process.pid % 1000).padStart(3, '0')}zz`); // đúng dạng nhip-bao-thuc-<8 ký tự>
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'Preferences'), '{}');
  return { ...r, profile };
}
const alarmExists = async (dir) => (await readTask({ root: dir, ps: alarmPs })).exists;

/** Tiến trình khác khoá tệp (FileShare.None) như phần mềm diệt virus, trình soạn thảo. Trả hàm thả khoá. */
async function lockFile(file) {
  const child = startPs(`$f = [IO.File]::Open(${psq(file)}, 'Open', 'ReadWrite', 'None'); Write-Output 'da-khoa'; Start-Sleep -Seconds 600`, { stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('không khoá được tệp')), 30000);
    child.stdout.on('data', (d) => { if (String(d).includes('da-khoa')) { clearTimeout(t); resolve(); } });
  });
  return () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
}

/** Đường của người học: chạy unins000.exe không /SILENT, bấm nút trong hộp thoại bằng UI Automation, đóng báo cáo cuối. */
// Nút của hộp thoại gỡ (TaskDialog, nút dạng command link): AutomationId theo mã trả về, IDYES = 6 (giữ dữ liệu học),
// IDNO = 7 (gỡ sạch). Không tìm theo tên: chữ có dấu dễ lệch dạng chuẩn hoá giữa các bảng mã.
const BUTTON_ID = { giu: 'CommandLink_6', sach: 'CommandLink_7' };
function uninstallViaDialog(unins, mode, appTitle) {
  spawn(unins, [], { detached: true, stdio: 'ignore' }).unref();
  return ps(`Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$root = [Windows.Automation.AutomationElement]::RootElement
$isDlg = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
$byId = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::AutomationIdProperty, ${psq(BUTTON_ID[mode])})
$b = $null
$t0 = Get-Date
while (-not $b -and ((Get-Date) - $t0).TotalSeconds -lt 60) {
  foreach ($w in $root.FindAll([Windows.Automation.TreeScope]::Children, $isDlg)) { $x = $w.FindFirst([Windows.Automation.TreeScope]::Descendants, $byId); if ($x) { $b = $x } }
  if (-not $b) { Start-Sleep -Milliseconds 500 }
}
if (-not $b) { 'khong-thay-hop-thoai'; exit }
$b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
# Báo cáo cuối (MsgBox của lượt gỡ chạy lại): hộp thoại có chữ nhắc tên ứng dụng, bấm OK
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 300) {
  foreach ($w in $root.FindAll([Windows.Automation.TreeScope]::Children, $isDlg)) {
    foreach ($e in $w.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)) {
      if ($e.Current.ControlType -eq [Windows.Automation.ControlType]::Text -and $e.Current.Name.Contains(${psq(appTitle)}) -and -not $e.Current.Name.EndsWith('?')) {
        $e.Current.Name
        $ok = $w.FindFirst([Windows.Automation.TreeScope]::Descendants, (New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, 'OK')))
        if ($ok) { $ok.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() }
        exit
      }
    }
  }
  Start-Sleep -Milliseconds 500
}
'khong-thay-bao-cao'`);
}

async function main() {
  if (process.platform !== 'win32') { console.log('Chỉ chạy trên Windows.'); return 0; }
  const a = args(process.argv.slice(2));
  if (!a.exe || !fs.existsSync(a.exe)) { console.error('Cần --exe <Nhip-Setup….exe>'); return 1; }
  const exe = path.resolve(a.exe);
  const test = /-thu\.exe$/i.test(exe);
  const guid = test ? TEST_GUID : APP_GUID;
  const appTitle = test ? 'Nhịp TOEIC (thử)' : 'Nhịp TOEIC';
  const work = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-setup-e2e-'));
  const dir = path.resolve(a.dir || path.join(work, 'Nhip cài thử'));
  const real = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Nhip').toLowerCase();
  if (dir.toLowerCase() === real) { console.error('Không kiểm thử trên bản cài thật.'); return 1; }
  const lnk = path.join(programsDir(), `${appTitle}.lnk`);
  const unins = path.join(dir, 'unins000.exe');
  let fails = 0;
  const check = (ok, what) => { console.log(`${ok ? '✔' : '✖'} ${what}`); if (!ok) fails++; return ok; };
  const installArgs = (log) => ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/DIR=${dir}`, '/TASKS=', `/LOG=${path.join(work, log)}`];
  const userFile = path.join(dir, 'tai-lieu', 'buoi-thu', 'de-thu.txt');
  // LOCALAPPDATA riêng cho trình cài: bước sau cài (install.mjs) chép dữ liệu TOEIC Grader cũ ở %LOCALAPPDATA%\toeic-grader;
  // máy của người phát triển có thể có hàng GB ở đó, không chép vào bản cài thử
  const isoEnv = { ...process.env, LOCALAPPDATA: path.join(work, 'LocalAppData') };
  fs.mkdirSync(isoEnv.LOCALAPPDATA, { recursive: true });
  console.log(`Trình cài: ${exe}\nThư mục cài thử: ${dir}`);

  try {
    // 1. Cài
    let c = run(exe, installArgs('cai-1.log'), { env: isoEnv });
    check(c === 0, `cài im lặng (mã ${c})`);
    for (const f of ['index.html', 'runtime/node.exe', 'tools/launch.mjs', 'data/content.js', '.nhip-cai-dat.json', 'unins000.exe', 'content/sessions/README.md'])
      check(fs.existsSync(path.join(dir, f)), `có ${f}`);
    for (const f of ['Cai-dat-Nhip.cmd', 'Go-cai-dat-Nhip.cmd']) check(!fs.existsSync(path.join(dir, f)), `không có ${f} của gói zip`);
    const e = appEntry(guid);
    check(!!e && path.resolve(e.InstallLocation || '').toLowerCase() === dir.toLowerCase() && e.DisplayName === appTitle, `mục Cài đặt → Ứng dụng "${e && e.DisplayName}"`);
    check(fs.existsSync(lnk), `lối tắt Start Menu ${path.basename(lnk)}`);
    if (fails) return 1;

    // 2. Mở, ghi dữ liệu học giả
    check(await openNhip(dir), 'mở Nhịp: máy chủ trả lời /api/health');
    fs.mkdirSync(path.dirname(userFile), { recursive: true });
    fs.writeFileSync(userFile, 'tài liệu lớp của người học');
    const db = path.join(dir, 'du-lieu', 'nhip.db');

    // 3. Cài đè khi đang chạy
    c = run(exe, installArgs('cai-2.log'), { env: isoEnv });
    check(c === 0, `cài đè khi Nhịp đang chạy (mã ${c})`);
    check(await health(dir, false, 5000), 'trình cài đã tắt Nhịp trước khi chép');
    check(readText(userFile) === 'tài liệu lớp của người học' && fs.existsSync(db), 'dữ liệu học còn nguyên sau cài đè');
    if (fails) return 1;

    // 4. Gỡ khi còn tệp bị khoá
    check(await openNhip(dir), 'mở lại Nhịp');
    let alarm = await placeAlarm(dir);
    check(alarm.ok && await alarmExists(dir), `đặt lịch báo thức thật "${alarm.name}"${alarm.ok ? '' : `: ${alarm.error}`}`);
    const release = await lockFile(path.join(dir, 'index.html'));
    c = run(unins, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/LOG=${path.join(work, 'go-1.log')}`]);
    await sleep(2000);
    check(c !== 0, `gỡ khi có tệp bị khoá: báo chưa xong (mã ${c})`);
    check(await health(dir, false, 5000), 'Nhịp đã được tắt trước khi xoá');
    check(!(await alarmExists(dir)), 'lịch báo thức đã gỡ (gỡ sau khi tắt Nhịp, trước khi xoá tệp), dù lượt gỡ bị huỷ vì tệp khoá');
    check(!fs.existsSync(alarm.profile), 'hồ sơ trình duyệt của báo thức đã dọn');
    check(!!appEntry(guid), 'mục Cài đặt → Ứng dụng còn để gỡ lại');
    check(fs.existsSync(lnk), 'lối tắt còn');
    check(fs.existsSync(unins) && fs.existsSync(path.join(dir, 'unins000.dat')), 'unins000.exe, unins000.dat còn');
    check(fs.existsSync(path.join(dir, 'index.html')), 'tệp bị khoá còn đó (không báo gỡ xong sai)');
    check(readText(userFile) === 'tài liệu lớp của người học', 'dữ liệu học còn nguyên');
    await release();
    if (fails) return 1;

    // 5. Gỡ lại (đường im lặng hoặc đường của người học). Đặt lại lịch báo thức: gỡ xong không được còn lịch nào của bản cài này
    alarm = await placeAlarm(dir);
    check(alarm.ok && await alarmExists(dir), 'đặt lại lịch báo thức trước khi gỡ lại');
    if (a['giao-dien']) {
      const said = uninstallViaDialog(unins, 'giu', appTitle);
      check(/Đã gỡ/.test(said), `gỡ qua hộp thoại: báo cáo "${said.replace(/\s+/g, ' ').slice(0, 120)}"`);
      const t0 = Date.now();
      while (Date.now() - t0 < 60000 && (appEntry(guid) || fs.existsSync(unins))) await sleep(1000);
    } else {
      c = run(unins, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/LOG=${path.join(work, 'go-2.log')}`]);
      await sleep(2000);
      check(c === 0, `gỡ lại sau khi thả khoá (mã ${c})`);
    }
    check(!appEntry(guid), 'mục Cài đặt → Ứng dụng đã gỡ');
    check(!(await alarmExists(dir)), 'không còn lịch báo thức nào của bản cài này');
    check(!fs.existsSync(alarm.profile), 'không còn hồ sơ trình duyệt của báo thức');
    check(!fs.existsSync(lnk), 'lối tắt đã gỡ');
    for (const f of ['index.html', 'runtime', 'tools', 'js', 'unins000.exe']) check(!fs.existsSync(path.join(dir, f)), `đã xoá ${f}`);
    check(readText(userFile) === 'tài liệu lớp của người học' && fs.existsSync(db), 'dữ liệu học còn (gỡ giữ dữ liệu)');
    check(fs.existsSync(path.join(dir, '.nhip-cai-dat.json')), 'dấu nhận bản cài còn (cài lại nhận ra thư mục)');
    if (fails) return 1;

    // 6. Cài lại rồi gỡ sạch
    c = run(exe, installArgs('cai-3.log'), { env: isoEnv });
    check(c === 0 && fs.existsSync(path.join(dir, 'index.html')), `cài lại (mã ${c})`);
    check(readText(userFile) === 'tài liệu lớp của người học', 'cài lại thấy dữ liệu học cũ');
    const sach = !a['khong-go-sach'];
    if (sach) {
      // 6a. Dữ liệu học có đường dẫn quá dài cho Thùng rác: Windows sẽ xoá vĩnh viễn thay vì cho vào Thùng rác, nên trình gỡ
      //     phải không chuyển gì, báo lại (mã khác 0), giữ mục Ứng dụng để gỡ lại
      const deep = path.join(dir, 'tai-lieu', ...Array(3).fill('thu-muc-rat-dai-'.repeat(4)));
      fs.mkdirSync(deep, { recursive: true });
      fs.writeFileSync(path.join(deep, 'tep-sau.txt'), 'x');
      c = run(unins, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CHEDO=sach', `/LOG=${path.join(work, 'go-3a.log')}`]);
      await sleep(2000);
      check(c !== 0, `gỡ sạch khi dữ liệu học không vào được Thùng rác an toàn: báo chưa xong (mã ${c})`);
      check(fs.existsSync(path.join(deep, 'tep-sau.txt')) && readText(userFile) === 'tài liệu lớp của người học', 'dữ liệu học còn nguyên, không bị xoá vĩnh viễn');
      check(!!appEntry(guid) && fs.existsSync(unins), 'mục Ứng dụng, unins000.exe còn để gỡ lại');
      fs.rmSync(path.join(dir, 'tai-lieu', 'thu-muc-rat-dai-'.repeat(4)), { recursive: true, force: true });
    }
    // 6b. Gỡ sạch (hoặc gỡ giữ dữ liệu với --khong-go-sach)
    const before = new Set(inBin(`Dữ liệu học ${appTitle}`));
    c = run(unins, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', ...(sach ? ['/CHEDO=sach'] : []), `/LOG=${path.join(work, 'go-3.log')}`]);
    await sleep(2000);
    check(c === 0, `${sach ? 'gỡ sạch' : 'gỡ'} (mã ${c})`);
    check(!appEntry(guid) && !fs.existsSync(lnk), 'mục Ứng dụng, lối tắt đã gỡ');
    if (sach) {
      check(!fs.existsSync(dir), 'gỡ sạch: thư mục cài đã mất');
      const added = inBin(`Dữ liệu học ${appTitle}`).filter((n) => !before.has(n));
      check(added.length === 1, `dữ liệu học có thật trong Thùng rác: "${added[0] || 'không thấy'}"`);
    }
  } finally {
    // Dọn: tắt Nhịp thử nếu còn, gỡ bản thử còn sót (mục Ứng dụng, lối tắt), xoá thư mục tạm, lịch báo thức thử còn sót
    try { await removeTask({ name: taskName(dir), root: dir, ps: alarmPs }); } catch { /* bỏ qua */ }
    if (fs.existsSync(unins)) run(unins, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']);
    if (!a.dir) {
      console.log(`Nhật ký: ${work}`);
      if (!fails) try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* bỏ qua */ }
    }
  }
  console.log(fails ? `✖ ${fails} bước trượt` : '✔ cài → mở → cài đè → gỡ (tệp bị khoá) → gỡ lại → cài lại → gỡ: đạt');
  return fails ? 1 : 0;
}

const realp = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && realp(process.argv[1]).toLowerCase() === realp(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(`✖ ${e.stack || e.message}`); process.exitCode = 1; });
}
