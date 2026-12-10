#!/usr/bin/env bash
# FaceIQ - step 2: install / upgrade.   bash 02_install.sh   (as the oracle user, not root)
# Safe to run again: code is replaced; faceiq.env and the database are kept.
#   bash 02_install.sh --upgrade   no questions, no sudo (used by the automatic GitHub deploy). Updates tables first,
#                                  restarts, and puts the previous version back by itself if the health check fails.
set -euo pipefail
UPGRADE=0; [ "${1:-}" = "--upgrade" ] && UPGRADE=1
BASE="${FACEIQ_BASE:-/u01/reactJS/faceiq}"
case "$BASE" in /u01/python*|/u01/reactJS/deliveriq*) echo "Refusing: that folder belongs to another application."; exit 1;; esac
SRC="$(cd "$(dirname "$0")/.." && pwd)"
ENVF="$BASE/faceiq.env"
APP_PORT=7020
export ONNXRUNTIME_NODE_INSTALL=skip        # CPU only: do not download graphics-card files

[ "$(id -u)" != 0 ] || { echo "Run as the oracle user, not root."; exit 1; }
[ -f "$SRC/server/src/index.js" ] || { echo "Run this from the faceiq/scripts folder"; exit 1; }
case "$SRC/" in "$BASE"/*) echo "Keep the source OUTSIDE $BASE (e.g. /u01/reactJS/faceiq-src)."; exit 1;; esac
[ -w "$BASE/app" ] || { echo "Run 'sudo bash 01_mkdir.sh' first"; exit 1; }
for c in node npm pm2 curl; do command -v $c >/dev/null || { echo "$c is missing"; exit 1; }; done

# ---- build
if [ ! -d "$SRC/server/node_modules" ] || [ "$SRC/server/package-lock.json" -nt "$SRC/server/node_modules/.package-lock.json" ]; then
  echo "Installing server packages..."; (cd "$SRC/server" && npm ci --omit=dev --no-audit --no-fund)
fi
rm -rf "$SRC"/server/node_modules/onnxruntime-node/bin/napi-v*/{win32,darwin}       # other systems' files: 200 MB saved
rm -f "$SRC"/server/node_modules/onnxruntime-web/dist/*.map
if [ ! -f "$SRC/client/dist/index.html" ] || [ -n "$(find "$SRC/client/src" "$SRC/client/index.html" "$SRC/client/public" "$SRC/client/package-lock.json" -newer "$SRC/client/dist/index.html" 2>/dev/null | head -1)" ]; then
  echo "Building the screens..."; (cd "$SRC/client" && npm ci --no-audit --no-fund && npm run build)
fi
echo "Copying the application..."
rm -rf "$BASE/app.new" && mkdir -p "$BASE/app.new/client"
cp -r "$SRC/server" "$SRC/db" "$SRC/nginx" "$SRC/scripts" "$BASE/app.new/"
cp -r "$SRC/client/dist" "$BASE/app.new/client/"
( cd "$SRC" && git rev-parse --short HEAD 2>/dev/null || echo zip ) > "$BASE/app.new/VERSION"

healthy() {
  for _ in $(seq 1 20); do
    sleep 2
    curl -fs -m 5 "http://127.0.0.1:$APP_PORT/api/health" >/dev/null && { [ "$1" = app ] || curl -kfs -m 5 "https://127.0.0.1:$NP/api/health" >/dev/null; } && return 0
  done; return 1
}

# ---- automatic upgrade
if [ "$UPGRADE" = 1 ]; then
  [ -f "$ENVF" ] || { echo "No $ENVF - do the first install with 'bash 02_install.sh'."; exit 1; }
  set -a; . "$ENVF"; set +a
  NP=${NGINX_PORT:-8086}
  echo "Updating database tables (adds only what is missing)..."
  ( cd "$BASE/app.new/server" && node scripts/setup.js ddl && node scripts/setup.js check ) || { echo "Database step failed - live app NOT changed."; rm -rf "$BASE/app.new"; exit 1; }
  OLDV=$(cat "$BASE/app/VERSION" 2>/dev/null || echo previous)
  rm -rf "$BASE/app.old"; mv "$BASE/app" "$BASE/app.old"; mv "$BASE/app.new" "$BASE/app"
  pm2 startOrRestart "$BASE/app/scripts/ecosystem.config.js" --update-env
  if healthy all; then pm2 save >/dev/null; echo "DEPLOYED version $(cat "$BASE/app/VERSION") (was $OLDV). Health OK on :$APP_PORT and :$NP"; exit 0; fi
  echo "Health check FAILED - recent errors:"; pm2 logs faceiq --err --lines 40 --nostream 2>/dev/null || true
  echo "Rolling back to $OLDV ..."
  rm -rf "$BASE/app.failed"; mv "$BASE/app" "$BASE/app.failed"; mv "$BASE/app.old" "$BASE/app"
  pm2 startOrRestart "$BASE/app/scripts/ecosystem.config.js" --update-env
  if healthy all; then echo "ROLLED BACK - $OLDV is running again. The failed version is in $BASE/app.failed"; else echo "ROLLBACK ALSO UNHEALTHY - check: pm2 logs faceiq"; fi
  exit 1
fi

# ---- first install: questions (asked once)
NEW_ENV=0
if [ ! -f "$ENVF" ]; then
  echo; echo "=== Database (Autonomous Database, with wallet) ==="
  read -rp "Wallet zip on this server [/home/oracle/Wallet_OCTANE.zip]: " WZIP; WZIP=${WZIP:-/home/oracle/Wallet_OCTANE.zip}
  [ -f "$WZIP" ] || { echo "Wallet zip not found: $WZIP"; exit 1; }
  W="$BASE/wallet"; rm -rf "$W"; mkdir -p "$W"; unzip -q -o "$WZIP" -d "$W"; chmod 700 "$W"; chmod 600 "$W"/*
  [ -f "$W/tnsnames.ora" ] && [ -f "$W/ewallet.pem" ] || { echo "This zip is not an Autonomous Database wallet"; exit 1; }
  read -rp "Service [octane_tp]: " DBSVC; DBSVC=${DBSVC:-octane_tp}
  grep -qi "^$DBSVC " "$W/tnsnames.ora" || { echo "Service $DBSVC is not in this wallet. It has:"; grep -oE '^[a-zA-Z0-9_]+' "$W/tnsnames.ora"; exit 1; }
  read -rsp "Wallet password: " WALPW; echo
  while :; do
    read -rsp "NEW password for the database user FACEIQ (12-30 letters and numbers, with a capital letter): " DBPW; echo
    if [[ "$DBPW" =~ ^[A-Za-z][A-Za-z0-9_#-]{11,29}$ && "$DBPW" =~ [A-Z] && "$DBPW" =~ [a-z] && "$DBPW" =~ [0-9] ]]; then break; fi
    echo "  Please use 12-30 characters, start with a letter, with a capital, a small letter and a number. Allowed signs: _ # -"
  done
  read -rp "Public IP address or name people will open [140.245.203.251]: " PUB; PUB=${PUB:-140.245.203.251}
  q() { printf "'%s'" "${1//\'/\'\\\'\'}"; }       # safe for any character in a password
  umask 077
  cat > "$ENVF" <<EOT
NODE_ENV=production
PORT=$APP_PORT
HOST=127.0.0.1
TZ=Asia/Kolkata
DB_DRIVER=oracle
DB_USER=faceiq
DB_PASSWORD=$(q "$DBPW")
DB_CONNECT_STRING=$DBSVC
DB_CONFIG_DIR=$W
DB_WALLET_PASSWORD=$(q "$WALPW")
NGINX_PORT=8086
PUBLIC_HOST=$PUB
JWT_SECRET=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')
FACE_KEY=$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')
COOKIE_SECURE=1
SESSION_HOURS=10
CLIENT_DIST=$BASE/app/client/dist
EOT
  umask 022; NEW_ENV=1
fi
set -a; . "$ENVF"; set +a
NP=${NGINX_PORT:-8086}

line=$(grep -i "^${DB_CONNECT_STRING} " "$DB_CONFIG_DIR/tnsnames.ora" | head -1)
DBH=$(grep -oiE 'host *= *[^)]+' <<<"$line" | head -1 | sed 's/.*= *//'); DBP=$(grep -oiE 'port *= *[0-9]+' <<<"$line" | head -1 | grep -oE '[0-9]+')
timeout 8 bash -c "</dev/tcp/$DBH/$DBP" 2>/dev/null || { echo "Cannot reach the database $DBH:$DBP. Check the database's Access Control List."; [ "$NEW_ENV" = 1 ] && rm -f "$ENVF"; exit 1; }
echo "Database reachable."

