@echo off
rem PhotoCAD Studio - one-click start (Windows).
rem   start_studio.bat            build if needed, serve UI + API on http://127.0.0.1:8787 (one port), open browser
rem   start_studio.bat rebuild    force "npm run build" first
rem   start_studio.bat dev        API on :8787 in its own window + Vite dev server on http://127.0.0.1:5173
rem   start_studio.bat test       backend unit tests + contract self-check, then exit
rem Everything stays inside this folder. No GPU compute, no Creo, no cloud model calls.
setlocal EnableExtensions
cd /d "%~dp0"
title PhotoCAD Studio
set "PORT=8787"
set "MODE=%~1"
if not defined MODE set "MODE=run"

rem ---- Python 3 (standard library only) ----
set "PY="
py -3 -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>nul && set "PY=py -3"
if not defined PY if exist "%LocalAppData%\Programs\Python\Python312\python.exe" set PY="%LocalAppData%\Programs\Python\Python312\python.exe"
if not defined PY (
  python -c "import sys; assert sys.version_info >= (3, 9)" >nul 2>nul && set "PY=python"
)
if not defined PY (
  echo [PhotoCAD Studio] Python 3.9+ not found. Install it from https://www.python.org/ and run again.
  pause
  exit /b 1
)
set PYTHONDONTWRITEBYTECODE=1

if /i "%MODE%"=="test" (
  %PY% -B -m unittest discover -s backend -v || goto :fail
  %PY% -B backend\server.py --check || goto :fail
  echo [PhotoCAD Studio] backend tests and contract check passed.
  exit /b 0
)

rem ---- Node.js / npm ----
where npm >nul 2>nul || (
  echo [PhotoCAD Studio] npm not found. Install Node.js 18+ from https://nodejs.org/ and run again.
  pause
  exit /b 1
)
if not exist "node_modules\vite\package.json" (
  echo [PhotoCAD Studio] installing front-end dependencies ...
  call npm install --no-audit --no-fund || goto :fail
)

if /i "%MODE%"=="dev" goto :dev

if /i "%MODE%"=="rebuild" goto :build
if not exist "dist\index.html" goto :build
goto :serve

:build
echo [PhotoCAD Studio] building the front end (npm run build) ...
call npm run build || goto :fail

:serve
curl.exe -sf -o nul -m 2 http://127.0.0.1:%PORT%/api/health && (
  echo [PhotoCAD Studio] already running on port %PORT% - opening the browser.
  start "" "http://127.0.0.1:%PORT%/"
  exit /b 0
)
echo [PhotoCAD Studio] starting on http://127.0.0.1:%PORT%/   (close this window or press Ctrl+C to stop)
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "for($i=0;$i -lt 60;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 'http://127.0.0.1:%PORT%/api/health' | Out-Null; Start-Process 'http://127.0.0.1:%PORT%/'; break}catch{Start-Sleep -Milliseconds 250}}"
%PY% -B backend\server.py --port %PORT%
exit /b %errorlevel%

:dev
echo [PhotoCAD Studio] dev mode: API window on :%PORT%, Vite on http://127.0.0.1:5173/
start "PhotoCAD Studio API" %PY% -B backend\server.py --port %PORT%
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "for($i=0;$i -lt 120;$i++){try{Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 'http://127.0.0.1:5173/' | Out-Null; Start-Process 'http://127.0.0.1:5173/'; break}catch{Start-Sleep -Milliseconds 250}}"
call npm run dev
exit /b %errorlevel%

:fail
echo [PhotoCAD Studio] failed (see the messages above).
pause
exit /b 1
