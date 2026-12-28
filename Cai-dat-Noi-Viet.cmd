@echo off
rem Cai moi truong bo may Noi va Viet, tu dong cai uv va Python 3.12 neu may chua co. Nhap dup de chay.
rem uv tai tu ban phat hanh chinh thuc tren GitHub, ghim phien ban va kiem SHA-256 truoc khi dung, khong chay script tu mang.
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

rem Phien ban uv duoc ghim va SHA-256 cua tep uv-x86_64-pc-windows-msvc.zip, doi chieu tu tep .sha256 cua ban phat hanh va API GitHub
set "UV_VERSION=0.12.20"
set "UV_SHA256=95f9bc30fbb3574d276e28ac4a6de932d25153645853d13da8c21eec3bc88d06"

if not exist "engine\pyproject.toml" (
  echo Khong thay thu muc engine\ trong thu muc Nhip. Hay chay tep nay ngay trong thu muc Nhip.
  if /i not "%~1"=="--yes" pause
  exit /b 1
)

rem Trinh cai Nhip 32-bit mo tep nay bang cmd 32-bit: PROCESSOR_ARCHITECTURE la x86, kien truc that o PROCESSOR_ARCHITEW6432
set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
rem Thu vien nhan dang giong noi ctranslate2 trong engine\uv.lock chua co ban cho Windows ARM64: bao ngay, khong de uv hong giua chung
if /i "%ARCH%"=="ARM64" if not "%NHIP_BO_QUA_KIEM_MAY%"=="1" (
  echo Bo may Noi va Viet chua chay duoc tren Windows ARM64 ^(vd. Surface Pro X, Snapdragon^): thu vien nhan dang giong noi chua co ban cho may nay.
  echo Cac phan khac cua Nhip van dung binh thuong.
  if /i not "%~1"=="--yes" pause
  exit /b 1
)

set "UV="
call :find_uv
if defined UV goto have_uv
rem Bo PSModulePath: mo tu cua so PowerShell 7 thi bien nay tro sang module cua ban 7, Windows PowerShell nap nham
if /i "%ARCH%"=="AMD64" (
  echo Chua thay uv tren may. Dang tai uv %UV_VERSION% tu GitHub qua TLS 1.2 va kiem SHA-256...
  set "PSModulePath="
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $u='https://github.com/astral-sh/uv/releases/download/%UV_VERSION%/uv-x86_64-pc-windows-msvc.zip'; $z=Join-Path $env:TEMP 'nhip-uv-%UV_VERSION%.zip'; for ($i=1; $i -le 3; $i++) { try { Remove-Item -LiteralPath $z -Force -ErrorAction SilentlyContinue; Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -Uri $u -OutFile $z; break } catch { if ($i -lt 3) { Write-Host ('Tai uv lan ' + $i + ' chua thanh cong, thu lai sau 3 giay...'); Start-Sleep -Seconds 3 } else { throw } } }; $h=(Get-FileHash -Algorithm SHA256 -LiteralPath $z).Hash.ToLower(); if ($h -ne '%UV_SHA256%') { Remove-Item -LiteralPath $z -Force; Write-Host ('SHA-256 khong khop, khong dung tep tai ve: ' + $h); exit 2 }; $d=Join-Path $env:USERPROFILE '.local\bin'; New-Item -ItemType Directory -Force -Path $d | Out-Null; Expand-Archive -Force -LiteralPath $z -DestinationPath $d; Remove-Item -LiteralPath $z -Force"
  if errorlevel 2 if not errorlevel 3 (
    echo.
    echo Dung cai dat vi SHA-256 cua tep uv tai tu GitHub khong khop ma da ghim. Khong chuyen sang winget.
    echo Hay kiem tra lai mang, proxy hoac ban phat hanh uv roi thu lai sau.
    if /i not "%~1"=="--yes" pause
    exit /b 2
  )
  call :find_uv
  if defined UV goto have_uv
)

where winget >nul 2>nul
if not errorlevel 1 (
  echo Thu cai uv bang winget...
  winget install --id=astral-sh.uv -e --accept-source-agreements --accept-package-agreements
  call :find_uv
  if defined UV goto have_uv
)

echo.
echo Khong tu cai duoc uv sau khi thu tai tu GitHub va winget.
echo Hay kiem tra ket noi mang, VPN/proxy hoac tuong lua, hoac cai uv thu cong tai:
echo   https://docs.astral.sh/uv/getting-started/installation/
echo Xong thi dong cua so nay va nhap dup lai Cai-dat-Noi-Viet.cmd.
if /i not "%~1"=="--yes" pause
exit /b 1

:have_uv
echo Dang cai Python 3.12 va thu vien Noi va Viet bang "%UV%"...
echo Lan dau co the mat 1 den 3 phut tuy toc do mang.
pushd "%~dp0engine"
"%UV%" sync --locked --no-dev --extra youtube
set "RC=%ERRORLEVEL%"
popd

if not "%RC%"=="0" (
  echo.
  echo Cai dat chua xong, ma loi %RC%. Xem loi cua uv o tren. Thuong gap:
  echo  - mat mang hoac mang yeu: kiem tra ket noi mang, VPN/proxy roi thu lai;
  echo  - Nhip dang mo, giu tep trong engine\.venv: dong Nhip roi chay lai;
  echo  - uv qua cu, khong doc duoc engine\uv.lock: cap nhat uv, vd. winget upgrade astral-sh.uv hoac uv self update.
  echo Xong thi nhap dup lai Cai-dat-Noi-Viet.cmd.
  if /i not "%~1"=="--yes" pause
  exit /b %RC%
)

if not exist "engine\.venv\Scripts\python.exe" (
  echo.
  echo Khong thay engine\.venv\Scripts\python.exe sau khi chay uv sync.
  if /i not "%~1"=="--yes" pause
  exit /b 1
)

echo.
echo Xong! Bo may Noi va Viet da san sang.
echo Hay mo Nhip TOEIC (hoac quay lai trang Nhip dang mo) va bam "Kiem tra lai" hoac "Khoi dong lai bo may" trong muc Noi va Viet.
if /i not "%~1"=="--yes" pause
exit /b 0

:find_uv
where uv >nul 2>nul
if not errorlevel 1 (
  set "UV=uv"
  goto :eof
)
if exist "%USERPROFILE%\.local\bin\uv.exe" (
  set "UV=%USERPROFILE%\.local\bin\uv.exe"
  goto :eof
)
if exist "%USERPROFILE%\.cargo\bin\uv.exe" (
  set "UV=%USERPROFILE%\.cargo\bin\uv.exe"
  goto :eof
)
if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\uv.exe" (
  set "UV=%LOCALAPPDATA%\Microsoft\WinGet\Links\uv.exe"
  goto :eof
)
goto :eof
