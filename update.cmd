@echo off
setlocal
cd /d "%~dp0"
set "HIG_BRANCH="
for /f "delims=" %%B in ('git branch --show-current') do set "HIG_BRANCH=%%B"
if not "%HIG_BRANCH%"=="main" goto fail
git diff --quiet HEAD -- || goto fail
if defined HIG_PARENT goto inapp
git -c http.version=HTTP/1.1 fetch --no-tags origin main || goto fail
git merge --ff-only FETCH_HEAD || goto fail
goto build
:inapp
node -e "if(!/^[0-9a-f]{40}$/.test(process.env.HIG_TARGET)) process.exit(1);let n=0;setInterval(()=>{try{process.kill(Number(process.env.HIG_PARENT),0)}catch{process.exit(0)}if(++n>60)process.exit(1)},250)" || goto fail
git merge --ff-only "%HIG_TARGET%" || goto fail
:build
node setup.cjs || goto fail
if defined HIG_PARENT (
  set "HIG_PARENT="
  set "HIG_TARGET="
  node server/src/index.js
  exit /b
)
pause
exit /b 0
:fail
echo Failed. Check the errors above, local edits and main branch, then retry.
pause
exit /b 1
