# Phase 5-PA, step PA0: download, export and measure the phone models in one go.
#
# Run from the repository folder:
#     powershell -ExecutionPolicy Bypass -File scripts\pa0_run.ps1
# Options:
#     -N 300            number of speechocean762 sentences to score (fewer = faster)
#     -Variants "zipa:int8,zipa:fp32"   only these models (default: all six)
#
# Downloads about 3.7 GB into %LOCALAPPDATA%\toeic-grader\dev-cache (never into the repo).
# Steps already done are skipped, so the script can be stopped and started again.
# The results end up in %LOCALAPPDATA%\toeic-grader\dev-cache\pa0\summary.json.
param(
    [int]$N = 300,
    [string]$Variants = ""
)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

$env:PYTHONIOENCODING = "utf-8"
$env:HF_HUB_DISABLE_XET = "1"          # the chunked download stalled on this machine
$env:HF_HUB_DISABLE_TELEMETRY = "1"
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"

Write-Host "1/4 Cài thư viện chỉ dùng khi đo (torch, transformers, onnx)..."
uv sync --group pa --inexact --no-install-project
if ($LASTEXITCODE -ne 0) { throw "uv sync thất bại" }

Write-Host "2/4 Tải model và speechocean762 (lâu nếu mạng chậm)..."
uv run --no-sync python scripts\pa0_download.py
if ($LASTEXITCODE -ne 0) { throw "Tải thất bại; chạy lại script để tải tiếp" }

Write-Host "3/4 Xuất wav2vec2 sang ONNX và INT8..."
uv run --no-sync python scripts\pa0_export.py
if ($LASTEXITCODE -ne 0) { throw "Xuất ONNX thất bại" }

Write-Host "4/4 Đo tốc độ, RAM và độ khớp với điểm chuyên gia..."
$measure = @("scripts\pa0_measure.py", "--n", "$N")
$answer = Get-ChildItem "$env:LOCALAPPDATA\toeic-grader\sessions\*\audio\q11.wav" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($answer) {
    Write-Host "   Đo thêm tốc độ trên câu 11 của bạn: $($answer.FullName)"
    $measure += @("--session-wav", $answer.FullName)
}
if ($Variants) { $measure += @("--variants", $Variants) }
uv run --no-sync python @measure
if ($LASTEXITCODE -ne 0) { throw "Đo thất bại" }

Write-Host "Xong. Kết quả: $env:LOCALAPPDATA\toeic-grader\dev-cache\pa0\summary.json"
