#!/usr/bin/env bash
# FaceIQ - step 0: look at the server. Changes NOTHING.   bash 00_check.sh
ok=1
say() { printf '  %-34s %s\n' "$1" "$2"; }
echo "FaceIQ server check"
. /etc/os-release; say "System" "$PRETTY_NAME, $(uname -m)"
say "CPU / memory" "$(nproc) CPU, $(free -m | awk '/Mem:/{print $2" MB total, "$7" MB available"}')"
[ "$(free -m | awk '/Mem:/{print $7}')" -ge 1200 ] || { say "Memory" "LOW - FaceIQ wants about 1200 MB available"; ok=0; }
say "Free disk on /u01" "$(df -Ph /u01 2>/dev/null | awk 'NR==2{print $4}')"
[ "$(df -Pm /u01 2>/dev/null | awk 'NR==2{print $4}')" -ge 3000 ] 2>/dev/null || { say "Disk" "LOW - FaceIQ wants 3 GB free"; ok=0; }
for c in node npm pm2 nginx git unzip openssl curl; do
  if command -v $c >/dev/null 2>&1 || [ -x /usr/sbin/$c ]; then say "$c" "ok"; else say "$c" "MISSING"; ok=0; fi
done
node -e 'process.exit(+process.versions.node.split(".")[0]>=20?0:1)' 2>/dev/null || { say "Node.js" "needs version 20 or newer"; ok=0; }
for p in 7020 8086; do if ss -ltn | grep -q ":$p "; then say "Port $p" "IN USE"; [ -d /u01/reactJS/faceiq/app ] || ok=0; else say "Port $p" "free"; fi; done
say "SELinux" "$(getenforce 2>/dev/null || echo none)"; say "Firewall" "$(systemctl is-active firewalld 2>/dev/null)"
ls -l /home/oracle/Wallet_*.zip 2>/dev/null | awk '{print "  Wallet file:                       "$NF}'
[ $ok = 1 ] && echo "RESULT: READY" || echo "RESULT: NOT READY - send this output to Claude"
