#!/bin/bash
set -e
source "$(dirname "$0")/mac-env.sh"
hf=./hf
if [[ ! -x "$hf" ]]; then hf=tools/node_modules/@higgsfield/cli/vendor/hf; fi
if [[ ! -x "$hf" ]]; then echo '请先运行 安装画布.command 并确认 CLI 下载成功。' >&2; exit 1; fi
exec "$hf" auth login
