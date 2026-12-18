#!/usr/bin/env bash
# Paperclip-Betrieb (läuft in WSL oder auf Linux/macOS): setup | start | status
# Alles liegt in $NEXUS_PAPERCLIP_DIR (Default ~/nexus-paperclip): eigenes Node, gepinnte Paperclip-Version, eigene Datenbank.
set -euo pipefail
CMD="${1:-start}"
# Corporate-Proxy (z. B. Zscaler): ohne CA scheitert der Node-Download und npm an TLS.
BASE="${2:-${NEXUS_PAPERCLIP_DIR:-$HOME/nexus-paperclip}}"
# Die Instanz kann ihre eigene Umgebung mitbringen (Registry, CA, PAPERCLIP_HOME).
[ -f "$BASE/env.sh" ] && . "$BASE/env.sh"
NODE_V="v24.11.1"
PC_V="2026.1117.0"
export PAPERCLIP_HOME="$BASE/home" PAPERCLIP_INSTANCE_ID=nexus
export PATH="$BASE/tools/claude/node_modules/.bin:$BASE/tools/node/bin:$PATH"

sha_check() { if command -v sha256sum >/dev/null; then sha256sum -c -; else shasum -a 256 -c -; fi; }

setup() {
  mkdir -p "$BASE/tools" "$BASE/app" "$PAPERCLIP_HOME"
  if [ ! -x "$BASE/tools/node/bin/node" ]; then
    os=$(uname -s | tr '[:upper:]' '[:lower:]'); arch=$(uname -m)
    case "$arch" in x86_64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; esac
    f="node-$NODE_V-$os-$arch.tar.xz"
    echo "Lade Node $NODE_V (offiziell, mit Prüfsumme) ..."
    ( cd "$BASE/tools" && curl -fsSLO "https://nodejs.org/dist/$NODE_V/$f" && curl -fsSLO "https://nodejs.org/dist/$NODE_V/SHASUMS256.txt" \
      && grep " $f\$" SHASUMS256.txt | sha_check && tar -xf "$f" && ln -sfn "node-$NODE_V-$os-$arch" node )
  fi
  cd "$BASE/app"
  [ -f package.json ] || npm init -y >/dev/null
  [ -x node_modules/.bin/paperclipai ] || { echo "Installiere paperclipai@$PC_V ..."; npm install --save-exact "paperclipai@$PC_V"; }
  [ -x "$BASE/tools/claude/node_modules/.bin/claude" ] || { echo "Installiere Claude CLI (@anthropic-ai/claude-code) ..."; npm install --prefix "$BASE/tools/claude" @anthropic-ai/claude-code; }
  [ -f "$PAPERCLIP_HOME/instances/nexus/config.json" ] || npx --no-install paperclipai onboard --yes --bind loopback -d "$PAPERCLIP_HOME" --no-install-service </dev/null
}

case "$CMD" in
  setup) setup; echo "Paperclip bereit in $BASE" ;;
  start) setup; cd "$BASE/app"; exec npx --no-install paperclipai run -d "$PAPERCLIP_HOME" -i nexus --no-repair </dev/null ;;
  login) setup; exec claude auth login ;;
  status) claude auth status 2>/dev/null | grep -q "\"loggedIn\": true" && echo "Claude: angemeldet" || echo "Claude: NICHT angemeldet (npm run paperclip -- login)"; curl -fsS -m 3 http://127.0.0.1:3100/api/health >/dev/null && echo "Paperclip läuft (3100)" || { echo "Paperclip läuft nicht"; exit 1; } ;;
  *) echo "Unbekannter Befehl: $CMD" >&2; exit 2 ;;
esac
