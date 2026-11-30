#!/bin/bash
set -euo pipefail
export NVM_DIR="${NVM_DIR:-/home/ubuntu/.nvm}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
cd /opt/bot/bots-ts
export MONGODB_URI
MONGODB_URI="$(pm2 env 9 | awk -F': ' '/^MONGO_URL:/{print $2; exit}')"
if [ -z "${MONGODB_URI}" ]; then
  echo "MONGO_URL non trovato in pm2 env 9" >&2
  exit 1
fi
echo "Mongo URI caricata (len=${#MONGODB_URI})"
exec node tools/transferDiscordUser.mjs "$@"
