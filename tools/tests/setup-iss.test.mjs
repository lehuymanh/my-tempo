/**
 * Trình cài một tệp Nhip-Setup.exe (tools/lib/setup-iss.mjs, tools/setup/nhip-setup.ps1, tools/package.mjs --setup):
 * - Script .iss: cài theo người dùng không cần quyền quản trị, đúng thư mục, kèm runtime\node.exe, lối tắt, giao diện tiếng Việt.
 * - Dữ liệu học (du-lieu, content\sessions, content\_inbox, tai-lieu) không bao giờ bị xoá khi cài đè, không bị gỡ khi giữ dữ liệu;
 *   gỡ sạch chỉ chuyển vào Thùng rác SAU KHI tệp ứng dụng đã hết, và kiểm trước (tránh Windows xoá vĩnh viễn thư mục quá lớn).
 * - Gỡ báo thật, gỡ lại được: còn tệp thì InitializeUninstall trả False (Inno giữ mục Ứng dụng, lối tắt, unins000.exe).
 * - Hộp thoại chọn giữ hay gỡ sạch không hẹn giờ, không có khiên UAC, nhãn tiếng Việt cả nút Huỷ.
 * - nhip-setup.ps1: chỉ ASCII, cùng danh sách dữ liệu học với install.mjs; tắt Nhịp không ở đây mà ở install.mjs --chi-tat
 *   (tools/tests/cai-dat-chac.test.mjs).
 * Chạy ở mọi nơi; trên Windows thêm: PowerShell phân tích được script, bước kiểm trước Thùng rác giữ nguyên dữ liệu khi đường dẫn
 * quá dài, và ISCC biên dịch được script (khi máy có Inno Setup 6). Cài → mở → gỡ thật: tools/setup-e2e.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setupIss, psAsPascal, numericVersion, pas, findIscc, APP_GUID, TEST_GUID, APP_DIRS, SETUP_PS1 } from '../lib/setup-iss.mjs';
import { buildSetup } from '../package.mjs';
import { USER_DATA } from '../install.mjs';
import { ROOT } from '../lib/content.mjs';

const isWin = process.platform === 'win32';
const PS1 = fs.readFileSync(SETUP_PS1, 'utf8');
const iss = (o = {}) => setupIss({ version: '2.3.0', stage: 'C:\\st\\Nhip', out: 'C:\\out', isl: 'C:\\b\\Vietnamese.isl', icon: 'C:\\st\\Nhip\\assets\\nhip.ico', ps1: PS1, ...o });
/** Một mục [Tên] của script .iss (tới mục kế tiếp). */
const section = (text, name) => {
  const i = text.indexOf(`\n[${name}]`);
  assert.ok(i >= 0, `có mục [${name}]`);
  const rest = text.slice(i + name.length + 3);
  const j = rest.search(/\n\[[A-Za-z]+\]\r?\n/);
  return j < 0 ? rest : rest.slice(0, j);
};
const winData = USER_DATA.map((d) => d.replace(/\//g, '\\'));

test('Script .iss: cài theo người dùng, không cần quyền quản trị, vào %LOCALAPPDATA%\\Programs\\Nhip, AppId cố định', () => {
  const t = iss();
  const s = section(t, 'Setup');
  assert.match(s, /^PrivilegesRequired=lowest$/m);
  assert.match(s, /^PrivilegesRequiredOverridesAllowed=$/m, 'không cho chọn cài cho mọi người (cần quyền quản trị)');
  assert.match(s, /^DefaultDirName=\{localappdata\}\\Programs\\Nhip$/m);
  assert.match(s, new RegExp(`^AppId=\\{\\{${APP_GUID}\\}$`, 'm'));
  assert.match(s, /^UninstallDisplayName=\{#AppName\}$/m);
  assert.match(t, /^#define AppName "Nhịp TOEIC"$/m);
  assert.match(s, /^OutputBaseFilename=Nhip-Setup-2\.3\.0$/m);
  assert.match(s, /^VersionInfoVersion=2\.3\.0\.0$/m);
  assert.match(section(t, 'Languages'), /Name: "vi"; MessagesFile: "compiler:Default\.isl,C:\\b\\Vietnamese\.isl"/);
  assert.match(t, /^; TỰ SINH bởi tools\/package\.mjs --setup/m);
});

test('Script .iss: tắt RedirectionGuard (Inno ≥ 6.7) để uv, Python của Nói & Viết chạy được từ trang cuối trình cài', () => {
  // Inno 6.7 bật RedirectionGuard cho Setup; tiến trình con ([Run] postinstall) thừa hưởng nên không đi qua được junction do
  // người dùng tạo, như %APPDATA%\uv\python\cpython-3.12-… mà engine\.venv trỏ tới: "untrusted mount point (os error 448)".
  const s = section(iss(), 'Setup');
  assert.match(s, /^#if Ver >= 0x06070000\r?\nRedirectionGuard=no\r?\n#endif$/m, 'chỉ khai báo khi ISCC biết directive này');
});

test('Script .iss: bản thử có tên, AppId, thư mục, tệp riêng (không đụng lối tắt, mục Ứng dụng của bản thật)', () => {
  const t = iss({ test: true });
  assert.notEqual(APP_GUID, TEST_GUID);
  assert.match(t, new RegExp(`AppId=\\{\\{${TEST_GUID}\\}`));
  assert.ok(!t.includes(APP_GUID));
  assert.match(t, /^#define AppName "Nhịp TOEIC \(thử\)"$/m);
  assert.match(t, /DefaultDirName=\{localappdata\}\\Programs\\Nhip-thu$/m);
  assert.match(t, /OutputBaseFilename=Nhip-Setup-2\.3\.0-thu$/m);
});

test('Script .iss: kèm runtime\\node.exe; lối tắt Start Menu, Desktop (tuỳ chọn) chạy tools\\launch.mjs; sau khi chép chạy install.mjs tại chỗ', () => {
  const t = iss();
  const icons = section(t, 'Icons');
  assert.match(icons, /Name: "\{userprograms\}\\\{#AppName\}"; Filename: "\{app\}\\runtime\\node\.exe"; Parameters: """\{app\}\\tools\\launch\.mjs"""/);
  assert.match(icons, /Name: "\{userdesktop\}\\\{#AppName\}".*Tasks: desktopicon/);
  assert.match(icons, /IconFilename: "\{app\}\\assets\\nhip\.ico"/);
  assert.match(section(t, 'Tasks'), /Name: "desktopicon"/);
  const run = section(t, 'Run');
  assert.match(run, /tools\\install\.mjs"" --target ""\{app\}"" --no-shortcuts --no-open"; .*Flags: runhidden waituntilterminated logoutput$/m,
    'install.mjs tại chỗ: dấu nhận bản cài, dữ liệu Grader cũ, dựng lại data\\content.js, MCP; không tạo lối tắt, mục Ứng dụng thứ hai');
  assert.match(run, /Description: "\{cm:MoNhip\}"; Flags: postinstall nowait skipifsilent/);
  assert.match(run, /Cai-dat-Noi-Viet\.cmd.*Flags: postinstall nowait skipifsilent shellexec unchecked/, 'Nói & Viết: ô tuỳ chọn, mặc định không đánh dấu');
});

test('Script .iss: cài đè không bao giờ xoá dữ liệu học hay bộ máy Nói & Viết đã cài; tệp giữ chỗ chỉ chép khi chưa có', () => {
  const t = iss();
  const del = section(t, 'InstallDelete');
  const names = [...del.matchAll(/Name: "\{app\}\\([^"]+)"/g)].map((m) => m[1].toLowerCase());
  assert.ok(names.length >= APP_DIRS.length);
  for (const n of names) {
    for (const d of winData) assert.ok(n !== d && !n.startsWith(`${d}\\`) && !d.startsWith(`${n}\\`), `[InstallDelete] không đụng ${d}: ${n}`);
    assert.ok(!n.startsWith('engine\\.venv') && n !== 'engine' && n !== 'content' && n !== 'data', `không xoá cả ${n}`);
  }
  assert.ok(names.includes('go-cai-dat-nhip.cmd') && names.includes('cai-dat-nhip.cmd'), 'bỏ hai tệp .cmd của gói zip cũ');
  const files = section(t, 'Files');
  assert.match(files, /Excludes: "\\data\\content\.js,\\content\\sessions\\README\.md,\\content\\_inbox\\README\.md,\\tai-lieu\\README\.md"/);
  assert.match(files, /DestDir: "\{app\}\\data"; Flags: onlyifdoesntexist$/m, 'data\\content.js của máy (dựng từ bài học) được giữ');
  for (const p of ['content\\sessions', 'content\\_inbox', 'tai-lieu']) {
    assert.ok(files.includes(`DestDir: "{app}\\${p}"; Flags: onlyifdoesntexist uninsneveruninstall`), `tệp giữ chỗ ${p}`);
  }
  assert.match(section(t, 'Code'), /function PrepareToInstall[\s\S]*StopNhip\(Dir, 'chạy lại trình cài', True\)/, 'tắt Nhịp đang chạy trước khi chép');
  assert.match(t, /RegDeleteKeyIncludingSubkeys\(HKCU, OLD_KEY\)/, 'gỡ mục Ứng dụng của bản cài từ zip (chỉ khi trỏ đúng thư mục này)');
  assert.match(t, /CompareText\(NoSlash\(Loc\), NoSlash\(ExpandConstant\('\{app\}'\)\)\) = 0/);
});

test('Script .iss: gỡ giữ dữ liệu học; gỡ sạch chỉ sau khi tệp ứng dụng đã hết; còn tệp thì báo và huỷ lượt gỡ (gỡ lại được)', () => {
  const code = section(iss(), 'Code');
  // Danh sách dữ liệu học trong Pascal khớp install.mjs
  const isUserData = code.match(/function IsUserData[\s\S]*?\nend;/)[0];
  for (const d of winData) assert.ok(isUserData.includes(`(L = '${d}')`) && isUserData.includes(`Pos('${d}\\', L) = 1`), `IsUserData có ${d}`);
  assert.match(code, /function IsKept\(const R: String; Wipe: Boolean\): Boolean;\s*begin\s*Result := IsUninstaller\(R\) or IsStage\(R\) or \(not Wipe and \(IsUserData\(R\) or \(Lowercase\(R\) = MARKER\)\)\);/,
    'thư mục gom còn sót giữ ở mọi chế độ gỡ');
  // Thư mục gom "Dữ liệu học …" còn sót (Thùng rác hỏng, trả về chỗ cũ cũng hỏng): Sweep chạy TRƯỚC ThungRac nên trước đây xoá vĩnh viễn nó
  assert.match(code, /STAGE_PREFIX = 'Dữ liệu học ';/);
  assert.match(code, /function IsStage\(const R: String\): Boolean;\s*begin\s*Result := Pos\(STAGE_PREFIX, R\) = 1;/);
  assert.match(code, /Stage := STAGE_PREFIX \+ APP_TITLE \+ ' '/, 'tên thư mục gom dùng đúng tiền tố IsStage nhận ra');
  assert.match(code, /function StageNote[\s\S]*FindFirst\(Dir \+ '\\' \+ STAGE_PREFIX \+ '\*', R\)/);
  assert.match(code, /function IsUninstaller[\s\S]*'\.exe'[\s\S]*'\.dat'[\s\S]*'\.msg'/, 'unins000.exe, .dat, .msg luôn giữ: Inno chỉ xoá khi lượt gỡ thành công');
  const body = code.match(/function DoUninstall[\s\S]*?\nend;/)[0];
  const at = (s) => { const i = body.indexOf(s); assert.ok(i >= 0, `DoUninstall có: ${s}`); return i; };
  // Thứ tự: tắt Nhịp → xoá tệp ứng dụng → còn sót thì dừng → (gỡ sạch) Thùng rác → xoá dấu nhận
  assert.ok(at("StopNhip(Dir, 'gỡ lại', False)") < at("Sweep(Dir, '', False)"));
  assert.ok(at("Sweep(Dir, '', False)") < at("CountLeft(Dir, '', False, N, First)"));
  assert.ok(at("if N > 0 then begin Say(StuckMsg(N, First), Interactive, True); Exit; end;") < at('-Viec ThungRac'));
  assert.ok(at('-Viec ThungRac') < at("Sweep(Dir, '', True)"));
  assert.match(body, /if Code = 6 then begin[\s\S]*Không có gì bị xoá[\s\S]*Exit;/, 'không an toàn để chuyển (quá lớn, đường dẫn dài): giữ nguyên, huỷ lượt gỡ');
  assert.match(body, /if \(Code <> 0\) and \(Code <> 5\) then begin[\s\S]*Không có gì bị xoá[\s\S]*Exit;/);
  assert.match(body, /if Code = 5 then begin[\s\S]*có thể đã bị xoá vĩnh viễn/, 'Windows báo xong mà không thấy trong Thùng rác: nói thật');
  assert.match(code, /function StuckMsg[\s\S]*Gỡ chưa xong[\s\S]*vẫn còn: khởi động lại máy rồi gỡ lại/);
  assert.match(code, /Result := DoUninstall\(CompareText\(ExpandConstant\('\{param:CHEDO\|giu\}'\), 'sach'\) = 0, False\);/, 'mặc định (/SILENT): giữ dữ liệu học');
});

test('Script .iss: hộp thoại gỡ không hẹn giờ, không có khiên UAC, ba nhãn tiếng Việt; chạy lại im lặng rồi tự báo kết quả', () => {
  const code = section(iss(), 'Code');
  const init = code.match(/function InitializeUninstall[\s\S]*?\nend;/)[0];
  const dlg = init.match(/TaskDialogMsgBox\(([\s\S]*?)\) of/)[1];
  assert.match(dlg, /MB_YESNOCANCEL, \['Gỡ, giữ dữ liệu học'[\s\S]*'Gỡ sạch \(dữ liệu học vào Thùng rác\)'[\s\S]*'Huỷ, chưa gỡ gì'\],\s*0$/,
    'tham số cuối là nút mang khiên UAC: 0 (không cần quyền quản trị); nhãn thứ ba thay chữ Cancel của Windows');
  assert.match(init, /IDYES: Mode := 'giu';\s*IDNO: Mode := 'sach';\s*else\s*Exit;/, 'Huỷ hoặc đóng hộp thoại: không gỡ gì');
  assert.match(init, /'\/SILENT \/NORESTART \/CHEDO=' \+ Mode \+ ' \/HOI=1/);
  assert.match(init, /\/HOI=1[^\n]*\n\s*'', SW_SHOW, ewNoWait, Code\)/, 'lượt hỏi thoát ngay: còn giữ unins000.dat thì lượt chạy lại không mở được ("Lỗi 32")');
  assert.match(init, /if Result then WriteReport\(Report, ReportIsError\);/);
  // Báo cáo cuối do tiến trình PowerShell tách riêng hiện (hộp thoại của chính lượt im lặng tự đóng khi Inno thoát)
  const wr = code.match(/procedure WriteReport[\s\S]*?\nend;/)[0];
  assert.match(wr, /SaveStringsToUTF8File\(ReportFile\(\), A, False\)/);
  assert.match(wr, /-Viec BaoCao -Tep "' \+ ReportFile\(\) \+ '"',\s*'', SW_HIDE, ewNoWait, Code\)/);
  assert.match(wr, /AddBackslash\(GetTempDir\(\)\) \+ 'Nhip-go-cai-dat\.ps1'/, 'script ở %TEMP%, không ở thư mục tạm Inno xoá khi thoát');
  assert.match(PS1, /MessageBoxOptions\]::DefaultDesktopOnly/);
  // Không có hộp thoại nào hẹn giờ trong phần Pascal (bỏ script PowerShell nhúng: -TimeoutSec của lệnh HTTP)
  const pascal = code.replace(/function SetupScript\(\)[\s\S]*?\nend;/, '');
  assert.ok(!/timeout|SetTimer/i.test(pascal), 'không hẹn giờ hộp thoại nào');
});

test('Script .iss: [Code] không có dòng bắt đầu bằng "[" (Inno hiểu là tiêu đề mục); chuỗi Pascal thoát đúng', () => {
  const code = section(iss(), 'Code');
  assert.deepEqual(code.split('\n').filter((l) => /^\s*\[/.test(l)), []);
  assert.equal(pas("it's"), "'it''s'");
  assert.equal(psAsPascal("a 'b'\r\nc\n"), "  S := S + 'a ''b''' + #13#10;\n  S := S + 'c' + #13#10;");
  assert.throws(() => psAsPascal('chữ có dấu'), /ASCII/);
  assert.equal(numericVersion('2.2.2'), '2.2.2.0');
  assert.equal(numericVersion('2.3.0-rc.1'), '2.3.0.0');
});

test('nhip-setup.ps1: chỉ ASCII, cùng danh sách dữ liệu học với install.mjs; không còn cách tắt Nhịp riêng (một chỗ: install.mjs --chi-tat)', () => {
  assert.ok(!/[^\x09\x0a\x0d\x20-\x7e]/.test(PS1), 'chỉ ASCII (Windows PowerShell 5.1 đọc tệp không BOM theo ANSI)');
  const list = PS1.match(/\$UserData = @\(([^)]*)\)/)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(list, winData);
  assert.match(PS1, /\[ValidateSet\('ThungRac', 'BaoCao', 'GoBaoThuc'\)\]/, 'ba việc, không còn -Viec Dung');
  for (const gone of ['Stop-Nhip', 'Stop-Leftovers', 'Get-TargetRoots', '/api/shutdown', 'Win32_Process', 'taskkill', 'nhip_token']) {
    assert.ok(!PS1.includes(gone), `không còn ${gone}: tắt Nhịp chỉ ở tools/install.mjs`);
  }
  // Thùng rác: kiểm trước, rồi mới chuyển, rồi kiểm lại có thật trong Thùng rác
  const mv = PS1.match(/function Move-ToTrash[\s\S]*?\n}\r?\n/)[0];
  assert.ok(mv.indexOf('Test-Recyclable') < mv.indexOf('::Recycle('), 'kiểm trước khi chuyển');
  assert.ok(mv.indexOf('::Recycle(') < mv.indexOf('Test-InBin'), 'kiểm lại sau khi chuyển');
  assert.match(mv, /\$why = Test-Recyclable \$stage\s*if \(\$why\) \{ \[Console\]::Error\.WriteLine\(\$why\); return 6 \}/);
  assert.match(PS1, /0x10 \| 0x40 \| 0x4000/, 'FOF_NOCONFIRMATION | FOF_ALLOWUNDO | FOF_WANTNUKEWARNING');
  assert.match(PS1, /NukeOnDelete -eq 1/);
});

test('buildSetup --iss-only: thư mục dựng theo danh sách cho phép, kèm runtime, không có tệp .cmd của gói zip; script có BOM', () => {
  const work = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-setup-'));
  try {
    const r = buildSetup({ root: ROOT, out: path.join(work, 'dist'), work: path.join(work, 'w'), issOnly: true, log: () => {} });
    const names = r.names.map((n) => n.replace(/^Nhip\//, ''));
    assert.ok(names.includes(`runtime/${path.basename(process.execPath)}`) && names.includes('runtime/LICENSE'));
    for (const f of ['Cai-dat-Nhip.cmd', 'Go-cai-dat-Nhip.cmd']) assert.ok(!names.includes(f), `không có ${f}`);
    for (const f of ['index.html', 'tools/install.mjs', 'tools/launch.mjs', 'tools/setup/nhip-setup.ps1', 'data/content.js', 'content/sessions/README.md', 'PHIEN-BAN.txt']) assert.ok(names.includes(f), f);
    assert.ok(!names.some((n) => /^du-lieu\//.test(n) || (/^(content\/sessions|content\/_inbox|tai-lieu)\//.test(n) && !/README\.md$/.test(n))), 'không mang dữ liệu học của máy dựng');
    assert.ok(fs.existsSync(path.join(r.stage, 'index.html')));
    const text = fs.readFileSync(r.iss, 'utf8');
    assert.equal(text.charCodeAt(0), 0xfeff, 'UTF-8 có BOM (Inno Setup đọc Unicode)');
    assert.ok(text.includes(`Source: "${r.stage}\\*"`));
    assert.match(fs.readFileSync(path.join(r.stage, 'PHIEN-BAN.txt'), 'utf8'), /trình cài một tệp/);
    assert.equal(fs.readFileSync(path.join(work, 'w', 'Vietnamese.isl'), 'utf8').charCodeAt(0), 0xfeff);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
});

test('nhip-setup.ps1 (Windows): PowerShell phân tích được; đường dẫn quá dài cho Thùng rác thì không chuyển, dữ liệu học nguyên chỗ', { skip: !isWin && 'chỉ Windows' }, () => {
  const parse = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${SETUP_PS1.replace(/'/g, "''")}', [ref]$null, [ref]$e); $e.Count`], { encoding: 'utf8', windowsHide: true });
  assert.equal(parse.stdout.trim(), '0', parse.stderr);
  const work = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-setup-ps-'));
  try {
    const deep = path.join(work, 'tai-lieu', ...Array(3).fill('thu-muc-rat-dai-'.repeat(4)));
    fs.mkdirSync(deep, { recursive: true });
    fs.writeFileSync(path.join(deep, 'tep.txt'), 'x');
    fs.mkdirSync(path.join(work, 'du-lieu'));
    fs.writeFileSync(path.join(work, 'du-lieu', 'nhip.db'), 'y');
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SETUP_PS1, '-Viec', 'ThungRac', '-Target', work, '-Ten', 'Du lieu hoc thu'], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
    assert.equal(r.status, 6, `${r.stdout}${r.stderr}`);
    assert.ok(fs.existsSync(path.join(deep, 'tep.txt')) && fs.existsSync(path.join(work, 'du-lieu', 'nhip.db')), 'dữ liệu học nguyên chỗ');
    assert.ok(!fs.existsSync(path.join(work, 'Du lieu hoc thu')), 'không để lại thư mục gom');
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
});

test('ISCC biên dịch được script (Windows có Inno Setup 6; chỉ kiểm cú pháp, không nén)', { skip: (!isWin || !findIscc()) && 'cần Windows và Inno Setup 6' }, () => {
  const work = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-iscc-'));
  try {
    const r = buildSetup({ root: ROOT, out: path.join(work, 'dist'), work: path.join(work, 'w'), issOnly: true, log: () => {} });
    const c = spawnSync(findIscc(), ['/Q', '/O-', r.iss], { encoding: 'utf8', windowsHide: true, timeout: 300000 });
    assert.equal(c.status, 0, `${c.stdout}${c.stderr}`);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
});

test('nhip-setup.ps1 -Viec GoBaoThuc: ngay sau BaoCao, kết thúc bằng exit; liệt kê theo tiền tố, so thư mục đích, chỉ thuộc tính đối tượng', () => {
  const i = PS1.indexOf("if ($Viec -eq 'GoBaoThuc') {");
  assert.ok(i > PS1.indexOf("if ($Viec -eq 'BaoCao') {"), 'sau khối BaoCao');
  assert.ok(i < PS1.indexOf('function Test-PathTooLongError'), 'trước mọi hàm và việc của Thùng rác');
  const blk = PS1.slice(i, PS1.indexOf('function Test-PathTooLongError'));
  assert.match(blk.trimEnd(), /exit \$code\r?\n}$/, 'kết thúc bằng exit');
  assert.ok(blk.includes("'Nhip TOEIC bao thuc'") && blk.includes('NHIP_TIEN_TO_BAO_THUC'), 'tiền tố cố định, đổi được khi kiểm thử');
  assert.ok(blk.includes("Get-ScheduledTask -TaskName ($prefix + '*')") && blk.includes('Unregister-ScheduledTask') && blk.includes('-TaskPath $t.TaskPath'));
  assert.ok(blk.includes('\\\\tools\\\\alarm\\.mjs') && blk.includes('ShortPath') && blk.includes('ToLowerInvariant') && blk.includes("TrimEnd('\\')"), 'chuẩn hoá: chữ thường, bỏ dấu \\ cuối, thêm 8.3');
  assert.ok(!/\.Message|\.Description|Out-String|schtasks/i.test(blk), 'không đọc chữ hiển thị của Windows');
  assert.ok(!/\bTaskName\s*-(?:eq|ceq)\b/.test(blk) && !blk.includes('taskName'), 'không tính lại tên lịch');
  assert.ok(blk.includes('nhip-bao-thuc-') && blk.includes('GetTempPath'), 'dọn hồ sơ trình duyệt của báo thức');
  assert.ok(!/\?\.|\?\?|&&|\|\|/.test(blk.replace(/'[^']*'/g, '')), 'cú pháp Windows PowerShell 5.1');
  assert.match(blk, /\$removed -gt 0[\s\S]*GetDirectories/, 'chỉ dọn hồ sơ khi đã gỡ được lịch');
});

test('Script .iss: gỡ lịch báo thức SAU khi tắt Nhịp, TRƯỚC khi xoá tệp, và cả ở nhánh thư mục cài không còn; hỏng chỉ ghi nhật ký', () => {
  const code = section(iss(), 'Code');
  const proc = code.match(/procedure RemoveAlarm\(const Dir: String\);[\s\S]*?\nend;/)[0];
  assert.match(proc, /RunHelper\('-Viec GoBaoThuc -Target "' \+ Dir \+ '"'\)/);
  assert.match(proc, /if Code <> 0 then Log\(/, 'hỏng chỉ ghi nhật ký');
  assert.ok(!/Exit|Say\(|MsgBox/.test(proc), 'không chặn việc gỡ, không hỏi người học');
  assert.ok(code.indexOf('procedure RemoveAlarm') > code.indexOf('function RunHelper') && code.indexOf('procedure RemoveAlarm') < code.indexOf('function DoUninstall'), 'khai báo trước khi dùng');
  const body = code.match(/function DoUninstall[\s\S]*?\nend;/)[0];
  const at = (x) => { const k = body.indexOf(x); assert.ok(k >= 0, `DoUninstall có: ${x}`); return k; };
  const lich = body.lastIndexOf('RemoveAlarm(Dir);');
  assert.ok(at("StopNhip(Dir, 'gỡ lại', False)") < lich, 'tắt Nhịp trước');
  assert.ok(at("if Msg <> '' then begin Say(Msg, Interactive, True); Exit; end;") < lich, 'không tắt được Nhịp thì chưa đụng lịch');
  assert.ok(body.lastIndexOf('RemoveAlarm(Dir);') < at("Sweep(Dir, '', False)"), 'lịch gỡ trước khi xoá tệp');
  // nhánh thư mục cài không còn
  assert.match(body, /if not DirExists\(Dir\) then begin[\s\S]*?RemoveAlarm\(Dir\);[\s\S]*?Result := True;[\s\S]*?Exit;[\s\S]*?end;/);
  assert.ok(body.indexOf('RemoveAlarm(Dir);') < at('if not IsNhipDir(Dir)'), 'nhánh thư mục mất đứng trước kiểm "có phải Nhịp"');
  assert.equal([...body.matchAll(/RemoveAlarm\(Dir\);/g)].length, 2, 'đúng hai chỗ: thư mục mất, và sau khi tắt Nhịp');
  // không nằm trong lượt cài, và không ở --chi-tat
  const prep = code.match(/function PrepareToInstall[\s\S]*?\nend;/)[0];
  assert.ok(!prep.includes('RemoveAlarm'), 'cập nhật không gỡ lịch');
  assert.equal([...code.matchAll(/RunHelper\('-Viec GoBaoThuc/g)].length, 1, 'chỉ một nơi gọi việc gỡ lịch (trong RemoveAlarm)');
});
