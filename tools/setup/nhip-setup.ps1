# Tro giup cua trinh cai mot tep Nhip-Setup.exe (Inno Setup; script .iss sinh tu tools/lib/setup-iss.mjs, nhung nguyen van tep
# nay vao [Code] roi ghi ra thu muc tam khi chay: trinh cai va trinh go khong phu thuoc tep nao trong thu muc cai).
# Chi ASCII: Windows PowerShell 5.1 doc tep khong co BOM theo bang ma ANSI. Duong dan co dau (Nguyen Van A) di qua tham so.
#
#   Tat Nhip dang chay (truoc khi cai de, truoc khi go) KHONG con o day: trinh cai, trinh go goi tools\install.mjs --chi-tat
#   (mot cho duy nhat tim va tat Nhip, cung voi trinh cai zip va macOS; ma thoat 0 da tat hoac khong chay, 3 ban cu co cua so
#   rieng, 4 chay ngam ma khong tat duoc).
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
#   -Viec GoBaoThuc -Target <thu muc cai>
#       Go lich bao thuc cua Nhip trong Windows Task Scheduler: liet ke cac lich co ten bat dau bang "Nhip TOEIC bao thuc" (khong
#       tinh lai ten), lay thu muc dich cua hanh dong (phan truoc \tools\alarm.mjs), chuan hoa (chu thuong, dau \, bo dau \ cuoi,
#       them dang 8.3) roi so voi thu muc cai; chi go lich dung thu muc nay. Chay SAU khi da tat Nhip, TRUOC khi xoa tep, ca khi
#       thu muc cai khong con. Chi doc thuoc tinh doi tuong, khong doc chu hien thi: dung tren moi ngon ngu Windows. Co go duoc
#       lich thi don ho so trinh duyet rieng cua bao thuc (nhip-bao-thuc-<8 ky tu>) trong %TEMP%. Ma thoat: 0 xong (hoac khong co
#       lich); 1 loi (ghi mot dong ra stderr; trinh go van tiep tuc). NHIP_TIEN_TO_BAO_THUC doi tien to ten lich (kiem thu).
param(
  [Parameter(Mandatory = $true)][ValidateSet('ThungRac', 'BaoCao', 'GoBaoThuc')][string]$Viec,
  [string]$Target = '',
  [string]$Ten = '',
  [string]$Tep = ''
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
if ($Viec -eq 'GoBaoThuc') {
  $prefix = 'Nhip TOEIC bao thuc'
  if ($env:NHIP_TIEN_TO_BAO_THUC -and $env:NHIP_TIEN_TO_BAO_THUC -match '^[A-Za-z0-9 _.-]{1,60}$') { $prefix = $env:NHIP_TIEN_TO_BAO_THUC }
  # Cac dang so sanh cua mot duong dan: chu thuong day du, them dang 8.3 khi thu muc con
  $forms = {
    param([string]$p)
    $o = @()
    if (-not $p) { return $o }
    try { $o += [IO.Path]::GetFullPath($p.Replace('/', '\')).TrimEnd('\').ToLowerInvariant() } catch { return $o }
    try {
      if ([IO.Directory]::Exists($p)) {
        $s = (New-Object -ComObject Scripting.FileSystemObject).GetFolder($p).ShortPath
        if ($s) { $o += $s.TrimEnd('\').ToLowerInvariant() }
      }
    } catch { }
    return $o
  }
  $code = 0
  $removed = 0
  try {
    $want = @(& $forms $Target)
    if ($want.Count -eq 0) { [Console]::Error.WriteLine('Go lich bao thuc: thu muc cai khong hop le'); exit 1 }
    foreach ($t in @(Get-ScheduledTask -TaskName ($prefix + '*') -ErrorAction SilentlyContinue)) {
      if (-not $t.TaskName.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { continue }
      $hit = $false
      foreach ($a in @($t.Actions)) {
        $m = [regex]::Match([string]$a.Arguments, '"([^"]*)\\tools\\alarm\.mjs"', [Text.RegularExpressions.RegexOptions]::IgnoreCase)
        if (-not $m.Success) { continue }
        foreach ($h in @(& $forms $m.Groups[1].Value)) { if ($want -contains $h) { $hit = $true } }
      }
      if (-not $hit) { continue }
      try {
        Unregister-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath -Confirm:$false
        $removed++
      } catch {
        $code = 1
        [Console]::Error.WriteLine('Go lich bao thuc: khong go duoc mot lich (ma ' + $_.Exception.HResult + ')')
      }
    }
    if ($removed -gt 0) {
      try {
        foreach ($d in [IO.Directory]::GetDirectories([IO.Path]::GetTempPath(), 'nhip-bao-thuc-*')) {
          if ([IO.Path]::GetFileName($d) -match '^nhip-bao-thuc-[0-9A-Za-z]{8}$') { try { [IO.Directory]::Delete($d, $true) } catch { } }
        }
      } catch { }
    }
  } catch {
    [Console]::Error.WriteLine('Go lich bao thuc: loi (ma ' + $_.Exception.HResult + ')')
    $code = 1
  }
  exit $code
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
      # Liet ke ca thu muc: .NET Framework lang le bo qua thu muc con qua dai, chi liet ke tep thi khong thay no
      foreach ($f in [IO.Directory]::EnumerateFileSystemEntries($from, '*', [IO.SearchOption]::AllDirectories)) {
        $rel = $u + $f.Substring($from.Length)
        if (($Stage.Length + 1 + $rel.Length) -ge 248 -or ($binBase + $rel.Length) -ge 248) { return "duong dan qua dai, khong an toan de chuyen vao Thung rac: $rel" }
        if ([IO.File]::Exists($f)) { $size += ([IO.FileInfo]$f).Length }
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
