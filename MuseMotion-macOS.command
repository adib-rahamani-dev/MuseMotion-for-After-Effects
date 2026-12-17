#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "============================================"
echo "  MuseMotion for After Effects - macOS"
echo "============================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is not installed!"
  echo "Please install Node.js 18+ from https://nodejs.org and run this file again."
  read -p "Press Enter to exit..."
  exit 1
fi

echo "Installing CEP panel and starting MuseMotion silently in the background..."
echo ""
node scripts/install-background.js --dev-unsigned

echo ""
echo "[OK] MuseMotion is now running silently in the background (LaunchAgent) and will auto-start on login."
sleep 2
exit 0
