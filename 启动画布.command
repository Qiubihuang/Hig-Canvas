#!/bin/bash
set -e
source "$(dirname "$0")/mac-env.sh"
node setup.cjs --ensure
exec node launch.cjs
