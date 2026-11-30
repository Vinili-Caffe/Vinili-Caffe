#!/bin/bash
set -euo pipefail
export NVM_DIR="${NVM_DIR:-/home/ubuntu/.nvm}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
cd /opt/bot/bots-ts
export DISCORD_TOKEN DISCORD_CLIENT_ID
DISCORD_TOKEN="$(pm2 env 9 | awk -F': ' '/^DISCORD_TOKEN_OFFICIAL:/{print $2; exit}')"
DISCORD_CLIENT_ID="$(pm2 env 9 | awk -F': ' '/^DISCORD_CLIENT_ID_OFFICIAL:/{print $2; exit}')"
exec node tools/checkTraduciDeploy.mjs
