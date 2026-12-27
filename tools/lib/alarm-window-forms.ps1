# Nhip TOEIC: hop bao thuc DU PHONG (WinForms) khi WPF khong nap duoc. Cung giao thuc voi alarm-window.ps1
# (tools/lib/alarm-window.mjs): chi co chu va nut, khong linh vat, tieng he thong, khong cuop ban phim (WS_EX_NOACTIVATE).
# Tep nay CHI chua ASCII: chu co dau di vao qua JSON (\uXXXX) tren stdin.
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
using System.Drawing;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;
public class AwForm : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.ExStyle = cp.ExStyle | 0x08000000 | 0x00000008;
      return cp;
    }
  }
}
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
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  Add-Type -TypeDefinition $cs -ReferencedAssemblies System.Windows.Forms, System.Drawing
  [Windows.Forms.Application]::EnableVisualStyles()
} catch { Fail 'nap' $_; exit 3 }

$script:f = $null; $script:ui = @{}; $script:closing = $false; $script:phuId = 'lai'
$script:watch = $null; $script:lastAlive = 0
$script:sw = [Diagnostics.Stopwatch]::StartNew()
$script:nodePid = 0
try { $script:nodePid = [int]$env:NHIP_AW_NODE_PID } catch { $script:nodePid = 0 }
function Now-Ms { return $script:sw.ElapsedMilliseconds }

function Press([string]$id) {
  if ($id -eq 'hoc') { try { [void][Aw]::AllowSetForegroundWindow(-1) } catch { } }
  Say ('bam:' + $id)
}
function Close-Form {
  if ($script:f) {
    $script:closing = $true
    try { $script:f.Close(); $script:f.Dispose() } catch { }
    $script:f = $null; $script:ui = @{}
    $script:closing = $false
  }
}
function Place-Form {
  if (-not $script:f) { return }
  $wa = [Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $script:f.Location = New-Object Drawing.Point ($wa.Right - $script:f.Width - 12), ($wa.Bottom - $script:f.Height - 12)
}
function Open-Form($c) {
  Close-Form
  $f = New-Object AwForm
  $f.Text = [string]$c.titulo
  $f.FormBorderStyle = 'FixedToolWindow'
  $f.StartPosition = 'Manual'
  $f.TopMost = $true
  $f.ShowInTaskbar = $false
  $f.AutoSize = $true
  $f.AutoSizeMode = 'GrowAndShrink'
  $f.Padding = New-Object Windows.Forms.Padding 14
  $f.Font = New-Object Drawing.Font 'Segoe UI', 11
  $panel = New-Object Windows.Forms.FlowLayoutPanel
  $panel.FlowDirection = 'TopDown'; $panel.WrapContents = $false; $panel.AutoSize = $true; $panel.AutoSizeMode = 'GrowAndShrink'
  $cau = New-Object Windows.Forms.Label
  $cau.AutoSize = $true; $cau.MaximumSize = New-Object Drawing.Size 300, 0; $cau.Text = [string]$c.cau
  $muon = New-Object Windows.Forms.Label
  $muon.AutoSize = $true; $muon.MaximumSize = New-Object Drawing.Size 300, 0; $muon.Text = [string]$c.muon; $muon.Visible = ([string]$c.muon -ne '')
  $nuts = New-Object Windows.Forms.FlowLayoutPanel
  $nuts.FlowDirection = 'LeftToRight'; $nuts.AutoSize = $true; $nuts.AutoSizeMode = 'GrowAndShrink'
  $hoc = New-Object Windows.Forms.Button
  $hoc.AutoSize = $true; $hoc.MinimumSize = New-Object Drawing.Size 0, 36; $hoc.Text = [string]$c.hoc; $hoc.AccessibleName = [string]$c.hoc
  $lai = New-Object Windows.Forms.Button
  $lai.AutoSize = $true; $lai.MinimumSize = New-Object Drawing.Size 0, 36; $lai.Text = [string]$c.phu.chu; $lai.AccessibleName = [string]$c.phu.chu
  $thoi = New-Object Windows.Forms.Button
  $thoi.AutoSize = $true; $thoi.MinimumSize = New-Object Drawing.Size 0, 36; $thoi.Text = [string]$c.thoi; $thoi.AccessibleName = [string]$c.thoi
  $script:phuId = [string]$c.phu.id
  $hoc.Add_Click({ Press 'hoc' })
  $lai.Add_Click({ Press $script:phuId })
  $thoi.Add_Click({ Press 'thoi' })
  [void]$nuts.Controls.Add($hoc); [void]$nuts.Controls.Add($lai); [void]$nuts.Controls.Add($thoi)
  [void]$panel.Controls.Add($cau); [void]$panel.Controls.Add($muon); [void]$panel.Controls.Add($nuts)
  [void]$f.Controls.Add($panel)
  $f.Add_KeyDown({ param($s, $e) if ($e.KeyCode -eq 'Escape') { Press 'thoi' } })
  $f.KeyPreview = $true
  $f.Add_FormClosed({ if (-not $script:closing) { $script:f = $null; Say 'dong' } })
  $f.Add_Shown({ Place-Form; Say 'hien-xong' })
  $script:f = $f; $script:ui = @{ cau = $cau; muon = $muon; nuts = $nuts }
  $f.Show()
  Place-Form
  if (-not [bool]$c.silent) { try { [Media.SystemSounds]::Asterisk.Play() } catch { } }
}

function Do-Cmd($c) {
  switch ([string]$c.c) {
    'hien' { Open-Form $c }
    'chu' {
      if ($script:f) {
        $script:ui.cau.Text = [string]$c.cau
        $script:ui.muon.Text = [string]$c.muon; $script:ui.muon.Visible = ([string]$c.muon -ne '')
        $script:ui.nuts.Visible = -not ($c.nut -eq $false)
        Place-Form
      }
    }
    'doi-nhip' { $script:watch = @{ khop = [string]$c.khop; tru = [string]$c.tru; hetHan = (Now-Ms) + 30000 } }
    'hoi' { Say ('tb:' + [Aw]::NotifyState()) }
    'dong' { Close-Form; Say 'dong-xong' }
    'thoat' { Close-Form; [Windows.Forms.Application]::ExitThread() }
    default { }
  }
}

function Tick-All {
  $l = $null
  while ([Aw]::Q.TryDequeue([ref]$l)) {
    $line = $l
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try { Do-Cmd ($line | ConvertFrom-Json) } catch { Fail 'lenh' $_ }
  }
  $t = Now-Ms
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
  if ([Aw]::Eof -and [Aw]::Q.IsEmpty) { Close-Form; [Windows.Forms.Application]::ExitThread() }
}

try {
  [Aw]::Start()
  $tm = New-Object Windows.Forms.Timer
  $tm.Interval = 50
  $tm.Add_Tick({ try { Tick-All } catch { Fail 'tick' $_ } })
  $tm.Start()
  Say 'san-sang'
  [Windows.Forms.Application]::Run()
} catch { Fail 'chay' $_; exit 5 }
exit 0
