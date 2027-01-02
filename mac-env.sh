# Shared by the Finder launchers. Resolve paths even when opened from another folder.
set -eu
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
# A copy from Windows may have lost executable bits. First launch works via bash.
if [[ "$(uname -s)" == Darwin ]]; then
  for script in 安装画布.command 启动画布.command 关闭画布服务.command 登录Higgsfield.command assistant.command update.command server/native/patchmatch/darwin-*/erase; do
    if [[ -f "$script" && ! -L "$script" && ! -x "$script" ]]; then chmod u+x "$script"; fi
  done
fi
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)'; then
  echo '请安装 Node.js 22 或更高版本（建议 24），然后重新打开。' >&2
  exit 1
fi
