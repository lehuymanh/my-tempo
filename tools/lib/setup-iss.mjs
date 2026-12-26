/**
 * Trình cài một tệp cho Windows: script Inno Setup (.iss) của `Nhip-Setup-<phiên bản>.exe`, dựng bằng
 * `npm run package -- --setup` (tools/package.mjs → buildSetup). Thay cho cách giải nén zip rồi nhấp đúp Cai-dat-Nhip.cmd.
 *
 * - Cài theo người dùng, không cần quyền quản trị (PrivilegesRequired=lowest), vào %LOCALAPPDATA%\Programs\Nhip, kèm
 *   runtime\node.exe. Lối tắt "Nhịp TOEIC" (Start Menu, Desktop tuỳ chọn) chạy runtime\node.exe tools\launch.mjs như
 *   install.mjs; mục "Nhịp TOEIC" trong Cài đặt → Ứng dụng là của Inno (HKCU\…\Uninstall\{AppId}_is1). Giao diện tiếng Việt:
 *   engine/scripts/installer/Vietnamese.isl (dùng chung với trình cài Nói & Viết) + [Messages] riêng của Nhịp bên dưới.
 * - Tắt Nhịp đang chạy (trước khi cài đè, trước khi gỡ) ở MỘT chỗ: tools\install.mjs --chi-tat (POST /api/shutdown rồi tắt
 *   tiến trình còn sót, so cả đường dẫn 8.3), như trình cài zip, macOS. Cài đè: install.mjs của bản MỚI (bản cũ có thể chưa có
 *   --chi-tat) cùng các mô-đun nó nạp (SELF_FILES) được giải ra {tmp}\nhip-tat, chạy bằng runtime\node.exe đang cài (không có
 *   thì node.exe của gói). Gỡ: runtime\node.exe và tools\install.mjs trong thư mục cài (cùng bản với trình gỡ).
 * - Cài đè: trước khi chép, tắt Nhịp của đúng thư mục cài, xoá thư mục mã cũ (js, css, tools…) để không sót tệp của bản trước; KHÔNG BAO GIỜ đụng du-lieu\,
 *   content\sessions\, content\_inbox\, tai-lieu\ (tệp README giữ chỗ chỉ chép khi chưa có, data\content.js cũng vậy). Xong
 *   chạy tools\install.mjs tại chỗ (--no-shortcuts --no-open): ghi dấu nhận bản cài, chuyển dữ liệu TOEIC Grader cũ, dựng lại
 *   data\content.js từ bài học của máy, trỏ MCP tới Node kèm gói. Bản cài từ zip ở cùng thư mục: gỡ mục Ứng dụng cũ (NhipTOEIC)
 *   và Go-cai-dat-Nhip.cmd, để còn đúng một cách gỡ.
 * - Gỡ: hộp thoại "Gỡ, giữ dữ liệu học" / "Gỡ sạch (dữ liệu học vào Thùng rác)" / Huỷ (không hẹn giờ: hết giờ là bấm nút mặc
 *   định, có thể mất dữ liệu học). Rồi chạy lại chính trình gỡ ở chế độ /SILENT với lựa chọn đó: Inno chỉ hỏi "có chắc gỡ"
 *   SAU InitializeUninstall, mà việc xoá phải làm TRONG InitializeUninstall (chỉ ở đó mới huỷ được cả lượt gỡ). Lượt chạy lại:
 *   tắt Nhịp + tiến trình còn sót (install.mjs --chi-tat), gỡ lịch báo thức khỏi Windows (nhip-setup.ps1 -Viec GoBaoThuc: sau khi tắt
 *   Nhịp, trước khi xoá tệp, cả khi thư mục cài không còn; hỏng chỉ ghi nhật ký), xoá tệp ứng dụng (kể cả engine\.venv của Nói & Viết), giữ dữ liệu học và dấu nhận bản cài.
 *   Còn tệp không xoá được (bị khoá) thì báo đúng tệp đó và trả False: Inno huỷ lượt gỡ nên mục Ứng dụng, lối tắt, unins000.exe
 *   còn nguyên, khởi động lại máy rồi gỡ lại được. Gỡ sạch: sau khi tệp ứng dụng đã hết mới gom dữ liệu học vào một thư mục rồi
 *   chuyển vào Thùng rác (lỗi thì trả về chỗ cũ, báo lại, không xoá gì).
 * - Tham số dòng lệnh của unins000.exe: /SILENT hoặc /VERYSILENT (gỡ, giữ dữ liệu học, không hỏi); thêm /CHEDO=sach để gỡ
 *   sạch (dữ liệu học vào Thùng rác). /HOI=1 chỉ dùng nội bộ (lượt chạy lại sau hộp thoại: hiện báo cáo cuối).
 * - Mã thoát của unins000.exe khác 0 khi lượt gỡ bị huỷ (còn tệp, không tắt được Nhịp): kiểm thử tự động dựa vào đó.
 *
 * Chưa ký số: Windows SmartScreen cảnh báo (More info → Run anyway). Chi phí, lựa chọn: docs/trinh-cai-mot-tep.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SELF_FILES } from '../install.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SETUP_PS1 = path.resolve(HERE, '..', 'setup', 'nhip-setup.ps1');
export const VIETNAMESE_ISL = path.resolve(HERE, '..', '..', 'engine', 'scripts', 'installer', 'Vietnamese.isl');

/** AppId cố định của Nhịp (đổi là Windows coi như một ứng dụng khác: hai mục trong Cài đặt → Ứng dụng). */
export const APP_GUID = '7E4B2C1A-5D3F-4A8E-9B6C-2F1D0E8A7C35';
/** Bản thử (--setup-thu): tên, AppId, thư mục riêng, để kiểm thử cài → gỡ trên máy có bản cài thật mà không đụng tới nó. */
export const TEST_GUID = '7E4B2C1A-5D3F-4A8E-9B6C-2F1D0E8A7C36';

