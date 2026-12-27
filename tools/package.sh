#!/bin/sh
# Builds the Chrome Web Store upload: dist/wizard-boxer-highlighter-VERSION.zip
set -e
cd "$(dirname "$0")/.."
version=$(node -p 'JSON.parse(require("fs").readFileSync("extension/manifest.json")).version')
out="$PWD/dist/wizard-boxer-highlighter-$version.zip"
mkdir -p dist
rm -f "$out"
cd extension
zip -q -X -r "$out" . -x '*.DS_Store'
echo "$out"
