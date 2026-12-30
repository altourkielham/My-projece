@echo off
rem For the owner who cannot sign in to the admin app: installs the newest version, then sets the e-mail and password again
rem from the private file buraq-owner.txt in Downloads. Orders, stores and products are not touched.
chcp 65001 >nul
title BURAQ - fix login
set "BURAQ_OWNER_RESET=1"
where curl >nul 2>nul
if errorlevel 1 goto net
curl -fsSL --retry 3 -o "%TEMP%\install-buraq.bat" "https://raw.githubusercontent.com/altourkielham/My-projece/ccr-8798c1c1-jiwn06/install-buraq.bat"
if errorlevel 1 goto net
call "%TEMP%\install-buraq.bat"
exit /b
:net
echo.
echo   The download did not finish. Check the internet connection and open this file again.
echo.
pause
