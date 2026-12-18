#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

BRANCH="${1:-$(git rev-parse --abbrev-ref HEAD)}"
shift 2>/dev/null || true

case "${1:-}" in
  *force*) echo "Abgebrochen: Force-Push ist nicht erlaubt."; exit 1 ;;
esac

if git diff --cached --name-only 2>/dev/null | grep -qE '^(nexus\.config\.json|\.claude/tmp/)'; then
  echo "Abgebrochen: nexus.config.json oder .claude/tmp ist gestaged — raus damit (git restore --staged)."
  exit 1
fi

[ -f nexus.config.json ] || { echo "nexus.config.json fehlt (npm run setup)."; exit 1; }

TOKEN=$(node -e "try{const c=require('./nexus.config.json');const k=Object.keys(c).find(k=>/^github/i.test(k));console.log(k?c[k]:'')}catch{}" 2>/dev/null || true)
[ -n "$TOKEN" ] || { echo "Kein Zugriffscode in nexus.config.json — Push nicht möglich."; exit 1; }

git fetch origin "$BRANCH" 2>/dev/null || true
BEHIND=$(git rev-list --count "$BRANCH..origin/$BRANCH" 2>/dev/null || echo 0)
if [ "$BEHIND" != "0" ]; then
  echo "Remote ist $BEHIND Commits weiter — erst: git pull --rebase origin $BRANCH, dann erneut pushen."
  exit 1
fi

ASKPASS=$(mktemp)
trap 'rm -f "$ASKPASS"' EXIT
cat > "$ASKPASS" <<'EOF'
#!/bin/sh
case "$1" in
  *Username*) echo Kaajaa03 ;;
  *ass*ord*) echo "$PUSH_TOKEN" ;;
esac
EOF
chmod 700 "$ASKPASS"
export PUSH_TOKEN="$TOKEN" GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0

git push origin "$BRANCH" "$@"