/** Tệp trình cài giải ra thư mục tạm để chạy install.mjs --chi-tat của bản mới (ExtractTemporaryFile tìm theo tên tệp: phải duy nhất trong gói). */
export const STOPPER_FILES = [...SELF_FILES.map((f) => f.replace(/\//g, '\\')), 'runtime\\node.exe'];

/** Thư mục mã của bản cài: xoá trước khi chép bản mới (không bao giờ là dữ liệu học). */
export const APP_DIRS = ['assets', 'css', 'js', 'tools', 'docs', 'content\\schema', 'content\\examples', 'engine\\src', '.claude\\skills\\them-bai-hoc'];
/** Tệp của gói zip cũ không còn dùng với trình cài này. */
export const ZIP_ONLY_FILES = ['Cai-dat-Nhip.cmd', 'Go-cai-dat-Nhip.cmd'];
/** Tệp giữ chỗ trong vùng dữ liệu học: chỉ chép khi chưa có, không bao giờ gỡ. */
export const PLACEHOLDERS = ['content\\sessions\\README.md', 'content\\_inbox\\README.md', 'tai-lieu\\README.md'];

/** Chuỗi Pascal: nháy đơn nhân đôi. */
export const pas = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** Script PowerShell thành thân hàm Pascal trả về nội dung (chỉ ASCII: SaveStringToFile ghi AnsiString). */
export function psAsPascal(text) {
  if (/[^\x09\x0a\x0d\x20-\x7e]/.test(text)) throw new Error('nhip-setup.ps1 phải chỉ có ký tự ASCII');
  return text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').map((l) => `  S := S + ${pas(l)} + #13#10;`).join('\n');
}

/** Số phiên bản Windows (VersionInfoVersion chỉ nhận số: 2.2.2-rc.1 → 2.2.2.0). */
export function numericVersion(v) {
  const n = String(v).split(/[^0-9.]/)[0].split('.').filter(Boolean).slice(0, 4).map(Number);
  while (n.length < 4) n.push(0);
  return n.join('.');
}

/**
 * Nội dung script .iss. stage: thư mục đã dựng (cây tệp của bản cài, gốc là thư mục Nhip); out: nơi ghi Setup.exe;
 * isl: tệp Vietnamese.isl (có BOM); icon: assets\nhip.ico; ps1: nội dung tools/setup/nhip-setup.ps1; test: bản thử.
 */
export function setupIss({ version, stage, out, isl, icon, ps1, arch = 'x64', test = false }) {
  const appName = test ? 'Nhịp TOEIC (thử)' : 'Nhịp TOEIC';
  const guid = test ? TEST_GUID : APP_GUID;
  const dirName = test ? 'Nhip-thu' : 'Nhip';
  const base = `Nhip-Setup-${version}${arch === 'x64' ? '' : `-${arch}`}${test ? '-thu' : ''}`;
  const archs = arch === 'arm64' ? 'arm64' : 'x64compatible';
  const q = (s) => s.replace(/"/g, '""');
  return `; TỰ SINH bởi tools/package.mjs --setup (tools/lib/setup-iss.mjs): không sửa tay.
; Trình cài một tệp của Nhịp TOEIC ${version}. Dựng: npm run package -- --setup (cần Inno Setup 6: winget install JRSoftware.InnoSetup).
#define AppName "${q(appName)}"
#define AppVersion "${q(version)}"

[Setup]
AppId={{${guid}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Nhịp
VersionInfoVersion=${numericVersion(version)}
VersionInfoDescription=Trình cài {#AppName}
DefaultDirName={localappdata}\\Programs\\${dirName}
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableWelcomePage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=
; Inno 6.7 bật RedirectionGuard cho Setup và tiến trình con thừa hưởng: Cai-dat-Noi-Viet.cmd, Nhịp mở từ trang cuối không đi
; qua được junction do người dùng tạo (uv: %APPDATA%\\uv\\python\\cpython-3.12-… mà engine\\.venv trỏ tới) → os error 448.
; Trình cài chạy theo người dùng, không nâng quyền, nên cơ chế chống leo thang đặc quyền này không bảo vệ thêm gì.
#if Ver >= 0x06070000
RedirectionGuard=no
#endif
ArchitecturesAllowed=${archs}
ArchitecturesInstallIn64BitMode=${archs}
MinVersion=10.0
OutputDir=${out}
OutputBaseFilename=${base}
SetupIconFile=${icon}
UninstallDisplayIcon={app}\\assets\\nhip.ico
UninstallDisplayName={#AppName}
Compression=lzma2/ultra64
SolidCompression=yes
LZMAUseSeparateProcess=yes
; Nhịp đang chạy thì PrepareToInstall tắt nó (lưu dữ liệu đàng hoàng); Restart Manager chỉ là dự phòng
CloseApplications=yes
RestartApplications=no
WizardStyle=modern
ShowLanguageDialog=no
SetupLogging=yes

[Languages]
Name: "vi"; MessagesFile: "compiler:Default.isl,${isl}"

[Messages]
; Riêng của Nhịp (Vietnamese.isl viết cho trình cài Nói & Viết)
SetupAppRunningError=%1 đang chạy.%n%nĐóng các thẻ trình duyệt đang mở Nhịp rồi bấm OK để tiếp tục, hoặc Hủy để thoát.
UninstallAppRunningError=%1 đang chạy.%n%nĐóng các thẻ trình duyệt đang mở Nhịp rồi bấm OK để tiếp tục, hoặc Hủy để thoát.
WelcomeLabel2=Chương trình sẽ cài [name/ver] lên máy này. Dữ liệu học, bài học và tài liệu lớp đã có được giữ nguyên.
FinishedLabel=Đã cài xong [name]. Từ lần sau, mở bằng lối tắt "[name]" ở Start Menu hoặc trên Desktop.
FinishedLabelNoIcons=Đã cài xong [name].
ConfirmUninstall=Gỡ %1 khỏi máy này? Dữ liệu học của bạn được giữ lại.
UninstalledAll=Đã gỡ xong %1.
UninstalledMost=Đã gỡ %1.%n%nMột vài mục không xoá được, bạn có thể tự xoá.

[CustomMessages]
vi.MoNhip=Mở {#AppName} ngay
vi.CaiNoiViet=Cài thêm Nói & Viết (tuỳ chọn: cần mạng, tải khoảng 600 MB; làm sau cũng được)
vi.DungCai=Đang tắt Nhịp đang chạy...
vi.DungNoiDung=Đang dựng lại nội dung lớp...

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[InstallDelete]
; Mã của bản trước: xoá hẳn để không sót tệp đã bỏ. Dữ liệu học (du-lieu, content\\sessions, content\\_inbox, tai-lieu) và bộ
; máy Nói & Viết đã cài (engine\\.venv) không nằm trong danh sách này.
${APP_DIRS.map((d) => `Type: filesandordirs; Name: "{app}\\${d}"`).join('\n')}
${ZIP_ONLY_FILES.map((f) => `Type: files; Name: "{app}\\${f}"`).join('\n')}

[Files]
; Giải ra thư mục tạm khi cài đè (PrepareToInstall: tắt Nhịp bằng install.mjs --chi-tat của bản mới). Đặt đầu tiên: nén liền khối
; (SolidCompression) thì tệp ở đầu giải nhanh, không phải giải cả gói
${STOPPER_FILES.map((f) => `Source: "${stage}\\${f}"; DestDir: "{tmp}"; Flags: dontcopy`).join('\n')}
Source: "${stage}\\*"; DestDir: "{app}"; Excludes: "\\data\\content.js,${PLACEHOLDERS.map((p) => `\\${p}`).join(',')}"; Flags: ignoreversion recursesubdirs createallsubdirs
; data\\content.js đã có là bản dựng từ bài học của máy: giữ, tools\\install.mjs dựng lại sau khi chép
Source: "${stage}\\data\\content.js"; DestDir: "{app}\\data"; Flags: onlyifdoesntexist
${PLACEHOLDERS.map((p) => `Source: "${stage}\\${p}"; DestDir: "{app}\\${path.win32.dirname(p)}"; Flags: onlyifdoesntexist uninsneveruninstall`).join('\n')}

[Icons]
Name: "{userprograms}\\{#AppName}"; Filename: "{app}\\runtime\\node.exe"; Parameters: """{app}\\tools\\launch.mjs"""; WorkingDir: "{app}"; IconFilename: "{app}\\assets\\nhip.ico"; Comment: "Sổ học TOEIC"; Flags: runminimized
Name: "{userdesktop}\\{#AppName}"; Filename: "{app}\\runtime\\node.exe"; Parameters: """{app}\\tools\\launch.mjs"""; WorkingDir: "{app}"; IconFilename: "{app}\\assets\\nhip.ico"; Comment: "Sổ học TOEIC"; Flags: runminimized; Tasks: desktopicon

[Run]
Filename: "{app}\\runtime\\node.exe"; Parameters: """{app}\\tools\\install.mjs"" --target ""{app}"" --no-shortcuts --no-open"; WorkingDir: "{app}"; StatusMsg: "{cm:DungNoiDung}"; Flags: runhidden waituntilterminated logoutput
Filename: "{app}\\runtime\\node.exe"; Parameters: """{app}\\tools\\launch.mjs"""; WorkingDir: "{app}"; Description: "{cm:MoNhip}"; Flags: postinstall nowait skipifsilent runminimized
Filename: "{app}\\Cai-dat-Noi-Viet.cmd"; WorkingDir: "{app}"; Description: "{cm:CaiNoiViet}"; Flags: postinstall nowait skipifsilent shellexec unchecked

[Code]
const
  APP_TITLE = ${pas(appName)};
  OLD_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NhipTOEIC';
  MARKER = '.nhip-cai-dat.json';
  { Tiền tố thư mục gom dữ liệu học khi gỡ sạch (giống trashUserData của install.mjs) }
  STAGE_PREFIX = 'Dữ liệu học ';

var
  Report: String;
  ToReportFile, ReportIsError: Boolean;
  PrevRun0, PrevRun1: Boolean;

{ ---------- Dùng chung ---------- }

{ tools/setup/nhip-setup.ps1, nhúng nguyên văn: trình gỡ chạy được cả khi thư mục cài đã mất tools\\ }
function SetupScript(): String;
var
  S: String;
begin
  S := '';
${psAsPascal(ps1)}
  Result := S;
end;

{ Chạy nhip-setup.ps1 (ghi ra thư mục tạm, chạy xong dọn ngay). Trả mã thoát; -1 khi không chạy được PowerShell. }
function RunHelper(const Args: String): Integer;
var
  F: String;
  Code: Integer;
begin
  F := ExpandConstant('{tmp}\\nhip-setup.ps1');
  SaveStringToFile(F, SetupScript(), False);
  try
    if Exec(ExpandConstant('{sys}\\WindowsPowerShell\\v1.0\\powershell.exe'),
        '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + F + '" ' + Args, '', SW_HIDE, ewWaitUntilTerminated, Code) then
      Result := Code
    else
      Result := -1;
  finally
    DeleteFile(F);
  end;
end;

function NoSlash(const P: String): String;
begin
  Result := RemoveBackslashUnlessRoot(P);
end;

function FileText(const F: String): String;
var
  A: AnsiString;
begin
  Result := '';
  if LoadStringFromFile(F, A) then Result := String(A);
end;

{ Thư mục là bản cài Nhịp: có dấu nhận bản cài, hoặc đúng cấu trúc của Nhịp (bản cài từ zip trước khi có dấu). }
function IsNhipDir(const Dir: String): Boolean;
begin
  Result := (Pos('"nhip-toeic"', FileText(Dir + '\\' + MARKER)) > 0)
    or ((Pos('"nhip-toeic"', FileText(Dir + '\\package.json')) > 0) and FileExists(Dir + '\\index.html'));
end;

function DirIsEmpty(const Dir: String): Boolean;
var
  R: TFindRec;
begin
  Result := True;
  if FindFirst(Dir + '\\*', R) then
  try
    repeat
      if (R.Name <> '.') and (R.Name <> '..') then begin Result := False; Break; end;
    until not FindNext(R);
  finally
    FindClose(R);
  end;
end;

{ Câu báo Nhịp đang chạy mà không tắt được (mã 3, 4 của install.mjs --chi-tat), như runningMsg của install.mjs. }
function RunningMsg(Code: Integer; const Next: String): String;
begin
  if Code = 3 then
    Result := 'Nhịp đang mở bằng bản cũ có cửa sổ riêng. Đóng cửa sổ Nhịp (cửa sổ đen) rồi ' + Next + '.'
  else
    Result := 'Nhịp đang chạy ngầm và chưa tắt được. Đóng các thẻ trình duyệt đang mở Nhịp (hoặc khởi động lại máy) rồi ' + Next + '.';
end;

{ Chạy Node với install.mjs --chi-tat cho thư mục Dir (thư mục làm việc: thư mục tạm, không giữ thư mục cài). Trả mã thoát của
  install.mjs (0 đã tắt hoặc không chạy, 3 bản cũ có cửa sổ riêng, 4 không tắt được); -1 không chạy được; -2 thiếu tệp. }
function RunStopper(const Node, Script, Dir: String): Integer;
var
  Code: Integer;
begin
  if (Node = '') or (Script = '') or not FileExists(Node) or not FileExists(Script) then begin
    Result := -2;
    Exit;
  end;
  if Exec(Node, '"' + Script + '" --chi-tat --target "' + Dir + '"', GetTempDir(), SW_HIDE, ewWaitUntilTerminated, Code) then
    Result := Code
  else
    Result := -1;
end;

{ Trình cài: giải một tệp của gói ra thư mục tạm rồi chép vào chỗ của nó trong thư mục nhip-tat. }
function PlaceTemp(const Name, Dest: String): Boolean;
begin
  ExtractTemporaryFile(Name);
  Result := FileCopy(ExpandConstant('{tmp}\\') + Name, Dest, False);
end;

{ Trình cài: install.mjs của BẢN MỚI cùng các mô-đun nó nạp, giải ra thư mục tạm nhip-tat (bản đã cài có thể là bản cũ chưa có
  --chi-tat). Trả đường dẫn install.mjs; rỗng khi không giải được. }
function NewStopper(): String;
var
  D: String;
begin
  Result := '';
  D := ExpandConstant('{tmp}\\nhip-tat');
  try
    ForceDirectories(D + '\\lib');
${SELF_FILES.map((f) => { const n = f.split('/').pop(); return `    if not PlaceTemp(${pas(n)}, D + ${pas(f === 'tools/install.mjs' ? `\\${n}` : `\\lib\\${n}`)}) then Exit;`; }).join('\n')}
    Result := D + '\\install.mjs';
  except
    Log('Không giải được install.mjs của bản mới: ' + GetExceptionMessage);
  end;
end;

{ Trình cài: Node chạy install.mjs: runtime\\node.exe của bản đang cài nếu có, không thì node.exe của gói (giải ra thư mục tạm). }
function SetupNode(const Dir: String): String;
begin
  Result := Dir + '\\runtime\\node.exe';
  if FileExists(Result) then Exit;
  Result := '';
  try
    ExtractTemporaryFile('node.exe');
    Result := ExpandConstant('{tmp}\\node.exe');
  except
    Log('Không giải được node.exe: ' + GetExceptionMessage);
  end;
end;

{ Tắt Nhịp của đúng thư mục này (install.mjs --chi-tat). Installing: trình cài (install.mjs bản mới, giải ra thư mục tạm); không
  thì trình gỡ (runtime\\node.exe, tools\\install.mjs trong thư mục cài, cùng bản với trình gỡ). Rỗng khi đã tắt hoặc không chạy;
  còn lại là câu báo lỗi. Thiếu Node hay install.mjs (thư mục cài hỏng) thì bỏ qua: Restart Manager là dự phòng. }
function StopNhip(const Dir, Next: String; Installing: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if Installing then
    Code := RunStopper(SetupNode(Dir), NewStopper(), Dir)
  else
    Code := RunStopper(Dir + '\\runtime\\node.exe', Dir + '\\tools\\install.mjs', Dir);
  if (Code = 3) or (Code = 4) then Result := RunningMsg(Code, Next)
  else if Code <> 0 then Log('install.mjs --chi-tat: mã ' + IntToStr(Code) + ' (bỏ qua, Restart Manager là dự phòng)');
end;

{ ---------- Cài ---------- }

{ Gỡ lịch báo thức của đúng thư mục cài này khỏi Windows (nhip-setup.ps1 -Viec GoBaoThuc: liệt kê lịch theo tiền tố tên, so thư mục
  đích với thư mục cài). Làm SAU khi đã tắt Nhịp, TRƯỚC khi xoá tệp. Hỏng thì chỉ ghi nhật ký, không chặn việc gỡ. }
procedure RemoveAlarm(const Dir: String);
var
  Code: Integer;
begin
  Code := RunHelper('-Viec GoBaoThuc -Target "' + Dir + '"');
  if Code <> 0 then Log('Gỡ lịch báo thức: mã ' + IntToStr(Code) + ' (bỏ qua, việc gỡ vẫn tiếp tục)');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Dir: String;
begin
  Result := '';
  Dir := NoSlash(ExpandConstant('{app}'));
  if not DirExists(Dir) or DirIsEmpty(Dir) then Exit;
  if not IsNhipDir(Dir) then begin
    Result := Dir + ' đã có tệp khác (không phải Nhịp). Chọn thư mục khác bằng tham số /DIR="...".';
    Exit;
  end;
  if DirExists(Dir + '\\.git') then begin
    Result := Dir + ' là kho mã nguồn (có .git), không phải bản cài: không cài đè lên nó.';
    Exit;
  end;
  WizardForm.PreparingLabel.Caption := CustomMessage('DungCai');
  Result := StopNhip(Dir, 'chạy lại trình cài', True);
end;

{ Bản cài từ zip ở đúng thư mục này có mục Ứng dụng riêng (NhipTOEIC, gỡ bằng Go-cai-dat-Nhip.cmd): gỡ mục đó, chỉ còn mục của Inno. }
procedure RemoveZipEntry();
var
  Loc: String;
begin
  if RegQueryStringValue(HKCU, OLD_KEY, 'InstallLocation', Loc)
    and (CompareText(NoSlash(Loc), NoSlash(ExpandConstant('{app}'))) = 0) then
    RegDeleteKeyIncludingSubkeys(HKCU, OLD_KEY);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then RemoveZipEntry();
end;

{ Chống chạy song song launch.mjs (mục 0) và Cai-dat-Noi-Viet.cmd (mục 1) ở trang cuối: chọn mục này thì bỏ chọn mục kia. }
procedure RunListClickCheck(Sender: TObject);
begin
  if WizardForm.RunList.Items.Count < 2 then Exit;
  if WizardForm.RunList.Checked[1] and not PrevRun1 then
    WizardForm.RunList.Checked[0] := False
  else if WizardForm.RunList.Checked[0] and not PrevRun0 then
    WizardForm.RunList.Checked[1] := False;
  PrevRun0 := WizardForm.RunList.Checked[0];
  PrevRun1 := WizardForm.RunList.Checked[1];
end;

procedure InitializeWizard();
begin
  WizardForm.RunList.OnClickCheck := @RunListClickCheck;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if (CurPageID = wpFinished) and (WizardForm.RunList.Items.Count >= 2) then begin
    PrevRun0 := WizardForm.RunList.Checked[0];
    PrevRun1 := WizardForm.RunList.Checked[1];
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = wpFinished) and (WizardForm.RunList.Items.Count >= 2)
    and WizardForm.RunList.Checked[0] and WizardForm.RunList.Checked[1] then
    WizardForm.RunList.Checked[0] := False;
end;

{ ---------- Gỡ ---------- }

{ Đường dẫn tương đối (chữ thường, dấu \\) thuộc dữ liệu học. }
function IsUserData(const R: String): Boolean;
var
  L: String;
begin
  L := Lowercase(R);
  Result := (L = 'du-lieu') or (Pos('du-lieu\\', L) = 1)
    or (L = 'content\\sessions') or (Pos('content\\sessions\\', L) = 1)
    or (L = 'content\\_inbox') or (Pos('content\\_inbox\\', L) = 1)
    or (L = 'tai-lieu') or (Pos('tai-lieu\\', L) = 1);
end;

{ Trình gỡ của Inno (unins000.exe, .dat, .msg ở gốc thư mục cài): Inno tự xoá khi lượt gỡ thành công; lỗi thì phải còn để gỡ lại. }
function IsUninstaller(const R: String): Boolean;
var
  L: String;
begin
  L := Lowercase(R);
  Result := (Pos('\\', L) = 0) and (Pos('unins', L) = 1)
    and ((ExtractFileExt(L) = '.exe') or (ExtractFileExt(L) = '.dat') or (ExtractFileExt(L) = '.msg'));
end;

{ Được giữ ở lượt này: trình gỡ của Inno luôn; dữ liệu học và dấu nhận bản cài khi không gỡ sạch. }
{ Thư mục gom còn sót từ lượt gỡ sạch hỏng trước (Thùng rác hỏng mà trả về chỗ cũ cũng hỏng, máy tắt giữa chừng): dữ liệu học.
  Sweep chạy trước ThungRac, nên phải giữ nó ở mọi chế độ gỡ, kể cả gỡ sạch. }
function IsStage(const R: String): Boolean;
begin
  Result := Pos(STAGE_PREFIX, R) = 1;
end;

function IsKept(const R: String; Wipe: Boolean): Boolean;
begin
  Result := IsUninstaller(R) or IsStage(R) or (not Wipe and (IsUserData(R) or (Lowercase(R) = MARKER)));
end;

{ Thư mục chứa thứ được giữ (gốc, content khi giữ dữ liệu học): không xoá cả cây, đi vào từng mục. }
function HoldsKept(const R: String; Wipe: Boolean): Boolean;
begin
  Result := (R = '') or (not Wipe and (Lowercase(R) = 'content'));
end;

function DeleteWithRetry(const F: String): Boolean;
var
  I: Integer;
begin
  Result := DeleteFile(F) or not FileExists(F);
  I := 0;
  while not Result and (I < 5) do begin
    Sleep(300);
    Result := DeleteFile(F) or not FileExists(F);
    I := I + 1;
  end;
end;

{ Xoá mọi thứ không được giữ trong Dir (đường dẫn tương đối Rel). Cây không chứa gì được giữ thì DelTree một lượt (engine\\.venv
  của Nói & Viết có hàng chục nghìn tệp), rồi đi lại để đếm phần còn sót. }
procedure Sweep(const Dir, Rel: String; Wipe: Boolean);
var
  R: TFindRec;
  P, PR: String;
begin
  if not FindFirst(Dir + '\\*', R) then Exit;
  try
    repeat
      if (R.Name <> '.') and (R.Name <> '..') then begin
        P := Dir + '\\' + R.Name;
        if Rel = '' then PR := R.Name else PR := Rel + '\\' + R.Name;
        if not IsKept(PR, Wipe) then begin
          if (R.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then begin
            if not HoldsKept(PR, Wipe) then DelTree(P, True, True, True);
            if DirExists(P) then begin
              Sweep(P, PR, Wipe);
              RemoveDir(P);
            end;
          end else
            DeleteWithRetry(P);
        end;
      end;
    until not FindNext(R);
  finally
    FindClose(R);
  end;
end;

{ Tệp còn sót (không được giữ): đếm và nhớ tệp đầu tiên để báo. }
procedure CountLeft(const Dir, Rel: String; Wipe: Boolean; var N: Integer; var First: String);
var
  R: TFindRec;
  PR: String;
begin
  if not FindFirst(Dir + '\\*', R) then Exit;
  try
    repeat
      if (R.Name <> '.') and (R.Name <> '..') then begin
        if Rel = '' then PR := R.Name else PR := Rel + '\\' + R.Name;
        if not IsKept(PR, Wipe) then begin
          if (R.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0 then
            CountLeft(Dir + '\\' + R.Name, PR, Wipe, N, First)
          else begin
            N := N + 1;
            if First = '' then First := PR;
          end;
        end;
      end;
    until not FindNext(R);
  finally
    FindClose(R);
  end;
end;

{ Xoá thư mục rỗng còn lại (không xoá chính Dir). }
procedure PruneEmpty(const Dir: String);
var
  R: TFindRec;
begin
  if not FindFirst(Dir + '\\*', R) then Exit;
  try
    repeat
      if (R.Name <> '.') and (R.Name <> '..') and ((R.Attributes and FILE_ATTRIBUTE_DIRECTORY) <> 0) then begin
        PruneEmpty(Dir + '\\' + R.Name);
        RemoveDir(Dir + '\\' + R.Name);
      end;
    until not FindNext(R);
  finally
    FindClose(R);
  end;
end;

{ Tệp kết quả cho lượt hỏi (dòng 1: xong | loi; các dòng sau: câu báo). UTF-8 có BOM: LoadStringsFromFile đọc đúng chữ có dấu. }
function ReportFile(): String;
begin
  Result := AddBackslash(GetTempDir()) + 'Nhip-go-cai-dat-ket-qua.txt';
end;

{ Báo cáo cuối của lượt gỡ chạy lại sau hộp thoại: một tiến trình PowerShell tách riêng (nhip-setup.ps1 -Viec BaoCao) hiện nó.
  Không dùng MsgBox của chính lượt này: hộp thoại đó tự đóng sau một hai giây khi Inno chuẩn bị thoát (đã gặp với Inno 6.7, chế
  độ /SILENT), người học không kịp đọc. Lượt hỏi ban đầu cũng không chờ để tự báo được: nó giữ unins000.dat mở, lượt chạy lại
  không mở được tệp đó ("Lỗi 32"). Script ghi ở %TEMP%, không ở thư mục tạm riêng của Inno: Inno xoá thư mục đó ngay khi thoát.
  (Trong chú thích Pascal không viết dấu ngoặc nhọn: dấu đóng sẽ kết thúc chú thích.) }
procedure WriteReport(const Msg: String; IsError: Boolean);
var
  A: TArrayOfString;
  F: String;
  Code: Integer;
begin
  Log(Msg);
  if not ToReportFile then Exit;
  SetArrayLength(A, 3);
  if IsError then A[0] := 'loi' else A[0] := 'xong';
  A[1] := 'Gỡ ' + APP_TITLE;
  A[2] := Msg;
  SaveStringsToUTF8File(ReportFile(), A, False);
  F := AddBackslash(GetTempDir()) + 'Nhip-go-cai-dat.ps1';
  SaveStringToFile(F, SetupScript(), False);
  if not Exec(ExpandConstant('{sys}\\WindowsPowerShell\\v1.0\\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + F + '" -Viec BaoCao -Tep "' + ReportFile() + '"',
    '', SW_HIDE, ewNoWait, Code) then begin
    DeleteFile(F);
    DeleteFile(ReportFile());
  end;
end;

procedure Say(const Msg: String; Interactive, IsError: Boolean);
begin
  WriteReport(Msg, IsError);
  if Interactive then begin
    if IsError then MsgBox(Msg, mbError, MB_OK) else MsgBox(Msg, mbInformation, MB_OK);
  end;
end;

{ Câu báo khi còn tệp: lượt gỡ bị huỷ, nên mục Ứng dụng và lối tắt vẫn còn để gỡ lại. }
function StuckMsg(N: Integer; const First: String): String;
begin
  Result := 'Gỡ chưa xong: còn ' + IntToStr(N) + ' tệp đang bị chương trình khác giữ (vd. ' + First + ').'
    + #13#10#13#10 + 'Mục ' + APP_TITLE + ' trong Cài đặt → Ứng dụng và lối tắt vẫn còn: khởi động lại máy rồi gỡ lại.';
end;

{ Thư mục gom còn sót từ lượt gỡ sạch hỏng trước: trình gỡ không xoá, báo để người học tự xử lý. }
function StageNote(const Dir: String): String;
var
  R: TFindRec;
begin
  Result := '';
  if FindFirst(Dir + '\\' + STAGE_PREFIX + '*', R) then
    try
      Result := #13#10#13#10 + 'Còn thư mục "' + R.Name + '" trong ' + Dir + ': dữ liệu học của lần gỡ trước chưa vào được'
        + ' Thùng rác, trình gỡ không xoá. Mở xem; không cần nữa thì tự xoá.';
    finally
      FindClose(R);
    end;
end;

{ Lượt gỡ thật (chạy /SILENT). Sach: gỡ sạch, dữ liệu học vào Thùng rác. True: cho Inno gỡ nốt mục Ứng dụng, lối tắt, unins000. }
function DoUninstall(Sach, Interactive: Boolean): Boolean;
var
  Dir, Msg, First, Stage, DataNote: String;
  N, Code: Integer;
begin
  Result := False;
  Dir := NoSlash(ExpandConstant('{app}'));
  if not DirExists(Dir) then begin
    { Thư mục cài đã mất mà lịch báo thức còn trỏ vào nó: vẫn gỡ lịch }
    RemoveAlarm(Dir);
    Result := True;
    Exit;
  end;
  if not IsNhipDir(Dir) or DirExists(Dir + '\\.git') then begin
    Say('Không gỡ: ' + Dir + ' không phải thư mục cài Nhịp.', Interactive, True);
    Exit;
  end;
  Msg := StopNhip(Dir, 'gỡ lại', False);
  if Msg <> '' then begin Say(Msg, Interactive, True); Exit; end;

  { Lịch báo thức: sau khi đã tắt Nhịp, trước khi xoá tệp (báo thức không được reo vào thư mục xoá dở) }
  RemoveAlarm(Dir);

  Sweep(Dir, '', False);
  N := 0; First := '';
  CountLeft(Dir, '', False, N, First);
  if N > 0 then begin Say(StuckMsg(N, First), Interactive, True); Exit; end;

  DataNote := 'Dữ liệu học vẫn ở ' + Dir + ' (cài lại là thấy đủ như cũ).';
  if Sach then begin
    Stage := STAGE_PREFIX + APP_TITLE + ' ' + GetDateTimeString('yyyy/mm/dd hh:nn:ss', '-', '.');
    N := 2;
    while DirExists(Dir + '\\' + Stage) do begin
      Stage := STAGE_PREFIX + APP_TITLE + ' ' + GetDateTimeString('yyyy/mm/dd hh:nn:ss', '-', '.') + '-' + IntToStr(N);
      N := N + 1;
    end;
    Code := RunHelper('-Viec ThungRac -Target "' + Dir + '" -Ten "' + Stage + '"');
    if Code = 6 then begin
      { Kiểm trước thấy không an toàn (Windows sẽ xoá vĩnh viễn thay vì cho vào Thùng rác): không chuyển gì }
      Say('Đã gỡ tệp ứng dụng. Dữ liệu học vẫn ở ' + Dir + ': nó quá lớn so với Thùng rác (hoặc có đường dẫn quá dài), Windows sẽ'
        + ' xoá vĩnh viễn thay vì cho vào Thùng rác, nên trình gỡ không chuyển. Không có gì bị xoá.' + #13#10#13#10
        + 'Muốn gỡ hẳn: gỡ lại, chọn "Gỡ, giữ dữ liệu học", rồi tự xoá thư mục trên nếu chắc chắn không cần nữa.', Interactive, True);
      Exit;
    end;
    if (Code <> 0) and (Code <> 5) then begin
      if Code = 2 then Msg := 'bạn đã huỷ' else Msg := 'mã ' + IntToStr(Code);
      Say('Đã gỡ tệp ứng dụng, nhưng dữ liệu học vẫn ở ' + Dir + ': chưa chuyển được vào Thùng rác (' + Msg + '). Không có gì bị xoá.'
        + #13#10#13#10 + 'Mục ' + APP_TITLE + ' trong Cài đặt → Ứng dụng vẫn còn: gỡ lại để thử lần nữa.', Interactive, True);
      Exit;
    end;
    Sweep(Dir, '', True);
    N := 0; First := '';
    CountLeft(Dir, '', True, N, First);
    if N > 0 then begin Say(StuckMsg(N, First), Interactive, True); Exit; end;
    if Code = 5 then begin
      { Windows báo đã chuyển mà không thấy trong Thùng rác: nói thật, không hứa "khôi phục được" }
      DataNote := '▲ Windows báo đã chuyển dữ liệu học vào Thùng rác nhưng không thấy mục "' + Stage + '" trong đó: dữ liệu học có thể đã bị xoá vĩnh viễn.';
      ReportIsError := True;
    end else
      DataNote := 'Dữ liệu học đã vào Thùng rác: mục "' + Stage + '". Khôi phục được tới khi bạn dọn Thùng rác.';
  end;
  PruneEmpty(Dir);
  Report := 'Đã gỡ ' + APP_TITLE + '.' + #13#10#13#10 + DataNote + StageNote(Dir);
  Log(Report);
  Result := True;
end;

function InitializeUninstall(): Boolean;
var
  Code: Integer;
  Mode: String;
  Form: TSetupForm;
  Lbl: TNewStaticText;
begin
  Result := False;
  Form := nil;
  if not UninstallSilent then begin
    { Không hẹn giờ: hộp thoại hết giờ là bấm nút mặc định. Tham số cuối là nút mang khiên UAC: 0, không cần quyền quản trị }
    case TaskDialogMsgBox('Gỡ ' + APP_TITLE + ' khỏi máy này?',
        'Dữ liệu học của bạn (tiến độ, từ vựng, bài làm, ghi chú, bài học, tài liệu lớp, bản ghi âm) nằm trong' + #13#10
        + NoSlash(ExpandConstant('{app}')) + '.',
        { Dòng trong [Code] không được bắt đầu bằng "[" (Inno hiểu là tiêu đề mục) }
        mbConfirmation, MB_YESNOCANCEL, ['Gỡ, giữ dữ liệu học' + #13#10 + 'Gỡ ứng dụng; cài lại sau là thấy đủ dữ liệu như cũ.',
         'Gỡ sạch (dữ liệu học vào Thùng rác)' + #13#10 + 'Gỡ ứng dụng và chuyển dữ liệu học vào Thùng rác (khôi phục được tới khi bạn dọn Thùng rác).',
         'Huỷ, chưa gỡ gì'],
        0) of
      IDYES: Mode := 'giu';
      IDNO: Mode := 'sach';
    else
      Exit;
    end;
    { Chạy lại chính trình gỡ ở chế độ im lặng (bỏ câu hỏi "có chắc gỡ" Inno hiện SAU hàm này) rồi thoát ngay: lượt này còn giữ
      unins000.dat thì lượt chạy lại không mở được. Nhật ký %TEMP%\\Nhip-go-cai-dat.log: người học gửi kèm khi cần hỗ trợ }
    if not Exec(ExpandConstant('{uninstallexe}'), '/SILENT /NORESTART /CHEDO=' + Mode + ' /HOI=1 "/LOG=' + AddBackslash(GetTempDir()) + 'Nhip-go-cai-dat.log"',
        '', SW_SHOW, ewNoWait, Code) then
      MsgBox('Không chạy được trình gỡ: ' + SysErrorMessage(Code), mbError, MB_OK);
    Exit;
  end;
  ToReportFile := ExpandConstant('{param:HOI|0}') = '1';
  if ToReportFile then begin
    { Khung "đang gỡ" (xoá bộ máy Nói & Viết có thể mất vài chục giây, chưa có cửa sổ tiến độ của Inno) }
    Form := CreateCustomForm(ScaleX(420), ScaleY(70), False, False);
    Form.Caption := 'Gỡ ' + APP_TITLE;
    Lbl := TNewStaticText.Create(Form);
    Lbl.Parent := Form;
    Lbl.Left := ScaleX(16);
    Lbl.Top := ScaleY(24);
    Lbl.Caption := 'Đang gỡ ' + APP_TITLE + '... Đợi một chút.';
    Form.Position := poScreenCenter;
    Form.Show;
    Form.Refresh;
  end;
  try
    Result := DoUninstall(CompareText(ExpandConstant('{param:CHEDO|giu}'), 'sach') = 0, False);
  finally
    if Form <> nil then Form.Free;
  end;
  if Result then WriteReport(Report, ReportIsError);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Dir: String;
begin
  if CurUninstallStep = usPostUninstall then begin
    Dir := NoSlash(ExpandConstant('{app}'));
    if DirExists(Dir) then begin
      PruneEmpty(Dir);
      RemoveDir(Dir);
    end;
  end;
end;
`;
}

/** ISCC.exe của Inno Setup 6 (cài theo người dùng hoặc cho mọi người, hoặc trên PATH); null nếu không có. */
export function findIscc(env = process.env) {
  const c = [
    env.ISCC,
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'Inno Setup 6', 'ISCC.exe'),
    env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Inno Setup 6', 'ISCC.exe'),
    env.ProgramFiles && path.join(env.ProgramFiles, 'Inno Setup 6', 'ISCC.exe'),
  ].filter(Boolean);
  for (const f of c) if (fs.existsSync(f)) return f;
  for (const d of String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    const f = path.join(d, 'ISCC.exe');
    if (fs.existsSync(f)) return f;
  }
  return null;
}
