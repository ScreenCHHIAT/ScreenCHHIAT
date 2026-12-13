#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TARGET="${1:-}"
APP_NAME="ScreenCHHIAT"
VERSION="$(node -p "require('$ROOT_DIR/package.json').version")"

if [[ -n "$TARGET" ]]; then
  npx tauri build --target "$TARGET" --bundles app
  APP_DIR="$ROOT_DIR/src-tauri/target/$TARGET/release/bundle/macos/$APP_NAME.app"
  ARCH="universal"
else
  npx tauri build --bundles app
  APP_DIR="$ROOT_DIR/src-tauri/target/release/bundle/macos/$APP_NAME.app"
  ARCH="$(uname -m | sed 's/^aarch64$/arm64/; s/^x86_64$/x64/')"
fi

OUTPUT_DIR="$ROOT_DIR/release/tauri-mac"
OUTPUT="$OUTPUT_DIR/${APP_NAME}-Tauri-$VERSION-$ARCH.dmg"
bash "$SCRIPT_DIR/create-mac-dmg.sh" "$APP_DIR" "$OUTPUT" "$APP_NAME"
echo "Created $OUTPUT"
