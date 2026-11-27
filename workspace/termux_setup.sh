#!/data/data/com.termux/files/usr/bin/bash
# ALICE NEXUS Termux Bootstrap Script
pkg update -y && pkg upgrade -y
pkg install -y python nodejs git openssl sqlite
echo "Termux environment ready for ALICE NEXUS!"
