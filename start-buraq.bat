@echo off
rem The desktop icon opens this file: it starts Buraq and opens the admin app in a window of its own.
rem "start-buraq.bat setup" only prepares it.
chcp 65001 >nul
title BURAQ
cd /d "%~dp0"
rem install-buraq.bat puts its own Node.js beside the project
if exist "%~dp0..\node\node.exe" set "PATH=%~dp0..\node;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed. The download page opens now.
  echo   Install the LTS version, then open this file again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
if not exist node_modules call npm run setup
if not exist apps\admin\dist\index.html call npm run setup
if not exist apps\admin\dist\index.html (
  echo.
  echo   Setup did not finish. Check the internet connection and open this file again.
  pause
  exit /b 1
)
if "%~1"=="setup" exit /b 0
set BURAQ_OPEN=1
rem the same as "npm start", without npm in between
node scripts\check-node.mjs
if errorlevel 1 goto failed
cd apps\server
node --disable-warning=ExperimentalWarning --import tsx --import ./scripts/env.mjs src/index.ts
if errorlevel 1 goto failed
exit /b 0
:failed
rem this window is minimized when it was opened from the icon, so a second one says where to look
start "BURAQ - problem" cmd /c "echo.& echo   Buraq did not start.& echo   Open the window named BURAQ in the taskbar, take a photo of it and send it.& echo.& pause"
pause
exit /b 1
