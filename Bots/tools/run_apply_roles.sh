#!/bin/bash
set -euo pipefail
export NVM_DIR="${NVM_DIR:-/home/ubuntu/.nvm}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
cd /opt/bot/bots-ts
export MONGODB_URI
MONGODB_URI="$(pm2 env 9 | awk -F': ' '/^MONGO_URL:/{print $2; exit}')"
# Token bot Vinili (PM2 bots-vinyls)
export DISCORD_TOKEN
DISCORD_TOKEN="$(pm2 env 9 | awk -F': ' '/^DISCORD_TOKEN_OFFICIAL:/{print $2; exit}')"
if [ -z "${DISCORD_TOKEN}" ]; then
  DISCORD_TOKEN="$(pm2 env 9 | awk -F': ' '/^DISCORD_WEBSITE_BUILD_BOT_TOKEN:/{print $2; exit}')"
fi
if [ -z "${DISCORD_TOKEN}" ] || [ -z "${MONGODB_URI}" ]; then
  echo "Manca DISCORD_TOKEN_OFFICIAL o MONGO_URL in pm2 env 9" >&2
  exit 1
fi
exec node tools/applyTransferredRoles.mjs "$@"
