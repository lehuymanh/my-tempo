# Tai Node.js 24 LTS ban moi nhat tu nodejs.org cho Windows (x64 hoac arm64), kiem ma SHA-256 theo SHASUMS256.txt cua
# nodejs.org, roi chep node.exe va LICENSE vao thu muc dich (mac dinh runtime\ canh thu muc tools\).
# Cai-dat-Nhip.cmd chi goi tep nay khi goi khong kem runtime\node.exe va may chua co Node.js du moi.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\tai-node.ps1 [-Dich <thu muc>]
# Chi ASCII: PowerShell 5.1 doc tep .ps1 khong BOM theo bang ma ANSI.
param([string]$Dich = (Join-Path (Split-Path -Parent $PSScriptRoot) 'runtime'))
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
$base = 'https://nodejs.org/dist/latest-v24.x/'
$sums = (Invoke-WebRequest -UseBasicParsing -Uri ($base + 'SHASUMS256.txt')).Content
$line = ($sums -split "`n") | Where-Object { $_ -match ('node-v24\.\d+\.\d+-win-' + $arch + '\.zip\s*$') } | Select-Object -First 1
if (-not $line) { throw ('khong thay ban Node.js 24 cho win-' + $arch + ' tren nodejs.org') }
$parts = $line.Trim() -split '\s+'
$hash = $parts[0].ToLower()
$name = $parts[1]
$tmp = Join-Path $env:TEMP ('nhip-node-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp $name
  Write-Output ('Dang tai ' + $name + ' ...')
  Invoke-WebRequest -UseBasicParsing -Uri ($base + $name) -OutFile $zip
  # .NET thay cho Get-FileHash, Expand-Archive: chay duoc ca khi PSModulePath tro nham sang module cua PowerShell 7
  $fs = [IO.File]::OpenRead($zip)
  try { $got = (([Security.Cryptography.SHA256]::Create().ComputeHash($fs)) | ForEach-Object { $_.ToString('x2') }) -join '' } finally { $fs.Dispose() }
  if ($got -ne $hash) { throw ('ma SHA-256 khong khop: tep tai ve bi hong hoac bi thay doi (' + $got + ')') }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp)
  $dir = Join-Path $tmp ($name -replace '\.zip$', '')
  New-Item -ItemType Directory -Force -Path $Dich | Out-Null
  Copy-Item -LiteralPath (Join-Path $dir 'node.exe') -Destination (Join-Path $Dich 'node.exe') -Force
  Copy-Item -LiteralPath (Join-Path $dir 'LICENSE') -Destination (Join-Path $Dich 'LICENSE') -Force
  Write-Output ('Da tai ' + $name + ' (ma SHA-256 khop) vao ' + $Dich)
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
