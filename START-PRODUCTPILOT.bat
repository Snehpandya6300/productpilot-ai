@echo off
setlocal
cd /d "%~dp0"
title ProductPilot AI

echo.
echo   ProductPilot AI - local jewellery photography studio
echo   ------------------------------------------------
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js was not found.
  echo.
  echo   Install the LTS version from https://nodejs.org
  echo   then run this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo   First run: installing dependencies. This can take a few minutes...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo   npm install failed. Check the messages above, then try again.
    pause
    exit /b 1
  )
  echo.
)

if not exist "storage\" mkdir "storage"
if not exist "data\" mkdir "data"

rem If the studio is already running, just open it instead of failing on the port.
set "ALREADY=0"
if exist "scripts\check-running.ps1" (
  for /f %%s in ('powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-running.ps1') do set "ALREADY=%%s"
)
if "%ALREADY%"=="200" (
  echo   ProductPilot AI is already running. Opening the studio...
  start "" http://localhost:3000
  exit /b 0
)

start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 3; Start-Process 'http://localhost:3000'"

echo   Starting the studio at http://localhost:3000
echo   Keep this window open. Press Ctrl+C to stop.
echo.
call npm start

echo.
echo   ProductPilot AI has stopped.
pause
