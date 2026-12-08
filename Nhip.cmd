@echo off
rem Nhip: mo so hoc TOEIC. Nhap dup de chay: trinh duyet mo ra, may chu chay an va tu tat khi ban dong moi trang Nhip.
rem Ban da cai bang Cai-dat-Nhip.cmd thi mo bang loi tat Nhip TOEIC tren Desktop hoac Start Menu, cung chay tools\launch.mjs.
chcp 65001 >nul
cd /d "%~dp0"
rem Goi cai dat kem runtime\node.exe: dung ban do; khong thi dung Node.js tren may
set "NODE=node"
if exist "runtime\node.exe" set "NODE=runtime\node.exe"
if "%NODE%"=="node" (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Chua co Node.js. Nhap dup Cai-dat-Nhip.cmd de cai Nhip, trinh cai tu tai Node.js.
    pause
    exit /b 1
  )
)
"%NODE%" tools\launch.mjs
if errorlevel 1 pause
