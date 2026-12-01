#!/bin/bash
# Removes the YT Downloader helper from this Mac. Your downloaded files are not touched.
APP="${YTDL_INSTALL_DIR:-$HOME/.yt-downloader}"
LABEL="com.local.yt-downloader"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
pkill -f "$APP/ytdl-helper" 2>/dev/null
rm -rf "$APP" "$HOME/.config/yt-downloader"
cat <<EOF

✅ The YT Downloader helper has been removed.

To finish: open chrome://extensions and click "Remove" on YT Downloader.
You can then delete the folder "YT Downloader Extension" from your home folder.
(Your downloaded videos in Downloads/YouTube were not touched.)
EOF
read -n 1 -s -r -p $'\nPress any key to close…'
