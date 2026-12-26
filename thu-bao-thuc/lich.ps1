# Lịch Windows: đặt bằng XML, chạy, đếm cửa sổ đen, tiến trình con có sống sau khi tiến trình đầu thoát không.
param([string]$Node, [string]$Dir, [string]$Out)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\n.ps1"
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$kq = [ordered]@{ sid = ($sid -replace '\d{4,}', 'x'); lan = @() }
$ds = @(
  @{ ten = 'node'; cmd = $Node; arg = "`"$Dir\kich.mjs`" node" },
  @{ ten = 'conhost'; cmd = "$env:SystemRoot\System32\conhost.exe"; arg = "--headless `"$Node`" `"$Dir\kich.mjs`" conhost" }
)
foreach ($d in $ds) {
  $esc = { param($s) [Security.SecurityElement]::Escape($s) }
  $xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Nhip thu</Description></RegistrationInfo>
  <Triggers><CalendarTrigger><StartBoundary>$((Get-Date).AddHours(5).ToString('yyyy-MM-ddTHH:mm:ss'))</StartBoundary><EndBoundary>2099-12-31T23:59:00</EndBoundary><Enabled>true</Enabled><ScheduleByWeek><DaysOfWeek><Monday/><Tuesday/><Wednesday/><Thursday/><Friday/><Saturday/><Sunday/></DaysOfWeek><WeeksInterval>1</WeeksInterval></ScheduleByWeek></CalendarTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>$sid</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><WakeToRun>false</WakeToRun><ExecutionTimeLimit>PT2H</ExecutionTimeLimit><Priority>5</Priority><IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings></Settings>
  <Actions Context="Author"><Exec><Command>$(& $esc $d.cmd)</Command><Arguments>$(& $esc $d.arg)</Arguments><WorkingDirectory>$(& $esc $env:SystemRoot)</WorkingDirectory></Exec></Actions>
</Task>
"@
  $ten = "Nhip TOEIC bao thuc thu $($d.ten)"
  $l = [ordered]@{ ten = $d.ten; cuaSoDen = @() }
  try {
    [void](Register-ScheduledTask -TaskName $ten -Xml $xml -Force)
    $i = Get-ScheduledTask -TaskName $ten | Get-ScheduledTaskInfo; $l.lanToi = "$($i.NextRunTime)"
    $truoc = [N]::Consoles(); $l.truoc = $truoc; $t0 = Ms
    Start-ScheduledTask -TaskName $ten
    $da = @{}
    while ((Ms) - $t0 -lt 9000) { $c = [N]::Consoles(); foreach ($x in ($c -split '\|')) { if ($x -and -not $truoc.Contains(($x -split ':')[0]) ) { if (-not $da.ContainsKey($x)) { $da[$x] = @((Ms) - $t0, 0) }; $da[$x][1] = (Ms) - $t0 } }; Start-Sleep -Milliseconds 8 }
    $l.cuaSoDen = @($da.GetEnumerator() | ForEach-Object { "$($_.Key) tu $($_.Value[0]) toi $($_.Value[1]) ms" })
    $l.trangThai = "$((Get-ScheduledTask -TaskName $ten).State)"; $l.ma = (Get-ScheduledTask -TaskName $ten | Get-ScheduledTaskInfo).LastTaskResult
    $l.con = if (Test-Path "$Dir\kich-$($d.ten).txt") { [IO.File]::ReadAllText("$Dir\kich-$($d.ten).txt") } else { 'KHONG CO' }
    Unregister-ScheduledTask -TaskName $ten -Confirm:$false
  } catch { $l.loi = "$_" }
  $kq.lan += $l
}
# Bộ phát dự phòng: WPF MediaPlayer với mp3
try {
  Add-Type -AssemblyName PresentationCore, WindowsBase
  $p = New-Object System.Windows.Media.MediaPlayer; $p.Open([Uri]"$Dir\nhac.mp3"); $p.Volume = 0.1; $p.Play()
  $f = New-Object System.Windows.Threading.DispatcherFrame; $tm = New-Object System.Windows.Threading.DispatcherTimer; $tm.Interval = [TimeSpan]::FromSeconds(4); $tm.Add_Tick({ $f.Continue = $false }); $tm.Start(); [System.Windows.Threading.Dispatcher]::PushFrame($f)
  $kq.wpfMp3 = "vi tri $($p.Position.TotalSeconds) dai $($p.NaturalDuration)"; $p.Close()
} catch { $kq.wpfMp3 = "loi $_" }
[IO.File]::WriteAllText($Out, ($kq | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
