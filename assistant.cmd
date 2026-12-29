@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "HIG_NODE=node.exe"
if exist "runtime\node.exe" set "HIG_NODE=%CD%\runtime\node.exe"
"%HIG_NODE%" assistant.mjs "%~1"
pause
