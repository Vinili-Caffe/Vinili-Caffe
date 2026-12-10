#!/usr/bin/env bash
# Aggiorna il pulitore del server (Deploy/ha/hostHousekeeperApp.js) con copia di sicurezza e riavvio.
# uso dal PC:  scp Deploy/ha/hostHousekeeperApp.js Deploy/pubblica-pulitore.sh vinili-standby:vc_deploy/  &&  ssh vinili-standby bash vc_deploy/pubblica-pulitore.sh
set -euo pipefail
export PATH="$HOME/.nvm/versions/node/v22.22.2/bin:$PATH"
f="$HOME/vc_deploy/hostHousekeeperApp.js"
sed -i 's/\r$//' "$f"
node --check "$f"
B="$HOME/vc_bot_bak_$(date +%Y%m%d-%H%M%S)_pulitore"
mkdir -p "$B"
cp /opt/bot/deploy/ha/hostHousekeeperApp.js "$B/"
cp "$f" /opt/bot/deploy/ha/hostHousekeeperApp.js
rm -f "$f"
pm2 restart host-housekeeper >/dev/null
sleep 5
pm2 jlist | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(x=>x.name==="host-housekeeper");console.log("pulitore:",r?r.pm2_env.status:"assente")})'
echo "copia di sicurezza: $B"
