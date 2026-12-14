# Tro giup cua trinh cai mot tep Nhip-Setup.exe (Inno Setup; script .iss sinh tu tools/lib/setup-iss.mjs, nhung nguyen van tep
# nay vao [Code] roi ghi ra thu muc tam khi chay: trinh cai va trinh go khong phu thuoc tep nao trong thu muc cai).
# Chi ASCII: Windows PowerShell 5.1 doc tep khong co BOM theo bang ma ANSI. Duong dan co dau (Nguyen Van A) di qua tham so.
#
#   -Viec Dung     -Target <thu muc cai>
#       Tat Nhip cua DUNG ban cai nay nhu stopRunning trong tools/install.mjs: doc du-lieu\.token, du-lieu\.cong, POST
#       /api/shutdown, cho cong dong VA du-lieu\.cong mat (may chu sao luu, dong CSDL xong moi xoa .cong). Roi tat tien trinh
#       con sot nhu stopLeftoverProcesses: tep chay nam trong thu muc cai, hoac node/python co dong lenh tro toi <cai>\tools\,
#       kem moi tien trinh con; khong bao gio dung chinh minh va tien trinh cha (trinh cai, trinh go).
#       Ma thoat: 0 da tat hoac khong chay; 3 ban cu co cua so rieng (chua co lenh tat); 4 chay ngam ma khong tat duoc.
#   -Viec ThungRac -Target <thu muc cai> -Ten <ten thu muc gom>
#       Gom du lieu hoc (du-lieu, content\sessions, content\_inbox, tai-lieu) vao <cai>\<Ten> (cung o dia: doi ten tuc thi),
#       roi chuyen thu muc do vao Thung rac (mot muc, khoi phuc duoc). Loi o bat ky buoc nao: tra moi thu ve cho cu, khong xoa
#       gi. Kiem TRUOC (Test-Recyclable): co Thung rac cua o dia, NukeOnDelete, do dai duong dan; khong chac an toan thi khong
#       chuyen. Ma thoat: 0 xong (da thay muc trong Thung rac); 1 khong chuyen duoc (du lieu hoc van o cho cu); 2 nguoi dung huy;
#       5 Windows bao xong nhung khong thay muc trong Thung rac (co the da bi xoa vinh vien); 6 khong an toan de chuyen (qua lon,
#       duong dan qua dai, o dia xoa thang): du lieu hoc van o cho cu.
#   -Viec BaoCao   -Tep <tep ket qua>
#       Hien bao cao cuoi cua trinh go (tep UTF-8: dong 1 xong|loi, dong 2 tieu de, cac dong sau la noi dung) roi xoa tep. Chay
#       tach rieng: hop thoai do chinh trinh go im lang hien co the tu dong khi Inno thoat (da gap voi Inno 6.7).
param(
  [Parameter(Mandatory = $true)][ValidateSet('Dung', 'ThungRac', 'BaoCao')][string]$Viec,
  [string]$Target = '',
  [string]$Ten = '',
  [string]$Tep = '',
  [int]$ChoGiay = 25
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (Test-Path Env:\PSModulePath) { Remove-Item Env:\PSModulePath -ErrorAction SilentlyContinue }
if ($Viec -eq 'BaoCao') {
  Add-Type -AssemblyName System.Windows.Forms
  $lines = [IO.File]::ReadAllLines($Tep, [Text.Encoding]::UTF8)
  try { [IO.File]::Delete($Tep) } catch { }
  if ($PSCommandPath) {
    try {
      $tmpDir = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
      $selfPath = [IO.Path]::GetFullPath($PSCommandPath)
      if ($selfPath.StartsWith("$tmpDir\", [StringComparison]::OrdinalIgnoreCase) -and ([IO.Path]::GetFileName($selfPath) -ieq 'Nhip-go-cai-dat.ps1')) {
        [IO.File]::Delete($selfPath)
      }
    } catch { }
  }
  $icon = if ($lines[0] -eq 'loi') { [Windows.Forms.MessageBoxIcon]::Error } else { [Windows.Forms.MessageBoxIcon]::Information }
  $text = ($lines | Select-Object -Skip 2) -join "`r`n"
  [void][Windows.Forms.MessageBox]::Show($text, $lines[1], [Windows.Forms.MessageBoxButtons]::OK, $icon, [Windows.Forms.MessageBoxDefaultButton]::Button1, [Windows.Forms.MessageBoxOptions]::DefaultDesktopOnly)
  exit 0
}
function Test-PathTooLongError($Err) {
  if (-not $Err) { return $false }
  $ex = $Err.Exception
  while ($ex) {
    if ($ex -is [System.IO.PathTooLongException]) { return $true }
    if ($ex.HResult -eq -2147024690) { return $true }
    $ex = $ex.InnerException
  }
  return ($Err.Exception.Message -match 'path.*too long|exceed.*260|exceed.*248|filename or extension is too long')
}
$TargetArg = $Target
try {
  $Target = [IO.Path]::GetFullPath($Target).TrimEnd('\')
} catch [System.IO.PathTooLongException] {
  [Console]::Error.WriteLine("Loi: duong dan thu muc cai qua dai (vuot gioi han Windows), khong the xu ly an toan: $($_.Exception.Message)")
  exit 6
} catch {
  if (Test-PathTooLongError $_) {
    [Console]::Error.WriteLine("Loi: duong dan thu muc cai qua dai (vuot gioi han Windows), khong the xu ly an toan: $($_.Exception.Message)")
    exit 6
  }
  throw
}
$UserData = @('du-lieu', 'content\sessions', 'content\_inbox', 'tai-lieu')

# Moi dang duong dan cua thu muc cai, chu thuong: GetFullPath tren .NET Framework doi ten ngan 8.3 (C:\Users\ABC~1\...) thanh
# ten day du, con tien trinh chay tu dang nao thi duong dan cua no mang dang do. So voi ca ten day du, ten ngan (Scripting.
# FileSystemObject .ShortPath) va dung dang da truyen vao, khong thi Nhip chay tu ten ngan khong duoc nhan la cua ban cai nay.
function Get-TargetRoots {
  $list = New-Object System.Collections.Generic.List[string]
  $list.Add($Target)
  if ($TargetArg -and [IO.Path]::IsPathRooted($TargetArg)) { $list.Add($TargetArg.TrimEnd('\')) }
  try {
    if ([IO.Directory]::Exists($Target)) { $list.Add(((New-Object -ComObject Scripting.FileSystemObject).GetFolder($Target).ShortPath).TrimEnd('\')) }
  } catch { }
  return @($list | Where-Object { $_ } | ForEach-Object { $_.ToLowerInvariant().Replace('/', '\') } | Select-Object -Unique)
}

# Phien HTTP mang cookie nhip_token: Invoke-WebRequest cua Windows PowerShell 5.1 bo qua header Cookie dat qua -Headers, nen
# may chu tra 401 va lenh tat dang hoang (/api/shutdown: sao luu, dong CSDL) khong bao gio chay
function New-NhipSession([string]$Token) {
  $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $s.Cookies.Add((New-Object System.Net.Cookie('nhip_token', $Token, '/', '127.0.0.1')))
  return $s
}

function Read-Text([string]$File) {
  try { if ([IO.File]::Exists($File)) { return ([IO.File]::ReadAllText($File)).Trim() } } catch { }
  return ''
}

# Co may chu tra loi o cong nay khong (ke ca tra loi loi 4xx, 5xx: van con nghe)
function Test-Up([string]$Url, $Session, [int]$Sec) {
  try { Invoke-WebRequest -UseBasicParsing -Uri $Url -WebSession $Session -TimeoutSec $Sec | Out-Null; return $true }
  catch { return ($null -ne $_.Exception.Response) }
}

function Stop-Nhip {
  $data = Join-Path $Target 'du-lieu'
  $token = Read-Text (Join-Path $data '.token')
  if (-not $token) { return 0 }
  $saved = 0
  [void][int]::TryParse((Read-Text (Join-Path $data '.cong')), [ref]$saved)
  $ports = @(@($saved) + (5180..5189) | Where-Object { $_ -gt 0 } | Select-Object -Unique)
  $session = New-NhipSession $token
  foreach ($port in $ports) {
    $base = "http://127.0.0.1:$port"
    $ok = $false
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri "$base/api/health" -WebSession $session -TimeoutSec 2
      $ok = ($r.StatusCode -eq 200) -and ($r.Content -match '"app"\s*:\s*"nhip-toeic"')
    } catch { }
    if (-not $ok) { continue }
    try {
      Invoke-WebRequest -UseBasicParsing -Uri "$base/api/shutdown" -Method Post -WebSession $session -Headers @{ 'X-Nhip' = '1' } -ContentType 'application/json' -Body '{}' -TimeoutSec 5 | Out-Null
    } catch {
      $code = 0
      try { $code = [int]$_.Exception.Response.StatusCode } catch { }
      if ($code -eq 404) { return 3 }
    }
    $portFile = Join-Path $data '.cong'
    $t0 = Get-Date
    while (((Get-Date) - $t0).TotalSeconds -lt $ChoGiay) {
      if (-not (Test-Up "$base/api/health" $session 1) -and ((Read-Text $portFile) -ne "$port")) { Start-Sleep -Seconds 1; return 0 }
      Start-Sleep -Milliseconds 300
    }
    return 4
  }
  return 0
}

function Stop-Leftovers {
  $roots = Get-TargetRoots
  $procs = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, ExecutablePath, CommandLine)
  $byPid = @{}
  foreach ($p in $procs) { $byPid[[int]$p.ProcessId] = $p }
  $safe = New-Object 'System.Collections.Generic.HashSet[int]'
  $cur = [int]$PID
  while ($cur -gt 0 -and $byPid.ContainsKey($cur) -and $safe.Add($cur)) { $cur = [int]$byPid[$cur].ParentProcessId }
  [void]$safe.Add([int]$PID)
  $hit = New-Object 'System.Collections.Generic.HashSet[int]'
  foreach ($p in $procs) {
    $id = [int]$p.ProcessId
    if ($safe.Contains($id)) { continue }
    $exe = ([string]$p.ExecutablePath).ToLowerInvariant().Replace('/', '\')
    $cmd = ([string]$p.CommandLine).ToLowerInvariant().Replace('/', '\')
    $name = [IO.Path]::GetFileName($exe)
    $inside = $false; $refs = $false
    foreach ($r in $roots) {
      if ($exe.StartsWith("$r\")) { $inside = $true }
      if ($cmd.Contains("$r\tools\")) { $refs = $true }
    }
    # Dong lenh chi tinh khi tep chay la runtime Nhip tu dung (Node, Python): trinh soan thao mo mot tep trong tools\ khong bi tat
    $ours = $name -match '^(node|python|pythonw)(\.exe)?$'
    if ($inside -or ($ours -and $refs)) { [void]$hit.Add($id) }
  }
  do {
    $grew = $false
    foreach ($p in $procs) {
      $id = [int]$p.ProcessId
      if (-not $hit.Contains($id) -and -not $safe.Contains($id) -and $hit.Contains([int]$p.ParentProcessId)) { [void]$hit.Add($id); $grew = $true }
    }
  } while ($grew)
  foreach ($id in @($hit)) {
    if (-not $hit.Contains([int]$byPid[$id].ParentProcessId)) { & taskkill.exe /PID $id /T /F 2>&1 | Out-Null }
  }
  if ($hit.Count) { Start-Sleep -Seconds 1 }
  return $hit.Count
}

$RecycleCs = @'
using System;
using System.Runtime.InteropServices;
namespace NhipSetupBin {
  public static class Bin {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct SHFILEOPSTRUCT { public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags; public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHFileOperation(ref SHFILEOPSTRUCT op);
    // FO_DELETE 3; FOF_NOCONFIRMATION 0x10 (da hoi o trinh go) | FOF_ALLOWUNDO 0x40 (vao Thung rac)
    // | FOF_WANTNUKEWARNING 0x4000 (khong vao duoc Thung rac thi Windows hoi truoc khi xoa vinh vien)
    public static int Recycle(string path) {
      var op = new SHFILEOPSTRUCT();
      op.wFunc = 3; op.pFrom = path + "\0\0"; op.fFlags = (ushort)(0x10 | 0x40 | 0x4000);
      int r = SHFileOperation(ref op);
      if (op.fAnyOperationsAborted) return -1;
      return r;
    }
  }
}
'@

function Remove-EmptyDirs([string]$Dir) {
  if (-not [IO.Directory]::Exists($Dir)) { return }
  foreach ($d in [IO.Directory]::GetDirectories($Dir)) { Remove-EmptyDirs $d }
  if (-not [IO.Directory]::EnumerateFileSystemEntries($Dir).GetEnumerator().MoveNext()) { [IO.Directory]::Delete($Dir) }
}

# Co toi da cua Thung rac tren o dia chua Path (byte). 0: o dia nay xoa thang (NukeOnDelete) hoac khong biet.
function Get-BinLimit([string]$Path) {
  try {
    $root = [IO.Path]::GetPathRoot($Path)
    $vol = @(Get-CimInstance Win32_Volume | Where-Object { $_.Name -eq $root })[0]
    if (-not $vol) { return [int64]0 }
    $guid = ([regex]::Match([string]$vol.DeviceID, '\{[0-9a-fA-F-]+\}')).Value
    $key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\$guid"
    if ($guid -and (Test-Path -LiteralPath $key)) {
      $p = Get-ItemProperty -LiteralPath $key
      if ($p.NukeOnDelete -eq 1) { return [int64]0 }
      if ($p.MaxCapacity) { return [int64]$p.MaxCapacity * 1MB }
    }
    # Chua tung chinh: Windows mac dinh khoang 5% o dia
    return [int64]([double]$vol.Capacity * 0.05)
  } catch { return [int64]0 }
}

# Kiem truoc khi chuyen: SHFileOperation gap muc qua co Thung rac hoac duong dan qua dai thi XOA VINH VIEN ma van bao thanh
# cong (da gap: thu muc 8 GB co duong dan sau). Tra '' khi an toan; con lai la ly do (du lieu hoc giu nguyen cho cu).
function Test-Recyclable([string]$Stage) {
  $limit = Get-BinLimit $Target
  if ($limit -le 0) { return 'o dia nay khong co Thung rac (xoa thang)' }
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  # Duong dan trong Thung rac: <o>\$Recycle.Bin\<SID>\$Rxxxxxx\<duong dan trong thu muc gom>
  $binBase = [IO.Path]::GetPathRoot($Target).Length + '$Recycle.Bin\'.Length + $sid.Length + 1 + 8 + 4
  $size = [int64]0
  try {
    foreach ($u in $UserData) {
      $from = Join-Path $Target $u
      if (-not [IO.Directory]::Exists($from)) { continue }
      foreach ($f in [IO.Directory]::EnumerateFiles($from, '*', [IO.SearchOption]::AllDirectories)) {
        $rel = $u + $f.Substring($from.Length)
        if (($Stage.Length + 1 + $rel.Length) -ge 248 -or ($binBase + $rel.Length) -ge 248) { return "duong dan qua dai, khong an toan de chuyen vao Thung rac: $rel" }
        $size += ([IO.FileInfo]$f).Length
      }
    }
  } catch [System.IO.PathTooLongException] {
    return "duong dan qua dai vuot gioi han Windows, khong an toan de chuyen vao Thung rac: $($_.Exception.Message)"
  } catch {
    if (Test-PathTooLongError $_) {
      return "duong dan qua dai vuot gioi han Windows, khong an toan de chuyen vao Thung rac: $($_.Exception.Message)"
    }
    throw
  }
  if ($size -ge [int64]($limit * 0.9)) { return "du lieu hoc ($([math]::Round($size / 1MB)) MB) lon hon co Thung rac ($([math]::Round($limit / 1MB)) MB)" }
  return ''
}

# Muc vua chuyen co that trong Thung rac khong (Shell: thu muc dac biet 10)
function Test-InBin([string]$Name) {
  try {
    $bin = (New-Object -ComObject Shell.Application).NameSpace(10)
    foreach ($i in $bin.Items()) { if ($i.Name -eq $Name) { return $true } }
  } catch { }
  return $false
}

function Move-ToTrash {
  if (-not $Ten -or $Ten.Contains('\') -or $Ten.Contains('/') -or $Ten.Contains('..')) { return 1 }
  $stage = Join-Path $Target $Ten
  $why = Test-Recyclable $stage
  if ($why) { [Console]::Error.WriteLine($why); return 6 }
  $moved = New-Object System.Collections.ArrayList
  $back = {
    for ($i = $moved.Count - 1; $i -ge 0; $i--) {
      $m = $moved[$i]
      try { [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($m[0])); [IO.Directory]::Move($m[1], $m[0]) } catch { }
    }
    try { Remove-EmptyDirs $stage } catch { }
  }
  try {
    if ([IO.Directory]::Exists($stage)) { return 1 }
    [void][IO.Directory]::CreateDirectory($stage)
    foreach ($u in $UserData) {
      $from = Join-Path $Target $u
      if (-not [IO.Directory]::Exists($from)) { continue }
      $to = Join-Path $stage $u
      [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to))
      [IO.Directory]::Move($from, $to)
      [void]$moved.Add(@($from, $to))
    }
  } catch [System.IO.PathTooLongException] {
    & $back
    [Console]::Error.WriteLine("Loi: duong dan qua dai vuot gioi han Windows, du lieu hoc duoc giu nguyen cho cu: $($_.Exception.Message)")
    return 6
  } catch {
    & $back
    if (Test-PathTooLongError $_) {
      [Console]::Error.WriteLine("Loi: duong dan qua dai vuot gioi han Windows, du lieu hoc duoc giu nguyen cho cu: $($_.Exception.Message)")
      return 6
    }
    return 1
  }
  $r = 1
  try {
    Add-Type -TypeDefinition $RecycleCs
    $r = [NhipSetupBin.Bin]::Recycle($stage)
  } catch { $r = 1 }
  if ($r -ne 0 -or [IO.Directory]::Exists($stage)) {
    & $back
    if ($r -eq -1) { return 2 }
    return 1
  }
  # Windows bao xong: kiem lai muc co that trong Thung rac (khong thi bao that, khong noi "khoi phuc duoc")
  if (-not (Test-InBin $Ten)) { return 5 }
  return 0
}

try {
  if ($Viec -eq 'Dung') {
    $st = Stop-Nhip
    if ($st -ne 0) { exit $st }
    [void](Stop-Leftovers)
    exit 0
  }
  exit (Move-ToTrash)
} catch [System.IO.PathTooLongException] {
  [Console]::Error.WriteLine("Loi: duong dan qua dai vuot gioi han Windows, du lieu hoc duoc giu nguyen: $($_.Exception.Message)")
  exit 6
} catch {
  if (Test-PathTooLongError $_) {
    [Console]::Error.WriteLine("Loi: duong dan qua dai vuot gioi han Windows, du lieu hoc duoc giu nguyen: $($_.Exception.Message)")
    exit 6
  }
  Write-Output $_.Exception.Message
  exit 1
}
