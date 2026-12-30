@echo off
rem One double click on Windows 10 or 11: downloads Node.js and the project, prepares them and starts Buraq.
rem No administrator rights. Everything goes to the folder "Buraq" of this user; the orders stay in "BuraqData" and are never touched.
rem Opening this file again installs the newest version.
chcp 65001 >nul
title BURAQ
setlocal EnableExtensions DisableDelayedExpansion
set "NODE_V=v22.24.0"
set "NODE_SHA=4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366"
set "BRANCH=ccr-8798c1c1-jiwn06"
set "BASE=%USERPROFILE%\Buraq"
set "OWNER_DIR=%USERPROFILE%\Downloads"
if not exist "%BASE%" mkdir "%BASE%"
cd /d "%BASE%"
if errorlevel 1 goto fail
echo.
echo   BURAQ - please wait and keep this window open.
echo.
where curl >nul 2>nul
if errorlevel 1 goto oldwindows
where tar >nul 2>nul
if errorlevel 1 goto oldwindows

echo   [1/4] Node.js
if exist "node\node.exe" goto project
if exist "node-%NODE_V%-win-x64" rmdir /s /q "node-%NODE_V%-win-x64"
curl -fL --retry 3 -# -o node.zip "https://nodejs.org/dist/%NODE_V%/node-%NODE_V%-win-x64.zip"
if errorlevel 1 goto net
certutil -hashfile node.zip SHA256 | findstr /i "%NODE_SHA%" >nul
if errorlevel 1 goto net
tar -xf node.zip
if errorlevel 1 goto fail
move "node-%NODE_V%-win-x64" node >nul
if not exist "node\node.exe" goto fail
del node.zip

:project
echo   [2/4] Buraq
curl -fL --retry 3 -# -o app.zip "https://github.com/altourkielham/My-projece/archive/refs/heads/%BRANCH%.zip"
if errorlevel 1 goto net
if exist new rmdir /s /q new
mkdir new
tar -xf app.zip -C new
if errorlevel 1 goto fail
set "NEW="
for /d %%D in (new\*) do set "NEW=%%D"
if not exist "%NEW%\start-buraq.bat" goto fail
if exist "app\.env" copy /y "app\.env" "%NEW%\.env" >nul
if not exist app goto place
if exist old rmdir /s /q old
move app old >nul
if exist app goto busy
:place
move "%NEW%" app >nul
if not exist "app\start-buraq.bat" goto fail
rmdir /s /q new
del app.zip
if exist old rmdir /s /q old

echo   [3/4] Your account
rem fix-login.bat sets BURAQ_OWNER_RESET: then the file is needed even when there is data already
if defined BURAQ_OWNER_RESET goto owner
if exist "%USERPROFILE%\BuraqData\buraq.db" goto shortcut
:owner
if exist "%OWNER_DIR%\buraq-owner*.txt" goto shortcut
if not exist "%OWNER_DIR%" mkdir "%OWNER_DIR%"
if exist "%~dp0buraq-owner*.txt" copy /y "%~dp0buraq-owner*.txt" "%OWNER_DIR%\" >nul
if exist "%OWNER_DIR%\buraq-owner*.txt" goto shortcut
echo.
echo   The file buraq-owner.txt was not found.
echo   Put it in the Downloads folder, then press any key here.
echo.
pause
goto owner

:shortcut
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Buraq.lnk'); $s.TargetPath=$env:BASE+'\app\start-buraq.bat'; $s.WorkingDirectory=$env:BASE+'\app'; $s.Save()" >nul 2>nul

echo   [4/4] Preparing and starting. The first time takes a few minutes.
echo.
call "app\start-buraq.bat"
exit /b

:net
echo.
echo   The download did not finish. Check the internet connection and open this file again.
goto end
:busy
echo.
echo   Buraq is still open in another window. Close that black window and open this file again.
goto end
:oldwindows
echo.
echo   This Windows is too old. Windows 10 or 11 is needed.
goto end
:fail
echo.
echo   Something went wrong. Take a photo of this window and send it.
:end
echo.
pause
exit /b 1
