#!/bin/bash
set -euo pipefail
BOT_ROOT="${VC_BOT_ROOT:-/opt/bot}"
TOOLS="$BOT_ROOT/bots-ts/tools/live-stats"
# Non fare `source` del .env: una riga senza `=` (es. INSTAGRAM_ACCESS_TOKEN) con set -e
# faceva abortire il cron e lasciava live-stats-extra.json fermo per giorni.
# Node carica /opt/bot/.env in modo safe (skip linee senza =).
export VC_BOT_ENV="${VC_BOT_ENV:-$BOT_ROOT/.env}"
export VC_LIVE_STATS_JSON_OUT=/var/www/viniliecaffe/live-stats-extra.json
cd "$TOOLS"
# Dal cron il PATH non ha node (installato con nvm): senza questo lo script falliva in silenzio
# e l'elenco staff/boost sul sito restava fermo per giorni.
NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  NODE_BIN="$(ls -1d "${NVM_DIR:-$HOME/.nvm}"/versions/node/*/bin/node 2>/dev/null | sort -V | tail -n 1 || true)"
fi
if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  echo "[live-stats-extra] node non trovato" >&2
  exit 1
fi
"$NODE_BIN" refresh-live-stats-extra.mjs
chown www-data:www-data "$VC_LIVE_STATS_JSON_OUT" 2>/dev/null || true
for DEST in /var/www/viniliecaffe-react /var/www/viniliecaffe-beta; do
  if [ -d "$DEST" ]; then
    cp -f "$VC_LIVE_STATS_JSON_OUT" "$DEST/live-stats-extra.json"
    chown www-data:www-data "$DEST/live-stats-extra.json" 2>/dev/null || true
  fi
done
# Traffico del sito (Google Analytics, ultimi 15 giorni) per /sponsor/: chiede a Google al massimo
# una volta l'ora; se fallisce resta il file di prima e le statistiche sopra sono già scritte.
"$NODE_BIN" refresh-site-analytics.mjs || echo "[site-analytics] non aggiornato" >&2
