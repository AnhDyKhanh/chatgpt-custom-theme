@echo off
setlocal
cd /d "%~dp0"
set "runtime=node.exe"
node.exe -e "process.exit(typeof WebSocket==='function'?0:1)" >nul 2>&1
if errorlevel 1 (
  set "runtime="
  for /f "delims=" %%V in ('dir /b /ad /o-n "%LOCALAPPDATA%\Author Software\nvm\installs\v*" 2^>nul') do if not defined runtime if exist "%LOCALAPPDATA%\Author Software\nvm\installs\%%V\node.exe" set "runtime=%LOCALAPPDATA%\Author Software\nvm\installs\%%V\node.exe"
)
if not defined runtime (
  echo Install Node.js 22.4 or later.
  pause
  exit /b 1
)
if not "%~1"=="" goto cli
"%runtime%" launcher.mjs --start
if errorlevel 1 pause
exit /b %errorlevel%
:cli
"%runtime%" launcher.mjs "%~1"
exit /b %errorlevel%
