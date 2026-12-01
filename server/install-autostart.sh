#!/usr/bin/env bash
# macOS: run the helper automatically at login (and restart it after crashes / yt-dlp updates).
#   ./install-autostart.sh          install
#   ./install-autostart.sh remove   uninstall
set -e
cd "$(dirname "$0")"
DIR="$(pwd)"
LABEL="com.local.yt-downloader"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"

if [ "$1" = "remove" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "Removed."
  exit 0
fi

[ -x .venv/bin/python ] || { echo "Run ./start.sh once first (it creates the Python environment)."; exit 1; }
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/.config/yt-downloader"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$DIR/.venv/bin/python</string><string>$DIR/server.py</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/.config/yt-downloader/helper.log</string>
  <key>StandardErrorPath</key><string>$HOME/.config/yt-downloader/helper.log</string>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed. The helper now starts at login. Log: ~/.config/yt-downloader/helper.log"