cd "$BASE/app.new/server"
if [ "$NEW_ENV" = 1 ]; then
  echo; echo "=== Creating database user FACEIQ ==="
  node scripts/setup.js create-user || { rm -f "$ENVF"; echo "Failed. Fix the error above and run this again."; exit 1; }
fi
node scripts/setup.js ddl && node scripts/setup.js check || { echo "Could not prepare the tables - see the error above."; exit 1; }
USERS=$(node scripts/setup.js users 2>/dev/null | tail -1)
if [ "$USERS" = 0 ]; then
  echo; echo "=== Create the first ADMIN login ==="
  read -rp "Your name : " N; read -rp "Your email: " E
  node scripts/setup.js create-admin "$N" "$E"
  [ "$(node scripts/setup.js users 2>/dev/null | tail -1)" != 0 ] || { echo "The ADMIN login was not created. Run this script again."; exit 1; }
fi
cd "$BASE"
rm -rf app.old; mv app app.old; mv app.new app

pm2 delete faceiq >/dev/null 2>&1 || true
pm2 start "$BASE/app/scripts/ecosystem.config.js"; pm2 save >/dev/null
healthy app || { echo "The app did not start:"; pm2 logs faceiq --lines 40 --nostream; exit 1; }

# ---- HTTPS certificate (self-signed for now: the browser shows a warning once per device)
echo; echo "=== HTTPS and Nginx (needs sudo) ==="
if ! sudo test -f /etc/nginx/ssl/faceiq/faceiq.crt; then
  if [[ "$PUBLIC_HOST" =~ ^[0-9.]+$ ]]; then SAN="IP:$PUBLIC_HOST"; else SAN="DNS:$PUBLIC_HOST"; fi
  sudo mkdir -p /etc/nginx/ssl/faceiq
  sudo openssl req -x509 -newkey rsa:2048 -nodes -days 397 -subj "/CN=$PUBLIC_HOST" -addext "subjectAltName=$SAN" \
    -keyout /etc/nginx/ssl/faceiq/faceiq.key -out /etc/nginx/ssl/faceiq/faceiq.crt 2>/dev/null
  sudo chmod 600 /etc/nginx/ssl/faceiq/faceiq.key
  command -v restorecon >/dev/null && sudo restorecon -R /etc/nginx/ssl/faceiq || true
