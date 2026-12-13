#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
APP_NAME="ScreenCHHIAT"
VERSION="$(node -p "require('$ROOT_DIR/package.json').version")"

for ARCH in arm64 x64; do
  npx electron-builder --mac --dir "--$ARCH" --publish never

  if [[ "$ARCH" == "arm64" ]]; then
    APP_DIR="$ROOT_DIR/release/mac-arm64/$APP_NAME.app"
  else
    APP_DIR="$ROOT_DIR/release/mac/$APP_NAME.app"
  fi

  DMG="$ROOT_DIR/release/${APP_NAME}-Electron-$VERSION-$ARCH.dmg"
  bash "$SCRIPT_DIR/create-mac-dmg.sh" "$APP_DIR" "$DMG" "$APP_NAME ($ARCH)"
  ditto -c -k --sequesterRsrc --keepParent \
    "$APP_DIR" "$ROOT_DIR/release/${APP_NAME}-Electron-$VERSION-$ARCH.zip"
done
