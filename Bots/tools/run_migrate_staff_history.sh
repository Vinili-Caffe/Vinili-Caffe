#!/bin/bash
set -euo pipefail
export NVM_DIR="${NVM_DIR:-/home/ubuntu/.nvm}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
cd /opt/bot/bots-ts

# Token + mongo da pm2 env di bots-vinyls
ENV_DUMP="$(pm2 env 9 2>/dev/null || true)"
export MONGODB_URI="$(printf '%s\n' "$ENV_DUMP" | awk -F': ' '/^MONGO_URL:/{print $2; exit}')"
export DISCORD_TOKEN="$(printf '%s\n' "$ENV_DUMP" | awk -F': ' '/^DISCORD_TOKEN_OFFICIAL:/{print $2; exit}')"
if [ -z "${DISCORD_TOKEN:-}" ]; then
  export DISCORD_TOKEN="$(printf '%s\n' "$ENV_DUMP" | awk -F': ' '/^DISCORD_TOKEN:/{print $2; exit}')"
fi
if [ -z "${DISCORD_TOKEN:-}" ]; then
  export DISCORD_TOKEN="$(printf '%s\n' "$ENV_DUMP" | awk -F': ' '/^TOKEN:/{print $2; exit}')"
fi

echo "MONGODB_URI set=$([ -n "${MONGODB_URI:-}" ] && echo yes || echo no)"
echo "DISCORD_TOKEN set=$([ -n "${DISCORD_TOKEN:-}" ] && echo yes || echo no)"

exec node tools/migrateStaffThreadHistory.mjs "$@"
