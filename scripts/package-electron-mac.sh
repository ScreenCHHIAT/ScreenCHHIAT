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
  hdiutil create \
    -volname "$APP_NAME ($ARCH)" \
    -srcfolder "$APP_DIR" \
    -format UDZO \
    -imagekey zlib-level=9 \
    -ov "$DMG"
  ditto -c -k --sequesterRsrc --keepParent \
  ditto -c -k --sequesterRsrc --keepParent \
    "$APP_DIR" "$ROOT_DIR/release/${APP_NAME}-Electron-$VERSION-$ARCH.zip"
done
