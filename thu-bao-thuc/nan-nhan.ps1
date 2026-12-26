# Cửa sổ "đang gõ dở": ghi lại chữ nhận được và mỗi lần mất tiêu điểm.
param([string]$Out)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object System.Windows.Forms.Form
$f.Text = 'NAN-NHAN'; $f.Width = 700; $f.Height = 400; $f.StartPosition = 'Manual'; $f.Left = 40; $f.Top = 40
$t = New-Object System.Windows.Forms.TextBox; $t.Multiline = $true; $t.Dock = 'Fill'; $f.Controls.Add($t)
$sw = [Diagnostics.Stopwatch]::StartNew()
$f.Add_Deactivate({ Add-Content -LiteralPath "$Out.mat" -Value ("{0}" -f [DateTimeOffset]::Now.ToUnixTimeMilliseconds()) })
$t.Add_TextChanged({ [IO.File]::WriteAllText("$Out.chu", $t.Text) })
$f.Add_Shown({ $f.Activate(); $t.Focus(); [IO.File]::WriteAllText("$Out.san", '1') })
$tm = New-Object System.Windows.Forms.Timer; $tm.Interval = 200
$tm.Add_Tick({ if (Test-Path "$Out.dung") { $f.Close() } }); $tm.Start()
[System.Windows.Forms.Application]::Run($f)
