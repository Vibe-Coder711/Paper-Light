@echo off
REM Builds Paperlight on your own Windows PC (needs Node.js, Rust and Visual Studio Build Tools).
echo Installing packages...
call npm install || goto :fail
echo Building the app (first time takes 10-20 minutes)...
call npm run tauri build || goto :fail
echo.
echo DONE. Your installer is in: src-tauri\target\release\bundle\nsis\
start "" "src-tauri\target\release\bundle\nsis"
exit /b 0
:fail
echo.
echo Something went wrong. Scroll up to read the error.
pause
exit /b 1
