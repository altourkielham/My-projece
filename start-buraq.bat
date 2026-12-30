@echo off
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
set BURAQ_OPEN=1
rem the same as "npm start", without npm in between
node scripts\check-node.mjs
if errorlevel 1 goto end
cd apps\server
node --disable-warning=ExperimentalWarning --import tsx --import ./scripts/env.mjs src/index.ts
:end
pause
