#!/bin/bash
set -e
source "$(dirname "$0")/mac-env.sh"
exec node assistant.mjs "$@"
