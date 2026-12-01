#!/usr/bin/env bash
# Builds dist/YT-Downloader.zip: the folder you can send to friends.
#   ./build.sh            (needs Go: https://go.dev/dl)
set -euo pipefail
cd "$(dirname "$0")"
OUT=dist/YT-Downloader
rm -rf dist && mkdir -p "$OUT/files"

echo "Compiling helper for Mac (Apple Silicon + Intel) and Windows…"
build() { # os arch outfile [extra ldflags]
  (cd helper && CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath -ldflags "-s -w ${4:-}" -o "../$OUT/files/$3" .)
}
build darwin  arm64 helper-mac-arm64
build darwin  amd64 helper-mac-amd64
build windows amd64 helper-windows-amd64.exe "-H=windowsgui"   # no console window

cp package/files/*.ps1 "$OUT/files/"
cp package/*.command package/*.bat "$OUT/"
cp "package/READ ME FIRST.txt" "$OUT/"
cp -R extension "$OUT/extension"
chmod +x "$OUT"/*.command "$OUT"/files/helper-mac-*

# zip with -X so no extra Mac metadata; keeps the executable bits
(cd dist && zip -qr -X YT-Downloader.zip YT-Downloader && rm -rf YT-Downloader)
echo "Done: dist/YT-Downloader.zip ($(du -h dist/YT-Downloader.zip | cut -f1))"
