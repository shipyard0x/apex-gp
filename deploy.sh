#!/usr/bin/env bash
# APEX GP installer for Ubuntu (e.g. AWS EC2). Runs alongside other services; touches nothing else.
# Usage:  curl -fsSL https://raw.githubusercontent.com/<you>/apex-gp/main/deploy.sh | sudo bash
#    or:  sudo bash deploy.sh            (from inside an unpacked copy of this folder)
set -euo pipefail
REPO_URL="${REPO_URL:-https://github.com/shipyard0x/apex-gp.git}"
DIR=/opt/apex-gp
PORT="${PORT:-80}"

echo "== APEX GP: installing Node.js (if needed) =="
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  apt-get update -qq && apt-get install -y -qq nodejs npm git >/dev/null
fi
command -v git >/dev/null || apt-get install -y -qq git >/dev/null

echo "== Getting the game files =="
SRC="$(cd "$(dirname "${BASH_SOURCE[0]:-.}")" 2>/dev/null && pwd || true)"
if [ -n "$SRC" ] && [ -f "$SRC/server.js" ] && [ "$SRC" != "$DIR" ] && { [ -f "$SRC/public/index.html" ] || [ -f "$SRC/index.html" ]; }; then
  mkdir -p "$DIR" && cp -r "$SRC"/. "$DIR"/ && rm -rf "$DIR/node_modules"
elif [ -d "$DIR/.git" ]; then
  git -C "$DIR" pull --ff-only
else
  rm -rf "$DIR" && git clone --depth 1 "$REPO_URL" "$DIR"
fi
cd "$DIR" && npm install --omit=dev --no-audit --no-fund --silent

echo "== Creating the apex-gp service (port $PORT) =="
cat > /etc/systemd/system/apex-gp.service <<UNIT
[Unit]
Description=APEX GP racing website + multiplayer relay
After=network-online.target
[Service]
WorkingDirectory=$DIR
ExecStart=$(command -v node) $DIR/server.js
Environment=PORT=$PORT
DynamicUser=yes
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
MemoryMax=256M
CPUQuota=50%
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now apex-gp >/dev/null
systemctl restart apex-gp
sleep 2
if curl -fs "http://127.0.0.1:$PORT/health" >/dev/null; then
  IP="$(curl -fs --max-time 3 http://checkip.amazonaws.com || echo YOUR-SERVER-IP)"
  echo
  echo "=== APEX GP is running ==="
  echo "Open:  http://$IP$( [ "$PORT" = 80 ] || echo ":$PORT" )"
  echo "If it doesn't load from your PC, allow inbound TCP $PORT in the instance's security group."
  echo "Logs:  journalctl -u apex-gp -f     Update: sudo bash $DIR/deploy.sh"
else
  echo "Service failed to start — see: journalctl -u apex-gp -n 50"; exit 1
fi
