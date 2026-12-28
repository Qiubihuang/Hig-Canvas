@echo off
setlocal
cd /d "%~dp0"
node setup.cjs || goto fail
pause
exit /b 0
:fail
echo Failed. Check the errors above, then retry.
pause
exit /b 1
