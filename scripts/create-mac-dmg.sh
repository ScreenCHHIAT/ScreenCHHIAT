#!/usr/bin/env bash
set -euo pipefail

# Creates a compressed macOS .dmg containing the .app bundle and an /Applications symlink.
# Usage: create-mac-dmg.sh <app_dir> <dmg_output> <volname>
if [[ $# -ne 3 ]]; then
  echo "Usage: $0 <app_dir> <dmg_output> <volname>" >&2
  exit 1
fi

APP_DIR="$1"
DMG_OUTPUT="$2"
VOLNAME="$3"

if [[ ! -d "$APP_DIR" ]]; then
  echo "App bundle not found: $APP_DIR" >&2
  exit 1
fi

STAGE_DIR="$(mktemp -d)"
trap 'rm -rf "$STAGE_DIR"' EXIT

APP_BASENAME="$(basename "$APP_DIR")"
ditto "$APP_DIR" "$STAGE_DIR/$APP_BASENAME"
ln -s /Applications "$STAGE_DIR/Applications"

mkdir -p "$(dirname "$DMG_OUTPUT")"
hdiutil create \
  -volname "$VOLNAME" \
  -srcfolder "$STAGE_DIR" \
  -format UDZO \
  -imagekey zlib-level=9 \
  -ov "$DMG_OUTPUT"
