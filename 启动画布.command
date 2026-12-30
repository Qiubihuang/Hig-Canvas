#!/bin/bash
set -e
source "$(dirname "$0")/mac-env.sh"
if [[ ! -f web/dist/index.html || ! -f server/node_modules/.hig-installed || ! -f web/node_modules/.hig-installed ]]; then
  node setup.cjs
fi
exec node launch.cjs
