# Nhip TOEIC: cua so bao thuc kieu thong bao nho (WPF, Windows PowerShell 5.1). Tool: tools/lib/alarm-window.mjs.
# Tep nay CHI chua ASCII: chu co dau di vao qua JSON (\uXXXX) tren stdin, khong bao gio ghep vao ma lenh.
# Giao thuc: xem dau tools/lib/alarm-window.mjs. stdin: moi dong mot JSON {"c": "<lenh>", ...}; stdout: moi dong mot su kien.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Say([string]$s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
function B64([string]$s) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) }
function Fail([string]$w, $e) {
  $m = [string]$e
  try { if ($e.InvocationInfo) { $m = $m + ' [dong ' + $e.InvocationInfo.ScriptLineNumber + ']' } } catch { }
  Say ('loi:' + $w + ':' + (B64 $m))
}

$cs = @'
using System;
using System.Collections.Concurrent;
using System.Text;
using System.Threading;
using System.Runtime.InteropServices;
public static class Aw {
  public static ConcurrentQueue<string> Q = new ConcurrentQueue<string>();
  public static volatile bool Eof;
  public static void Start() {
    Thread th = new Thread(new ThreadStart(ReadLoop));
    th.IsBackground = true;
    th.Start();
  }
  static void ReadLoop() {
    try {
      string l;
      while ((l = Console.In.ReadLine()) != null) { Q.Enqueue(l); }
    } catch (Exception) { }
    Eof = true;
  }
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  delegate bool EnumCb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumCb cb, IntPtr l);
  public static int NotifyState() {
    int s;
    int hr = SHQueryUserNotificationState(out s);
    return hr == 0 ? s : -1;
  }
  // Co cua so nhin thay nao co tieu de chua `part` (khong phan biet hoa thuong) ma khong chua `not` khong
  public static bool Seen(string part, string not) {
    bool found = false;
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      StringBuilder sb = new StringBuilder(300);
      GetWindowTextW(h, sb, 300);
      string t = sb.ToString();
      if (t.Length > 0 && t.IndexOf(part, StringComparison.OrdinalIgnoreCase) >= 0 && (not.Length == 0 || t.IndexOf(not, StringComparison.OrdinalIgnoreCase) < 0)) { found = true; return false; }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
'@

if ([Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA') { Fail 'sta' 'PowerShell khong chay o che do STA'; exit 4 }
try {
  Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
  Add-Type -TypeDefinition $cs
  [void][Aw]::SetProcessDPIAware()
} catch { Fail 'nap' $_; exit 3 }

# ---------- Giao dien ----------
# Mau theo token cua Nhip (css/tokens.css): sang va toi. Chi la chuoi co dinh trong tep nay.
function Pal([string]$t) {
  if ($t -eq 'dark') {
    return @{ card = '#FF1B1D1F'; line = '#FF3A3F44'; ink = '#FFECEAE4'; ink2 = '#FFC3C1BA'; brand = '#FF2CB08F'; onbrand = '#FF0B1411'; ring = '#FF5FCBAD'; icon = '#FFC3C1BA' }
  }
  return @{ card = '#FFFFFFFF'; line = '#FFE3E1DA'; ink = '#FF1B1E21'; ink2 = '#FF464B52'; brand = '#FF0F7A63'; onbrand = '#FFFFFFFF'; ring = '#FF0F7A63'; icon = '#FF464B52' }
}

$xamlTpl = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent" Topmost="True" ShowActivated="False" ShowInTaskbar="False"
        ResizeMode="NoResize" SizeToContent="WidthAndHeight" FontFamily="Segoe UI" FontSize="15" UseLayoutRounding="True" SnapsToDevicePixels="True">
  <Window.Resources>
    <Style x:Key="Nut" TargetType="Button">
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="FontSize" Value="15"/>
      <Setter Property="MinHeight" Value="40"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="B" CornerRadius="10" Background="{TemplateBinding Background}" BorderBrush="Transparent" BorderThickness="2" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="B" Property="Opacity" Value="0.86"/></Trigger>
              <Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="B" Property="BorderBrush" Value="@RING@"/></Trigger>
              <Trigger Property="IsPressed" Value="True"><Setter TargetName="B" Property="Opacity" Value="0.7"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="Bieu" TargetType="Button">
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Width" Value="32"/>
      <Setter Property="Height" Value="32"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="B" CornerRadius="8" Background="Transparent" BorderBrush="Transparent" BorderThickness="2">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="B" Property="Background" Value="@LINE@"/></Trigger>
              <Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="B" Property="BorderBrush" Value="@RING@"/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>
  <Grid x:Name="Raiz" Margin="18">
    <Grid.RenderTransform><TranslateTransform x:Name="Truot" X="0"/></Grid.RenderTransform>
    <Grid.ColumnDefinitions><ColumnDefinition Width="Auto"/><ColumnDefinition Width="Auto"/></Grid.ColumnDefinitions>
    <Grid x:Name="Bong" Grid.Column="0" VerticalAlignment="Bottom" Margin="0,0,0,16" MaxWidth="272">
      <Border x:Name="The" Background="@CARD@" BorderBrush="@LINE@" BorderThickness="1" CornerRadius="16" Padding="16,6,14,14" Margin="0,0,9,0">
        <Border.Effect><DropShadowEffect BlurRadius="18" ShadowDepth="3" Opacity="0.28" Color="Black"/></Border.Effect>
        <StackPanel>
          <StackPanel Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,0,-8,0">
            <Button x:Name="Loa" Style="{StaticResource Bieu}" TabIndex="3" Visibility="Collapsed">
              <Canvas Width="18" Height="18">
                <Path Data="M2,7 L6,7 L10,3 L10,15 L6,11 L2,11 Z" Fill="@ICON@"/>
                <Path Data="M12.5,6 Q15,9 12.5,12" Stroke="@ICON@" StrokeThickness="1.6" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
              </Canvas>
            </Button>
            <Button x:Name="Thoi" Style="{StaticResource Bieu}" TabIndex="2">
              <Canvas Width="14" Height="14">
                <Path Data="M2,2 L12,12 M12,2 L2,12" Stroke="@ICON@" StrokeThickness="1.8" StrokeStartLineCap="Round" StrokeEndLineCap="Round"/>
              </Canvas>
            </Button>
          </StackPanel>
          <TextBlock x:Name="Cau" TextWrapping="Wrap" FontSize="15" FontWeight="SemiBold" Foreground="@INK@"/>
          <TextBlock x:Name="Muon" TextWrapping="Wrap" FontSize="14" Foreground="@INK2@" Margin="0,4,0,0" Visibility="Collapsed"/>
          <WrapPanel x:Name="Nuts" Margin="0,12,0,0" Orientation="Horizontal">
            <Button x:Name="Hoc" Style="{StaticResource Nut}" TabIndex="0" Background="@BRAND@" Foreground="@ONBRAND@" FontWeight="SemiBold" Padding="16,6" Margin="0,0,6,0"/>
            <Button x:Name="Lai" Style="{StaticResource Nut}" TabIndex="1" Background="Transparent" Foreground="@INK2@" Padding="12,6"/>
          </WrapPanel>
        </StackPanel>
      </Border>
      <Path Data="M0,0 L10,9 L0,18 Z" Fill="@CARD@" HorizontalAlignment="Right" VerticalAlignment="Bottom" Margin="0,0,0,26"/>
    </Grid>
    <Image x:Name="Hinh" Grid.Column="1" Width="120" Height="120" VerticalAlignment="Bottom" Margin="0,0,0,0" Cursor="Hand" RenderOptions.BitmapScalingMode="HighQuality"/>
  </Grid>
</Window>
'@

# ---------- Trang thai ----------
$script:w = $null; $script:ui = @{}; $script:closing = $false
$script:anim = $false; $script:frames = @(); $script:cur = -1; $script:buoc = 50.0; $script:tu = 0; $script:n = 0
$script:sw = [Diagnostics.Stopwatch]::StartNew()
$script:imgs = @{}
$script:mp = $null; $script:song = $null
$script:calm = $false; $script:pinned = $false; $script:hideAt = 0
$script:anchorR = 0.0; $script:anchorB = 0.0
$script:down = $false; $script:moved = $false; $script:downX = 0.0; $script:downY = 0.0
$script:watch = $null
$script:errSeen = @{}
$script:lastAlive = 0
$script:nodePid = 0
try { $script:nodePid = [int]$env:NHIP_AW_NODE_PID } catch { $script:nodePid = 0 }

function Safe([string]$w, [scriptblock]$f) {
  try { & $f } catch {
    $k = $w + ':' + [string]$_
    if (-not $script:errSeen.ContainsKey($k)) { $script:errSeen[$k] = 1; Fail $w $_ }
  }
}
function Now-Ms { return $script:sw.ElapsedMilliseconds }

function Place {
  if (-not $script:w) { return }
  $w = $script:w
  $w.Left = $script:anchorR - $w.ActualWidth
  $w.Top = $script:anchorB - $w.ActualHeight
}

function Show-Speaker([bool]$on) {
  if ($script:ui.Loa) { if ($on) { $script:ui.Loa.Visibility = 'Visible' } else { $script:ui.Loa.Visibility = 'Collapsed' } }
}

# ---------- Nhac ----------
function Stop-Song {
  if ($script:mp) { try { $script:mp.Stop(); $script:mp.Close() } catch { } $script:mp = $null }
  $script:song = $null
  Show-Speaker $false
}
function Start-Song($c) {
  Stop-Song
  $mp = New-Object Windows.Media.MediaPlayer
  $mp.Add_MediaFailed({ param($s, $e) $m = ''; try { $m = $e.ErrorException.Message + ' 0x' + ('{0:X}' -f $e.ErrorException.HResult) } catch { }; Say ('nhac-loi:' + (B64 $m)) })
  $mp.Add_MediaEnded({ Safe 'nhac' { if ($script:mp) { $script:mp.Position = [TimeSpan]::Zero; $script:mp.Play() } } })
  $mp.Volume = 0.0
  $mp.Open([Uri][string]$c.mp3)
  $mp.Play()
  $script:mp = $mp
  $script:song = @{ t0 = (Now-Ms); gain = [double]$c.gain; loop = [double]$c.giay; total = [double]$c.tong; vao = [double]$c.vao; ra = [double]$c.ra }
  Show-Speaker $true
}
function Tick-Song {
  $s = $script:song
  if (-not $s -or -not $script:mp) { return }
  $e = ((Now-Ms) - $s.t0) / 1000.0
  if ($e -ge $s.total) { Stop-Song; Say 'nhac-xong'; return }
  $f = 1.0
  if ($s.vao -gt 0 -and $e -lt $s.vao) { $f = [math]::Pow(10.0, -2.0 * (1.0 - $e / $s.vao)) }
  $r = $s.total - $e
  if ($s.ra -gt 0 -and $r -lt $s.ra) { $f = [math]::Min($f, [math]::Pow(10.0, -2.0 * (1.0 - $r / $s.ra))) }
  $v = $s.gain * $f
  if ($v -gt 1.0) { $v = 1.0 }
  $script:mp.Volume = $v
  if ($s.loop -gt 0 -and $script:mp.Position.TotalSeconds -ge $s.loop) { $script:mp.Position = [TimeSpan]::Zero }
}

# ---------- Hinh linh vat ----------
function Set-Frame([int]$i) {
  if ($i -eq $script:cur -or $i -lt 0 -or $i -ge $script:frames.Count) { return }
  $script:cur = $i
  $script:ui.Hinh.Source = $script:frames[$i]
}
function Set-Pose($c) {
  $tep = [string]$c.tep
  if (-not $script:imgs.ContainsKey($tep)) {
    $bm = New-Object Windows.Media.Imaging.BitmapImage
    $bm.BeginInit(); $bm.UriSource = [Uri]$tep; $bm.CacheOption = 'OnLoad'; $bm.EndInit(); $bm.Freeze()
    $script:imgs[$tep] = $bm
  }
  $bm = $script:imgs[$tep]
  $px = [int]$c.px; $cot = [int]$c.cot; $n = [int]$c.n
  $fr = New-Object System.Collections.ArrayList
  for ($i = 0; $i -lt $n; $i++) {
    $r = New-Object Windows.Int32Rect (($i % $cot) * $px), ([math]::Floor($i / $cot) * $px), $px, $px
    $cb = New-Object Windows.Media.Imaging.CroppedBitmap $bm, $r
    $cb.Freeze()
    [void]$fr.Add($cb)
  }
  $script:frames = $fr; $script:n = $n; $script:tu = [int]$c.tu; $script:buoc = [double]$c.buoc
  $script:cur = -1
  $still = [bool]$c.tinh
  try { if (-not [Windows.SystemParameters]::ClientAreaAnimation) { $still = $true } } catch { }
  $script:anim = (-not $still) -and ($n -gt 1)
  $script:t0 = Now-Ms
  if ($script:anim) { Set-Frame 0 } else { Set-Frame ([math]::Min([int]$c.tu, $n - 1)) }
}
function Tick-Frame {
  if (-not $script:anim -or -not $script:w) { return }
  $p = [int][math]::Floor(((Now-Ms) - $script:t0) / $script:buoc)
  if ($p -ge $script:n) { $m = $script:n - $script:tu; if ($m -lt 1) { $m = 1 }; $p = $script:tu + (($p - $script:tu) % $m) }
  Set-Frame $p
}

# ---------- Cua so ----------
function Press([string]$id) {
  if ($id -eq 'hoc') { try { [void][Aw]::AllowSetForegroundWindow(-1) } catch { } }
  Stop-Song
  Say ('bam:' + $id)
}
function Set-Bubble([bool]$on) {
  if (-not $script:w) { return }
  if ($on) { $script:ui.Bong.Visibility = 'Visible' } else { $script:ui.Bong.Visibility = 'Collapsed' }
}
function Close-Win {
  Stop-Song
  if ($script:w) {
    $script:closing = $true
    try { $script:w.Close() } catch { }
    $script:w = $null; $script:ui = @{}
    $script:anim = $false
    $script:closing = $false
  }
  $script:calm = $false; $script:pinned = $false
}
function Open-Win($c) {
  Close-Win
  $p = Pal ([string]$c.theme)
  $x = $xamlTpl.Replace('@CARD@', $p.card).Replace('@LINE@', $p.line).Replace('@INK@', $p.ink).Replace('@INK2@', $p.ink2).Replace('@BRAND@', $p.brand).Replace('@ONBRAND@', $p.onbrand).Replace('@RING@', $p.ring).Replace('@ICON@', $p.icon)
  $w = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader ([xml]$x)))
  $ui = @{}
  foreach ($k in 'Raiz', 'Truot', 'Bong', 'The', 'Cau', 'Muon', 'Nuts', 'Hoc', 'Lai', 'Thoi', 'Loa', 'Hinh') { $ui[$k] = $w.FindName($k) }
  $script:w = $w; $script:ui = $ui
  $titulo = [string]$c.titulo
  $w.Title = $titulo
  [Windows.Automation.AutomationProperties]::SetName($w, $titulo)
  $ui.Cau.Text = [string]$c.cau
  if ([string]$c.muon -ne '') { $ui.Muon.Text = [string]$c.muon; $ui.Muon.Visibility = 'Visible' }
  $ui.Hoc.Content = [string]$c.hoc
  [Windows.Automation.AutomationProperties]::SetName($ui.Hoc, [string]$c.hoc)
  $script:phuId = [string]$c.phu.id
  $ui.Lai.Content = [string]$c.phu.chu
  [Windows.Automation.AutomationProperties]::SetName($ui.Lai, [string]$c.phu.chu)
  $ui.Thoi.ToolTip = [string]$c.thoi
  [Windows.Automation.AutomationProperties]::SetName($ui.Thoi, [string]$c.thoi)
  $ui.Loa.ToolTip = [string]$c.loa
  [Windows.Automation.AutomationProperties]::SetName($ui.Loa, [string]$c.loa)
  [Windows.Automation.AutomationProperties]::SetName($ui.Hinh, [string]$c.titulo)
  # menu chuot phai tren linh vat
  $menu = New-Object Windows.Controls.ContextMenu
  foreach ($m in $c.menu) {
    $mi = New-Object Windows.Controls.MenuItem
    $mi.Header = [string]$m.chu
    $mi.Tag = [string]$m.id
    $mi.Add_Click({ param($s, $e) Safe 'menu' { Press ([string]$s.Tag) } })
    [void]$menu.Items.Add($mi)
  }
  $ui.Hinh.ContextMenu = $menu
  # nut
  $ui.Hoc.Add_Click({ Safe 'nut' { Press 'hoc' } })
  $ui.Lai.Add_Click({ Safe 'nut' { Press $script:phuId } })
  $ui.Thoi.Add_Click({ Safe 'nut' { Press 'thoi' } })
  $ui.Loa.Add_Click({ Safe 'nut' { Stop-Song; Say 'bam:tat-nhac' } })
  $w.Add_KeyDown({ param($s, $e) Safe 'phim' { if ($e.Key -eq 'Escape') { Press 'thoi' } } })
  # linh vat: bam = tat nhac, lan sau mo/thu bong loi; keo duoc
  $ui.Hinh.Add_MouseLeftButtonDown({ param($s, $e)
    Safe 'chuot' {
      $pt = $script:w.PointToScreen($e.GetPosition($script:w))
      $script:down = $true; $script:moved = $false; $script:downX = $pt.X; $script:downY = $pt.Y
    }
  })
  $ui.Hinh.Add_MouseMove({ param($s, $e)
    Safe 'chuot' {
      if ($script:down -and -not $script:moved -and $e.LeftButton -eq 'Pressed') {
        $pt = $script:w.PointToScreen($e.GetPosition($script:w))
        if ([math]::Abs($pt.X - $script:downX) -gt 4 -or [math]::Abs($pt.Y - $script:downY) -gt 4) {
          $script:moved = $true
          $script:w.DragMove()
          $script:down = $false
          $script:anchorR = $script:w.Left + $script:w.ActualWidth
          $script:anchorB = $script:w.Top + $script:w.ActualHeight
        }
      }
    }
  })
  $ui.Hinh.Add_MouseLeftButtonUp({ param($s, $e)
    Safe 'chuot' {
      if ($script:down -and -not $script:moved) {
        Say 'tuong-tac'
        if ($script:song) { Stop-Song }
        elseif ($script:ui.Bong.Visibility -eq 'Visible' -and ($script:pinned -or -not $script:calm)) { Set-Bubble $false; $script:pinned = $false; $script:calm = $true }
        else { Set-Bubble $true; $script:pinned = $true }
      }
      $script:down = $false
    }
  })
  # re chuot vao: bong loi hien lai khi dang thu gon; roi ra thi thu lai sau 2,5 giay
  $w.Add_MouseEnter({ Safe 'chuot' { if ($script:calm) { Set-Bubble $true; $script:hideAt = 0 } } })
  $w.Add_MouseLeave({ Safe 'chuot' { if ($script:calm -and -not $script:pinned) { $script:hideAt = (Now-Ms) + 2500 } } })
  $w.Add_Closed({ if (-not $script:closing) { $script:w = $null; $script:anim = $false; Stop-Song; Say 'dong' } })
  $w.Add_SourceInitialized({ Safe 'vitri' { $wa = [Windows.SystemParameters]::WorkArea; if ($script:anchorR -le 0) { $script:anchorR = $wa.Right - 6; $script:anchorB = $wa.Bottom - 6 }; $script:w.UpdateLayout(); Place } })
  $w.Add_SizeChanged({ Safe 'vitri' { Place } })
  $w.Add_ContentRendered({ Say 'hien-xong' })
  if ($c.dang) { Set-Pose $c.dang }
  $anim = -not [bool]$c.tinh
  try { if (-not [Windows.SystemParameters]::ClientAreaAnimation) { $anim = $false } } catch { }
  if ($anim) { $w.Opacity = 0.0 }
  $w.Show()
  if ($anim) {
    $dur = New-Object Windows.Duration ([TimeSpan]::FromMilliseconds(240))
    $fade = New-Object Windows.Media.Animation.DoubleAnimation 0.0, 1.0, $dur
    $w.BeginAnimation([Windows.UIElement]::OpacityProperty, $fade)
    $sl = New-Object Windows.Media.Animation.DoubleAnimation 36.0, 0.0, $dur
    $ease = New-Object Windows.Media.Animation.CubicEase
    $ease.EasingMode = 'EaseOut'
    $sl.EasingFunction = $ease
    $ui.Truot.BeginAnimation([Windows.Media.TranslateTransform]::XProperty, $sl)
  }
}

# ---------- Lenh ----------
function Do-Cmd($c) {
  switch ([string]$c.c) {
    'hien' { Open-Win $c }
    'dang' { if ($script:w) { Set-Pose $c } }
    'chu' {
      if ($script:w) {
        $script:ui.Cau.Text = [string]$c.cau
        if ([string]$c.muon -ne '') { $script:ui.Muon.Text = [string]$c.muon; $script:ui.Muon.Visibility = 'Visible' } else { $script:ui.Muon.Visibility = 'Collapsed' }
        if ($c.nut -eq $false) { $script:ui.Nuts.Visibility = 'Collapsed'; $script:ui.Thoi.Visibility = 'Collapsed' } else { $script:ui.Nuts.Visibility = 'Visible'; $script:ui.Thoi.Visibility = 'Visible' }
        Set-Bubble $true; $script:calm = $false
      }
    }
    'nut' {
      if ($script:w) {
        $script:ui.Hoc.Content = [string]$c.hoc
        if ($c.phu) { $script:phuId = [string]$c.phu.id; $script:ui.Lai.Content = [string]$c.phu.chu; $script:ui.Lai.Visibility = 'Visible' } else { $script:ui.Lai.Visibility = 'Collapsed' }
      }
    }
    'nhac' { if ($script:w) { if ($c.tat) { Stop-Song } else { Start-Song $c } } }
    'thu-gon' { if ($script:w) { if ($c.mo) { $script:calm = $false; Set-Bubble $true } else { $script:calm = $true; $script:pinned = $false; Set-Bubble $false } } }
    'doi-nhip' { $script:watch = @{ khop = [string]$c.khop; tru = [string]$c.tru; hetHan = (Now-Ms) + 30000 } }
    'hoi' { Say ('tb:' + [Aw]::NotifyState()) }
    'dong' { Close-Win; Say 'dong-xong' }
    'thoat' { Close-Win; [Windows.Threading.Dispatcher]::CurrentDispatcher.InvokeShutdown() }
    default { }
  }
}

function Tick-All {
  $l = $null
  while ([Aw]::Q.TryDequeue([ref]$l)) {
    $line = $l
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    Safe 'lenh' { Do-Cmd ($line | ConvertFrom-Json) }
  }
  Safe 'hinh' { Tick-Frame }
  Safe 'nhac' { Tick-Song }
  $t = Now-Ms
  if ($script:hideAt -gt 0 -and $t -ge $script:hideAt) { $script:hideAt = 0; if ($script:calm -and -not $script:pinned) { Set-Bubble $false } }
  if ($script:watch) {
    if ($t -ge $script:watch.hetHan) { $script:watch = $null }
    elseif ([Aw]::Seen($script:watch.khop, $script:watch.tru)) { $script:watch = $null; Say 'nhip-hien' }
  }
  if ($t - $script:lastAlive -ge 2000) {
    $script:lastAlive = $t
    if ($script:nodePid -gt 0) {
      $gone = $false
      try { [void][Diagnostics.Process]::GetProcessById($script:nodePid) } catch { $gone = $true }
      if ($gone) { [Aw]::Eof = $true }
    }
  }
  if ([Aw]::Eof -and [Aw]::Q.IsEmpty) { Close-Win; [Windows.Threading.Dispatcher]::CurrentDispatcher.InvokeShutdown() }
}

try {
  [Aw]::Start()
  $tm = New-Object Windows.Threading.DispatcherTimer
  $tm.Interval = [TimeSpan]::FromMilliseconds(16)
  $tm.Add_Tick({ Safe 'tick' { Tick-All } })
  $tm.Start()
  Say 'san-sang'
  [Windows.Threading.Dispatcher]::Run()
} catch { Fail 'chay' $_; exit 5 }
exit 0
