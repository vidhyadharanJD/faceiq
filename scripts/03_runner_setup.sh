#!/usr/bin/env bash
# FaceIQ - step 3 (once): connect this server to GitHub for automatic deploys.
# Run as the oracle user (NOT root):   bash 03_runner_setup.sh
# Get the token from GitHub: repo -> Settings -> Actions -> Runners -> New self-hosted runner (Linux)
#   -> copy the value after "--token" in the "Configure" box. The token is valid for 1 hour.
# The runner connects OUT to GitHub (no new port is opened). It is kept running by pm2 (survives reboots).
set -euo pipefail
REPO_URL="https://github.com/vidhyadharanJD/faceiq"
RDIR="${RUNNER_DIR:-/u01/reactJS/actions-runner-faceiq}"
case "$RDIR" in /u01/python*|/u01/reactJS/deliveriq*|/u01/reactJS/actions-runner) echo "Refusing: that folder belongs to another application"; exit 1;; esac
[ "$(id -u)" != "0" ] || { echo "Run as the oracle user, not root."; exit 1; }
command -v pm2 >/dev/null || { echo "pm2 missing"; exit 1; }
command -v git >/dev/null || { echo "git missing: sudo dnf -y install git"; exit 1; }

if [ -f "$RDIR/.runner" ]; then
  echo "A runner is already configured in $RDIR."
  pm2 describe gh-runner-faceiq >/dev/null 2>&1 || { (cd "$RDIR" && pm2 start ./run.sh --name gh-runner-faceiq --interpreter bash) && pm2 save; }
  pm2 status gh-runner-faceiq; exit 0
fi

read -rsp "Paste the runner token from GitHub (hidden): " TOKEN; echo
[ -n "$TOKEN" ] || { echo "No token given."; exit 1; }

VER=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | grep -oE '"tag_name": *"v[0-9.]+"' | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' || true)
[ -n "$VER" ] || { echo "Could not read the latest runner version from GitHub. Check internet access from this server."; exit 1; }
ARCH=x64; [ "$(uname -m)" = "aarch64" ] && ARCH=arm64
echo "Downloading GitHub Actions runner $VER ($ARCH) into $RDIR ..."
mkdir -p "$RDIR" && cd "$RDIR"
curl -fsSL -o runner.tgz "https://github.com/actions/runner/releases/download/v${VER}/actions-runner-linux-${ARCH}-${VER}.tar.gz"
tar xzf runner.tgz && rm -f runner.tgz

echo "Installing the runner's system libraries (needs sudo once)..."
sudo ./bin/installdependencies.sh >/tmp/runner_deps.log 2>&1 || echo "  (dependency script reported a problem - see /tmp/runner_deps.log; continuing)"

./config.sh --unattended --url "$REPO_URL" --token "$TOKEN" \
  --name "$(hostname -s)-faceiq" --labels faceiq --work _work --replace

pm2 start ./run.sh --name gh-runner-faceiq --interpreter bash
pm2 save >/dev/null
sleep 5
pm2 status gh-runner-faceiq
echo
echo "Done. On GitHub: repo -> Settings -> Actions -> Runners should show '$(hostname -s)-faceiq' as Idle (green)."
echo "Logs: pm2 logs gh-runner-faceiq"
