@echo off
rem Nhip: mo so hoc TOEIC, du lieu luu trong SQLite (du-lieu/nhip.db). Nhap dup de chay.
chcp 65001 >nul
cd /d "%~dp0"
rem Goi cai dat kem runtime\node.exe: dung ban do; khong thi dung Node.js tren may
set "NODE=node"
if exist "runtime\node.exe" set "NODE=runtime\node.exe"
if "%NODE%"=="node" (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Chua co Node.js. Cai Node.js 24 LTS tu https://nodejs.org roi mo lai tep nay.
    pause
    exit /b 1
  )
)
echo Dang mo Nhip... Giu cua so nay mo trong luc hoc; dong cua so la dung may chu.
"%NODE%" tools\server.mjs --open
if errorlevel 1 pause
