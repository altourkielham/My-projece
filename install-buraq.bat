@echo off
rem One double click on Windows 10 or 11: downloads Node.js and the project, prepares them, puts an icon on the desktop and opens the admin app.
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
rem a folder that could not be deleted last time (a virus scanner was reading it) must not stop this update
set "OLD=old"
if exist old set "OLD=old-%RANDOM%"
move app "%OLD%" >nul
if exist app goto busy
:place
move "%NEW%" app >nul
if not exist "app\start-buraq.bat" goto fail
rmdir /s /q new
del app.zip
rem npm made links in there that lead back to "app": take the links away first, so that deleting can never reach the new files
for /d %%O in (old*) do (
  for /d %%D in (%%O\node_modules\@mrp\*) do rmdir "%%D" 2>nul
  rmdir /s /q "%%O" 2>nul
)

echo   [3/4] Preparing. The first time takes a few minutes.
echo.
call "app\start-buraq.bat" setup
if errorlevel 1 exit /b 1
cd /d "%BASE%"

rem fix-login.bat sets BURAQ_OWNER_RESET: only then the private file is needed. Without it the first start asks for the account in the window.
if not defined BURAQ_OWNER_RESET goto shortcut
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
rem the Arabic name is written as character codes, and given by renaming: the shortcut maker itself only knows the old Windows alphabet
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Desktop'); $f=$d+'\Buraq.lnk'; $s=(New-Object -ComObject WScript.Shell).CreateShortcut($f); $s.TargetPath=$env:BASE+'\app\start-buraq.bat'; $s.WorkingDirectory=$env:BASE+'\app'; $s.IconLocation=$env:BASE+'\app\buraq.ico,0'; $s.WindowStyle=7; $s.Save(); $n=-join[char[]](0x645,0x62F,0x64A,0x631,0x20,0x628,0x631,0x627,0x642); Move-Item -LiteralPath $f -Destination ($d+'\'+$n+'.lnk') -Force" >nul 2>nul

echo.
echo   [4/4] Done. The admin window opens in a few seconds.
echo   From now on open it with the lightning icon on the desktop.
echo   The window named BURAQ in the taskbar keeps the phones connected. Leave it open.
echo.
start "BURAQ" /min /d "%BASE%\app" cmd /c .\start-buraq.bat
timeout /t 12 >nul
exit /b 0

:net
echo.
echo   The download did not finish. Check the internet connection and open this file again.
goto end
:busy
echo.
echo   Buraq is still open. Close the window named BURAQ in the taskbar, then open this file again.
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
