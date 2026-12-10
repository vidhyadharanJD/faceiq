#!/usr/bin/env bash
# FaceIQ - step 1: folders.   sudo bash 01_mkdir.sh
set -euo pipefail
BASE="${FACEIQ_BASE:-/u01/reactJS/faceiq}"
case "$BASE" in /u01/python*|/u01/reactJS/deliveriq*) echo "Refusing: that folder belongs to another application."; exit 1;; esac
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo bash 01_mkdir.sh"; exit 1; }
OWNER="${SUDO_USER:-oracle}"; [ "$OWNER" = root ] && OWNER=oracle
[ "$OWNER" = opc ] && OWNER=oracle
mkdir -p "$BASE"/{app,logs}
chown "$OWNER":"$(id -gn "$OWNER")" "$BASE" "$BASE/app" "$BASE/logs"; chmod 750 "$BASE"
ls -ld "$BASE" "$BASE"/*
echo "Owner: $OWNER.  Next, as $OWNER:  bash 02_install.sh"
