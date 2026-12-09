@echo off
rem Cai moi truong bo may Noi va Viet, tu dong cai uv va Python 3.12 neu may chua co. Nhap dup de chay.
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

if not exist "engine\pyproject.toml" (
  echo Khong thay thu muc engine\ trong thu muc Nhip. Hay chay tep nay ngay trong thu muc Nhip.
  if /i not "%~1"=="--yes" pause
  exit /b 1
)

set "UV="
call :find_uv
if defined UV goto have_uv

echo Chua thay uv tren may. Dang tu dong cai uv...
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"
call :find_uv
if defined UV goto have_uv

where winget >nul 2>nul
if not errorlevel 1 (
  echo Thu cai uv bang winget...
  winget install --id=astral-sh.uv -e --accept-source-agreements --accept-package-agreements
  call :find_uv
  if defined UV goto have_uv
)

echo.
echo Khong tu cai duoc uv. Hay cai uv thu cong tai https://docs.astral.sh/uv/getting-started/installation/
echo roi dong cua so nay va nhap dup lai Cai-dat-Noi-Viet.cmd.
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
  echo Cai dat chua xong, ma loi %RC%. Hay kiem tra ket noi mang roi nhap dup lai tep nay.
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
echo Quay lai trang Nhip va bam "Kiem tra lai" trong muc Noi va Viet, hoac mo lai Nhip.cmd.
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
