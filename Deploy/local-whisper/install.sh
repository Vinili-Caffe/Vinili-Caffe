#!/bin/bash
# Installa faster-whisper locale su /opt/bot/local-whisper e lo avvia con pm2.
set -euo pipefail
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1090
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"

ROOT=/opt/bot/local-whisper
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$ROOT"
cp -a "$SRC_DIR/server.py" "$SRC_DIR/requirements.txt" "$SRC_DIR/ecosystem.config.cjs" "$ROOT/"

if ! command -v python3 >/dev/null; then
  echo "python3 mancante" >&2
  exit 1
fi

# Preferisci 3.11/3.12 se ci sono (wheel ctranslate2); altrimenti python3 di sistema.
PY=python3
for c in python3.12 python3.11 python3.10; do
  if command -v "$c" >/dev/null; then PY=$c; break; fi
done

if [ ! -d "$ROOT/.venv" ]; then
  "$PY" -m venv "$ROOT/.venv"
fi
# shellcheck disable=SC1091
. "$ROOT/.venv/bin/activate"
pip install -U pip wheel
pip install -r "$ROOT/requirements.txt"

# Pre-download modello (small)
python - <<'PY'
from faster_whisper import WhisperModel
import os
m = os.environ.get("WHISPER_MODEL", "small")
print("download", m)
WhisperModel(m, device="cpu", compute_type="int8")
print("ok")
PY

pm2 delete local-whisper >/dev/null 2>&1 || true
pm2 start "$ROOT/ecosystem.config.cjs"
pm2 save
sleep 2
curl -fsS "http://127.0.0.1:8090/health" || true
echo
echo "local-whisper installato"
