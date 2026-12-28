@echo off
setlocal
cd /d "%~dp0"
set PORT=3196
set "HIG_NODE=node.exe"
if exist "runtime\node.exe" set "HIG_NODE=%CD%\runtime\node.exe"
"%HIG_NODE%" --version >nul 2>&1
if errorlevel 1 (
  echo Hig Canvas could not find Node.js. Recommended version is 24 for Windows x64.
  echo Install from https://nodejs.org/ or put node.exe in runtime.
  pause
  exit /b 1
)
"%HIG_NODE%" launch.cjs
if errorlevel 1 pause

