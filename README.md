# YT Downloader

A Chrome extension that adds a **Download** button to every YouTube video: MP4 in any quality (up to 4K),
audio as MP3 / M4A / Opus / FLAC / WAV, clips, subtitles, thumbnails, SponsorBlock, playlists.

```
extension/   the Chrome extension (button, panel, toolbar popup)
helper/      the local helper app, written in Go (talks to yt-dlp + ffmpeg)
package/     installers + friend guide (Mac .command, Windows .bat/.ps1)
server/      older Python version of the helper (developer use; same API)
build.sh     builds dist/YT-Downloader.zip
```

## Sharing with friends

```bash
./build.sh        # needs Go (https://go.dev/dl); makes dist/YT-Downloader.zip (~8 MB)
```

Send them `dist/YT-Downloader.zip`. They unzip it and follow **READ ME FIRST.txt**:
run `Install on Mac.command` / `Install on Windows.bat`, then *Developer mode → Load unpacked* in Chrome.

The installer downloads yt-dlp, ffmpeg and deno (~150 MB) into `~/.yt-downloader` (Mac) or
`%LOCALAPPDATA%\YTDownloader` (Windows), copies the extension to `~/YT Downloader Extension`, and starts the
helper at every login (LaunchAgent / Run key). No Python, Homebrew or terminal needed.

Because the extension has a fixed ID (the `key` in `manifest.json`), the helper only accepts requests from it.

## For you (development)

Same installer works on your own Mac: `./dist/YT-Downloader/Install\ on\ Mac.command`.
Or run the Python helper instead: `./server/start.sh` (needs `brew install ffmpeg node`). Don't run both; they use port 9477.

Installer test switches: `YTDL_INSTALL_DIR`, `YTDL_EXT_DIR`, `YTDL_NO_AUTOSTART=1`, `YTDL_NO_OPEN=1`.

## What's tested

- Mac (Apple Silicon): installer end to end, then MP4, MP3, M4A, clip, subtitles, thumbnail, cancel, uninstall.
- Windows and Intel Macs: the programs compile and the installer scripts are written, but they have **not** been run on those systems.

## Heads-up

Downloading from YouTube is against YouTube's Terms of Service unless you have the rights to the content.
Personal use only; it can't be published on the Chrome Web Store, which is why it is loaded unpacked.
