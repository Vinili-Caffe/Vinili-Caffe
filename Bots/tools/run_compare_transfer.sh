#!/bin/bash
set -euo pipefail
export NVM_DIR="${NVM_DIR:-/home/ubuntu/.nvm}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
cd /opt/bot/bots-ts
export MONGODB_URI
MONGODB_URI="$(pm2 env 9 | awk -F': ' '/^MONGO_URL:/{print $2; exit}')"
export DISCORD_TOKEN
DISCORD_TOKEN="$(pm2 env 9 | awk -F': ' '/^DISCORD_TOKEN_OFFICIAL:/{print $2; exit}')"
exec node tools/compareTransferCompleteness.mjs "$@"
