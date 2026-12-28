@echo off
setlocal
cd /d "%~dp0"
set "HIG_BRANCH="
for /f "delims=" %%B in ('git branch --show-current') do set "HIG_BRANCH=%%B"
if not "%HIG_BRANCH%"=="main" goto fail
git diff --quiet HEAD -- || goto fail
git -c http.version=HTTP/1.1 fetch --no-tags origin main || goto fail
git merge --ff-only FETCH_HEAD || goto fail
node setup.cjs || goto fail
pause
exit /b 0
:fail
echo Failed. Check the errors above, local edits and main branch, then retry.
pause
exit /b 1
