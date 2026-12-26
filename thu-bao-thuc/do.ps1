param([string]$Kieu, [string]$Exe, [string]$Url, [string]$HoSo, [string]$Out, [int]$Giay = 12)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
. "$PSScriptRoot\n.ps1"
$kq = [ordered]@{ kieu = $Kieu; tieuDiem = @(); }
$nn = "$Out.nn"
$v = Start-Process powershell.exe -PassThru -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\nan-nhan.ps1`"", '-Out', "`"$nn`"") -WindowStyle Hidden
$t = Ms; while (-not (Test-Path "$nn.san") -and (Ms) - $t -lt 30000) { Start-Sleep -Milliseconds 100 }
Start-Sleep -Milliseconds 700
$hv = [N]::Find('NAN-NHAN'); [void][N]::SetForegroundWindow($hv); Start-Sleep -Milliseconds 400
$kq.nenLucDau = [N]::T([N]::GetForegroundWindow())
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea; $kq.manHinh = "$($wa.Width)x$($wa.Height)"
$st = 0; $m = Measure-Command { [void][N]::SHQueryUserNotificationState([ref]$st) }; $kq.trangThaiThongBao = $st
$W = 400; $H = 460; $X = $wa.Right - $W - 16; $Y = $wa.Bottom - $H - 16
$cmd = "`"$Exe`" --app=$Url --user-data-dir=`"$HoSo`" --autoplay-policy=no-user-gesture-required --no-first-run --no-default-browser-check --disable-background-mode --disable-sync --disable-extensions --window-size=$W,$H --window-position=$X,$Y"
$show = switch ($Kieu) { 'thuong' { -1 } 'khongkichhoat' { 4 } 'na' { 8 } 'thunho' { 7 } }
$go = 0; $t0 = Ms; $kq.t0 = $t0
[void][N]::Run($cmd, $show); $kq.goiXongMs = (Ms) - $t0
$fg = [IntPtr]::Zero; $hw = [IntPtr]::Zero; $k = 0
while ((Ms) - $t0 -lt $Giay * 1000) {
  $f = [N]::GetForegroundWindow()
  if ($f -ne $fg) { $fg = $f; $kq.tieuDiem += "$((Ms) - $t0) ms: [$([N]::C($f))] $([N]::T($f))" }
  if ($hw -eq [IntPtr]::Zero) {
    $hw = [N]::Find('NHIP-THU')
    if ($hw -ne [IntPtr]::Zero) {
      $kq.thayCuaSoMs = (Ms) - $t0; $r = New-Object N+R; [void][N]::GetWindowRect($hw, [ref]$r); $kq.khungLucDau = "$($r.l),$($r.t) $($r.r - $r.l)x$($r.b - $r.t)"; $kq.thuNhoLucDau = [N]::IsIconic($hw)
      if ([N]::IsIconic($hw)) { [void][N]::ShowWindow($hw, 4) }
      $kq.datTrenCung = [N]::SetWindowPos($hw, [IntPtr](-1), $X, $Y, $W, $H, 0x0050)
    }
  }
  if (($k % 4) -eq 0) { [System.Windows.Forms.SendKeys]::SendWait('a'); $go++ }
  $k++; Start-Sleep -Milliseconds 25
}
if ($hw -ne [IntPtr]::Zero) { $r = New-Object N+R; [void][N]::GetWindowRect($hw, [ref]$r); $kq.khungCuoi = "$($r.l),$($r.t) $($r.r - $r.l)x$($r.b - $r.t)"; $kq.trenCung = (([N]::GetWindowLongW($hw, -20)) -band 8) -ne 0; $kq.hienThi = [N]::IsWindowVisible($hw); $kq.thuNhoCuoi = [N]::IsIconic($hw) }
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($bmp)
try { $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $bmp.Save("$Out.png") } catch { $kq.loiChup = "$_" }
$kq.daGo = $go; $kq.nhanDuoc = if (Test-Path "$nn.chu") { [IO.File]::ReadAllText("$nn.chu").Length } else { 0 }
$kq.matTieuDiem = if (Test-Path "$nn.mat") { @(Get-Content "$nn.mat" | ForEach-Object { [long]$_ - $t0 }) } else { @() }
[IO.File]::WriteAllText("$nn.dung", '1')
[IO.File]::WriteAllText("$Out.json", ($kq | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
