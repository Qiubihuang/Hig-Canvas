#!/bin/bash
set -e
source "$(dirname "$0")/mac-env.sh"
if [[ "$(git branch --show-current)" != main ]] || ! git remote get-url origin | grep -Eiq '^https://github[.]com/Qiubihuang/Hig-Canvas([.]git)?$'; then
  echo '仅支持从 Hig-Canvas 官方仓库的 main 分支更新。' >&2
  exit 1
fi
git diff --quiet HEAD -- || { echo '有本地改动，请处理后再更新。' >&2; exit 1; }
git fetch --no-tags origin main
git merge-base --is-ancestor HEAD FETCH_HEAD || { echo '本地版本已分叉，未修改。' >&2; exit 1; }
node launch.cjs --stop
git merge --ff-only FETCH_HEAD
node setup.cjs
exec node launch.cjs
