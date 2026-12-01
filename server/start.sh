#!/usr/bin/env bash
# Starts the local helper (sets itself up on first run). Leave it running while you use the extension.
set -e
cd "$(dirname "$0")"
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

if [ ! -x .venv/bin/python ]; then
  echo "First run: creating Python environment and installing yt-dlp…"
  python3 -m venv .venv
  .venv/bin/pip install -q -U pip "yt-dlp[default]"
fi
command -v ffmpeg >/dev/null || echo "⚠️  ffmpeg not found. Install it (macOS: brew install ffmpeg) or merging/MP3 conversion will fail."
command -v node >/dev/null || command -v deno >/dev/null || echo "⚠️  Neither node nor deno found; YouTube needs one of them for yt-dlp (brew install node)."

# exit code 75 = "yt-dlp was just updated, please restart me"
while true; do
  set +e
  .venv/bin/python server.py
  code=$?
  set -e
  [ "$code" -eq 75 ] || exit "$code"
  echo "Restarting after yt-dlp update…"
done
