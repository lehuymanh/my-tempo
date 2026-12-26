# Hai cách làm "thông báo nhỏ kiểu Telegram": Edge cắt bỏ thanh tiêu đề, và cửa sổ WPF trong suốt chạy khung hình dựng sẵn.
param([string]$Exe, [string]$Url, [string]$Out, [string]$Dir)
$ErrorActionPreference = 'Stop'
$t00 = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, PresentationFramework, PresentationCore, WindowsBase
. "$PSScriptRoot\n.ps1"
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class V { [DllImport("gdi32")] public static extern IntPtr CreateRoundRectRgn(int l, int t, int r, int b, int w, int h); [DllImport("user32")] public static extern int SetWindowRgn(IntPtr h, IntPtr rgn, bool ve); [DllImport("user32")] public static extern int SetWindowLongW(IntPtr h, int i, int v); }
'@
$kq = [ordered]@{ napMs = (Ms) - $t00 }
function Chup($f) { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $bmp.Save($f) }
$nn = "$Out.nn"
[void](Start-Process powershell.exe -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSScriptRoot\nan-nhan.ps1`"", '-Out', "`"$nn`"") -WindowStyle Hidden)
$t = Ms; while (-not (Test-Path "$nn.san") -and (Ms) - $t -lt 30000) { Start-Sleep -Milliseconds 100 }
Start-Sleep -Milliseconds 600; [void][N]::SetForegroundWindow([N]::Find('NAN-NHAN')); Start-Sleep -Milliseconds 300
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
for ($q = 0; $q -lt 5; $q++) { [System.Windows.Forms.SendKeys]::SendWait('a') }
$kq.nenLucDau = [N]::T([N]::GetForegroundWindow())
# 2. WPF trong suốt
try {
  $t0 = Ms
  $x = [xml]@'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Title="Nhip bao thuc" WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowActivated="False" ShowInTaskbar="False" ResizeMode="NoResize" SizeToContent="WidthAndHeight" FontFamily="Segoe UI" FontSize="15">
  <StackPanel Orientation="Horizontal" Margin="16">
    <Border x:Name="The" Background="#FFFFFF" CornerRadius="16" Padding="16,14" VerticalAlignment="Center" MaxWidth="250">
      <Border.Effect><DropShadowEffect BlurRadius="16" ShadowDepth="3" Opacity="0.25"/></Border.Effect>
      <StackPanel><TextBlock x:Name="Cau" TextWrapping="Wrap" FontWeight="SemiBold" Foreground="#1B1E21"/><StackPanel Orientation="Horizontal" Margin="0,10,0,0"><Button x:Name="Hoc" Padding="14,8" Background="#0F7A63" Foreground="White" BorderThickness="0"/><Button x:Name="Lai" Margin="8,0,0,0" Padding="10,8" Background="Transparent" BorderThickness="0"/></StackPanel></StackPanel>
    </Border>
    <Image x:Name="Hinh" Width="120" Height="120" Margin="4,0,0,0"/>
  </StackPanel>
</Window>
'@
  $w = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $x))
  $w.FindName('Cau').Text = "V$([char]0xE0)i ph$([char]0xFA)t th$([char]0xF4)i c$([char]0x169)ng $([char]0x111)$([char]0x1B0)$([char]0x1EE3)c, m$([char]0xEC)nh $([char]0xF4)n nh$([char]0xE9)?"
  $w.FindName('Hoc').Content = "H$([char]0x1ECD)c ngay"; $w.FindName('Lai').Content = "10 ph$([char]0xFA)t n$([char]0x1EEF)a"
  $bm = New-Object Windows.Media.Imaging.BitmapImage; $bm.BeginInit(); $bm.UriSource = [Uri]"$Dir\ket.png"; $bm.CacheOption = 'OnLoad'; $bm.EndInit()
  $script:fr = for ($i = 0; $i -lt 37; $i++) { New-Object Windows.Media.Imaging.CroppedBitmap $bm, (New-Object Windows.Int32Rect (($i % 8) * 240), ([math]::Floor($i / 8) * 240), 240, 240) }
  $script:i = 0; $script:dem = 0; $h = $w.FindName('Hinh'); $h.Source = $fr[0]
  $tm = New-Object Windows.Threading.DispatcherTimer; $tm.Interval = [TimeSpan]::FromMilliseconds(16); $dh = [Diagnostics.Stopwatch]::StartNew(); $tm.Add_Tick({ $j = [int][math]::Floor($dh.ElapsedMilliseconds / 50) % 37; if ($j -ne $script:i) { $script:i = $j; $script:dem++; $h.Source = $script:fr[$j] } })
  $script:media = ''; $mp = New-Object Windows.Media.MediaPlayer
  $mp.Add_MediaOpened({ $script:media += ' mo' }); $mp.Add_MediaFailed({ param($s, $e) $script:media += " hong: $($e.ErrorException.Message) $('{0:X}' -f $e.ErrorException.HResult)" })
  $script:tHien = 0
  $w.Add_ContentRendered({ $script:tHien = (Ms) - $t0 })
  $w.Add_SourceInitialized({ $w.UpdateLayout(); $s = [Windows.SystemParameters]::WorkArea; $w.Left = $s.Right - $w.ActualWidth - 4; $w.Top = $s.Bottom - $w.ActualHeight - 4 })
  $w.Add_SizeChanged({ $s = [Windows.SystemParameters]::WorkArea; $w.Left = $s.Right - $w.ActualWidth - 4; $w.Top = $s.Bottom - $w.ActualHeight - 4 })
  $w.Show(); $tm.Start(); $mp.Open([Uri]"$Dir\nhac.mp3"); $mp.Volume = 0.2; $mp.Play()
  $script:go = 0; $k = New-Object Windows.Threading.DispatcherTimer; $k.Interval = [TimeSpan]::FromMilliseconds(100); $k.Add_Tick({ [System.Windows.Forms.SendKeys]::SendWait('b'); $script:go++ }); $k.Start()
  $f = New-Object Windows.Threading.DispatcherFrame; $d = New-Object Windows.Threading.DispatcherTimer; $d.Interval = [TimeSpan]::FromSeconds(5); $d.Add_Tick({ $f.Continue = $false }); $d.Start(); [Windows.Threading.Dispatcher]::PushFrame($f)
  $kq.wpfHienMs = $tHien; $kq.wpfKhung5s = $dem; $kq.wpfTruoc = [N]::T([N]::GetForegroundWindow()); $kq.wpfGo = $go
  $kq.wpfNhan = if (Test-Path "$nn.chu") { ([IO.File]::ReadAllText("$nn.chu") -replace '[^b]', '').Length } else { -1 }
  $kq.nhac = "$media vi tri $($mp.Position.TotalSeconds)"; $kq.wpfCo = "$($w.ActualWidth)x$($w.ActualHeight)"
  Chup "$Out-wpf.png"; $w.Close()
} catch { $kq.wpfLoi = "$_ $($_.InvocationInfo.ScriptLineNumber)" }
[IO.File]::WriteAllText("$nn.dung", '1')
[IO.File]::WriteAllText("$Out.json", ($kq | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
