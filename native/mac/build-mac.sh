#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
OUT_DIR="$ROOT_DIR/native/bin"
mkdir -p "$OUT_DIR"

SRC="$SCRIPT_DIR/ddc-mac.m"
OUT_ARM64="$OUT_DIR/ddc-mac-arm64"
OUT_X64="$OUT_DIR/ddc-mac-x86_64"
OUT_UNI="$OUT_DIR/ddc-mac"

clang -arch arm64 -fobjc-arc -O2 -Wall -Wextra \
  -framework Foundation -framework AppKit -framework CoreGraphics -framework IOKit \
  "$SRC" -o "$OUT_ARM64"

clang -arch x86_64 -fobjc-arc -O2 -Wall -Wextra \
  -Wno-deprecated-declarations \
  -framework Foundation -framework AppKit -framework CoreGraphics -framework IOKit \
  "$SRC" -o "$OUT_X64"

lipo -create "$OUT_ARM64" "$OUT_X64" -output "$OUT_UNI"
rm -f "$OUT_ARM64" "$OUT_X64"
chmod +x "$OUT_UNI"

echo "Built universal binary: $OUT_UNI"
file "$OUT_UNI"
