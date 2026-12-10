#!/usr/bin/env bash
# Parte sul VPS di Deploy/pubblica-bot.mjs (lo carica lui in ~/vc_deploy/remoto.sh a ogni pubblicazione).
# Prende $VC_W/bot.tgz + $VC_W/lista.txt (percorsi relativi a src/), compila i .ts, controlla, e con "installa"
# copia nel bot (copia di sicurezza in ~/vc_bot_bak_<data>_<etichetta>) e riavvia i processi.
# uso: VC_W=/tmp/vc_deploy VC_TAG=etichetta bash remoto.sh prova|installa "processi da riavviare"
set -euo pipefail
MODE="${1:?prova|installa}"
PROCS="${2:-}"
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
BOTS_TS=/opt/bot/bots-ts
W="${VC_W:-/tmp/vc_deploy}"
TAG="${VC_TAG:-deploy}"
STAGE="$W/stage"
rm -rf "$STAGE"; mkdir -p "$STAGE/src"
tar -xzf "$W/bot.tgz" -C "$STAGE/src"
cp -a "$BOTS_TS/tsconfig.json" "$STAGE/tsconfig.json" 2>/dev/null || true
mapfile -t ALL < <(tr -d '\r' < "$W/lista.txt")
TS=(); OTHER=()
for f in "${ALL[@]}"; do
  [ -z "$f" ] && continue
  if [[ "$f" == *.ts && "$f" != *.d.ts ]]; then TS+=("$f"); else OTHER+=("$f"); fi
done
echo "da compilare: ${#TS[@]} · altri file: ${#OTHER[@]}"
if [ "${#TS[@]}" -gt 0 ]; then
  COMPILA_ROOT="$STAGE" node "$BOTS_TS/tools/compila.mjs" "${TS[@]}" > "$W/compila.log" 2>&1 || { echo "COMPILAZIONE FALLITA"; tail -30 "$W/compila.log"; exit 1; }
fi
bad=0
for f in "${TS[@]}"; do
  js="${f%.ts}.js"
  if ! node --check "$STAGE/build/js/$js" 2>>"$W/check.log"; then echo "ERRORE: $js"; bad=1; fi
done
for f in "${OTHER[@]}"; do
  if [[ "$f" == *.json ]]; then node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" "$STAGE/src/$f" || { echo "JSON NON VALIDO: $f"; bad=1; }; fi
done
[ "$bad" = 0 ] || { echo "controllo fallito: niente installato"; exit 1; }
echo "compilati e controllati: tutto valido"
if [ "$MODE" != "installa" ]; then echo "prova finita: niente installato"; exit 0; fi

B="$HOME/vc_bot_bak_$(date +%Y%m%d-%H%M%S)_$TAG"
mkdir -p "$B"
for f in "${TS[@]}"; do
  js="${f%.ts}.js"
  dest="$BOTS_TS/src/$js"
  mkdir -p "$B/$(dirname "$js")" "$(dirname "$dest")"
  [ -f "$dest" ] && cp -a "$dest" "$B/$js"
  ts="$BOTS_TS/src/$f"
  if [ -f "$ts" ]; then cp -a "$ts" "$B/$f"; rm -f "$ts"; fi
  install -m 644 "$STAGE/build/js/$js" "$dest"
done
for f in "${OTHER[@]}"; do
  dest="$BOTS_TS/src/$f"
  mkdir -p "$B/$(dirname "$f")" "$(dirname "$dest")"
  [ -f "$dest" ] && cp -a "$dest" "$B/$f"
  install -m 644 "$STAGE/src/$f" "$dest"
done
echo "installati: ${#TS[@]} compilati + ${#OTHER[@]} altri · copia di sicurezza in $B"
[ -n "$PROCS" ] || exit 0
declare -A PRIMA
for p in $PROCS; do PRIMA[$p]=$(pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(x=>x.name===process.argv[1]);console.log(r?r.pm2_env.restart_time:0)})' "$p"); done
for p in $PROCS; do pm2 restart "$p" >/dev/null 2>&1 && echo "riavviato: $p" || echo "ATTENZIONE: non riavviato $p"; done
sleep 30
# controllo: online e niente riavvii da solo dopo il nostro (crash all'avvio)
ok=1
for p in $PROCS; do
  read -r stato riavvii < <(pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(x=>x.name===process.argv[1]);console.log(r?r.pm2_env.status+" "+r.pm2_env.restart_time:"assente 0")})' "$p")
  attesi=$(( ${PRIMA[$p]:-0} + 1 ))
  if [ "$stato" = "online" ] && [ "$riavvii" -le "$attesi" ]; then echo "ok: $p online"; else echo "PROBLEMA: $p $stato (riavvii $riavvii, attesi $attesi)"; ok=0; fi
done
[ "$ok" = 1 ] && echo "tutto online" || { echo "controlla i log: pm2 logs --lines 50"; exit 2; }