fi
CONF=/etc/nginx/conf.d/faceiq.conf
if ss -ltn | grep -q ":$NP " && [ ! -f $CONF ]; then echo "Port $NP is already used by another program. Change NGINX_PORT in $ENVF and run again."; exit 1; fi
[ -f $CONF ] && sudo cp $CONF /etc/nginx/faceiq.conf.previous
sed "s/__PORT__/$NP/g" "$BASE/app/nginx/faceiq.conf" | sudo tee $CONF >/dev/null
if command -v semanage >/dev/null 2>&1; then sudo semanage port -a -t http_port_t -p tcp "$NP" 2>/dev/null || sudo semanage port -m -t http_port_t -p tcp "$NP" 2>/dev/null || true; fi
if systemctl is-active --quiet firewalld; then sudo firewall-cmd --permanent --add-port="$NP"/tcp >/dev/null && sudo firewall-cmd --reload >/dev/null; fi
if sudo nginx -t 2>/tmp/faceiq_nginx.log; then sudo systemctl reload nginx
else
  cat /tmp/faceiq_nginx.log
  if sudo test -f /etc/nginx/faceiq.conf.previous; then sudo cp /etc/nginx/faceiq.conf.previous $CONF; else sudo rm -f $CONF; fi
  echo "Nginx test failed - FaceIQ's file was taken back, your other sites are not affected. Send the error above."; exit 1
fi
if healthy all; then
  echo; echo "FaceIQ is running:  https://$PUBLIC_HOST:$NP/"
  echo "If it does not open from your phone, open TCP $NP in the OCI security list."
  echo "Logs: pm2 logs faceiq     Status: pm2 status"
else echo "Not responding through Nginx yet. Check: pm2 logs faceiq --lines 50"; exit 1; fi
