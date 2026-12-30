# Shared by the Finder launchers. Resolve paths even when opened from another folder.
set -eu
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
if ! command -v node >/dev/null || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 22 ? 1 : 0)'; then
  echo '请安装 Node.js 22 或更高版本（建议 24），然后重新打开。' >&2
  exit 1
fi
