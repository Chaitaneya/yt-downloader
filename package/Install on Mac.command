#!/bin/bash
# YT Downloader installer for macOS. Double-click (or right-click > Open the first time).
# Installs a small helper app + yt-dlp + ffmpeg into ~/.yt-downloader and starts it at every login.

HERE="$(cd "$(dirname "$0")" && pwd)"
APP="${YTDL_INSTALL_DIR:-$HOME/.yt-downloader}"
EXT_DEST="${YTDL_EXT_DIR:-$HOME/YT Downloader Extension}"
LABEL="com.local.yt-downloader"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
ORIGIN="chrome-extension://bfkekkfjinnofikifjofnmlalmcemgkc"

say()  { printf "\n\033[1m%s\033[0m\n" "$*"; }
fail() {
  printf "\n\033[31m✗ %s\033[0m\n" "$*"
  echo "  Nothing is broken on your Mac. Check your internet connection and run this installer again."
  echo "  If it keeps failing, send a screenshot of this window to whoever shared this with you."
  read -n 1 -s -r -p $'\nPress any key to close…'
  exit 1
}

clear
say "YT Downloader — installing (about a minute, ~120 MB download)"

# files that came from a download are 'quarantined' by macOS; clear that so the helper can start
xattr -dr com.apple.quarantine "$HERE" 2>/dev/null

case "$(uname -m)" in
  arm64)  CPU=arm64; DENO=aarch64 ;;
  x86_64) CPU=amd64; DENO=x86_64 ;;
  *) fail "Unsupported Mac processor: $(uname -m)" ;;
esac
HELPER="$HERE/files/helper-mac-$CPU"
[ -f "$HELPER" ] || fail "Missing $HELPER — did you unzip the whole folder?"

# stop an older copy if there is one
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
pkill -f "$APP/ytdl-helper" 2>/dev/null
sleep 1

mkdir -p "$APP/bin" "$HOME/Library/LaunchAgents" || fail "Couldn't create $APP"
cp "$HELPER" "$APP/ytdl-helper" && chmod +x "$APP/ytdl-helper" || fail "Couldn't copy the helper"

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
download() { # url dest label
  printf "  • %s … " "$3"
  curl -fL --retry 3 --retry-delay 2 -s -o "$2" "$1" || fail "Download failed: $3"
  echo "done"
}

say "Downloading components"
download "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos" "$APP/bin/yt-dlp" "yt-dlp (the downloader engine)"
chmod +x "$APP/bin/yt-dlp"

if [ ! -x "$APP/bin/ffmpeg" ] || [ ! -x "$APP/bin/ffprobe" ]; then
  for b in ffmpeg ffprobe; do
    download "https://ffmpeg.martin-riedl.de/redirect/latest/macos/$CPU/release/$b.zip" "$TMP/$b.zip" "$b (audio/video converter)"
    unzip -qo -j "$TMP/$b.zip" "$b" -d "$APP/bin" || fail "Couldn't unpack $b"
  done
  chmod +x "$APP/bin/ffmpeg" "$APP/bin/ffprobe"
fi
if [ ! -x "$APP/bin/deno" ]; then
  download "https://github.com/denoland/deno/releases/latest/download/deno-$DENO-apple-darwin.zip" "$TMP/deno.zip" "deno (YouTube helper)"
  unzip -qo -j "$TMP/deno.zip" deno -d "$APP/bin" || fail "Couldn't unpack deno"
  chmod +x "$APP/bin/deno"
fi
xattr -dr com.apple.quarantine "$APP" 2>/dev/null

for t in yt-dlp ffmpeg ffprobe deno; do
  "$APP/bin/$t" --version >/dev/null 2>&1 || "$APP/bin/$t" -version >/dev/null 2>&1 || fail "$t was downloaded but won't run on this Mac"
done

say "Setting up the browser extension"
rm -rf "$EXT_DEST"
cp -R "$HERE/extension" "$EXT_DEST" || fail "Couldn't copy the extension"

say "Starting the helper"
if [ -n "$YTDL_NO_AUTOSTART" ]; then
  nohup "$APP/ytdl-helper" >/dev/null 2>&1 &
else
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$APP/ytdl-helper</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ProcessType</key><string>Background</string>
</dict></plist>
EOF
  launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null || launchctl load "$PLIST" 2>/dev/null
fi

ok=""
for _ in $(seq 1 15); do
  if curl -s -m 2 -H "Origin: $ORIGIN" http://127.0.0.1:9477/health | grep -q '"ok":true'; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] || fail "The helper didn't start. Try restarting your Mac, then run this installer again."
echo "  ✓ helper is running (and will start automatically whenever you log in)"

if [ -z "$YTDL_NO_OPEN" ]; then
  open "$EXT_DEST" 2>/dev/null
  open -a "Google Chrome" "chrome://extensions" 2>/dev/null
fi

cat <<EOF

────────────────────────────────────────────────────────
 ✅ Almost done — one last step in Chrome:

   1. On the Extensions page, switch ON "Developer mode" (top right)
   2. Click "Load unpacked"
   3. Choose the folder:  $EXT_DEST
      (a Finder window with it just opened)

 Then open any YouTube video — there's a Download button under it.
 Downloads are saved in  Downloads/YouTube
────────────────────────────────────────────────────────
EOF
read -n 1 -s -r -p $'\nPress any key to close…'
