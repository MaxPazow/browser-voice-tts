#!/bin/bash
set -euo pipefail

bridge_dir="$(cd "$(dirname "$0")" && pwd)"
project_dir="$(dirname "$bridge_dir")"
bundle="$project_dir/Browser-Voice-Helper.app"
module_cache="$(mktemp -d "${TMPDIR:-/tmp}/browser-voice-swift.XXXXXX")"
trap 'rm -rf "$module_cache"' EXIT

mkdir -p "$bundle/Contents/MacOS"
cp -X "$bridge_dir/Info.plist" "$bundle/Contents/Info.plist"
xcrun swiftc -O -parse-as-library -module-cache-path "$module_cache" \
  -target "$(uname -m)-apple-macos13.0" "$bridge_dir/HelperApp.swift" \
  -o "$bundle/Contents/MacOS/BrowserVoiceHelper"
/usr/bin/xattr -dr com.apple.FinderInfo "$bundle" 2>/dev/null || true
/usr/bin/codesign --force --sign - "$bundle"
