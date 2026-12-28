@echo off
cd /d "%~dp0"
if exist hf.exe (
  .\hf.exe auth login
) else (
  tools\node_modules\@higgsfield\cli\vendor\hf.exe auth login
)
pause
