# YT Downloader

A Chrome extension that puts a **Download** button under every YouTube video.

- 🎬 **Video** as MP4: best quality, or pick 144p up to 4K (file size shown before you download)
- 🎵 **Audio** as MP3, M4A, Opus, FLAC or WAV, with cover art and title tags
- ✂️ **Clips**: save only a part of a video (type times, or press **Now** while it plays)
- 💬 **Subtitles** (`.srt`) and 🖼️ **thumbnails** (`.jpg`)
- 📋 **Playlists**, and optional **SponsorBlock** (skips sponsor segments)
- 🖱️ Right-click any YouTube link → *Download audio / video*
- ⌨️ Shortcuts: `Alt+Shift+A` (audio) and `Alt+Shift+V` (video)
- 🔔 A notification and an on-page message tell you the moment a download starts (or if it can't)

Everything runs **on your own computer**. Nothing is uploaded anywhere and there is no account.

---

## Quick start (Mac, about 3 minutes)

You need **Google Chrome** and an internet connection. Nothing else.

### 1. Get the zip

Download **[YT-Downloader.zip](https://github.com/Chaitaneya/yt-downloader/raw/main/dist/YT-Downloader.zip)** (8 MB), then double-click it to unzip. Put the unzipped folder anywhere, for example your Desktop.

### 2. Run the installer

Newer versions of macOS often block a plain double-click on this file ("can't be opened"). This way always works:

1. Open **Terminal** (press `Cmd + Space`, type `Terminal`, press Return)
2. Type `bash` and then **a space**. Don't press Return yet
3. Drag **`Install on Mac.command`** from Finder into the Terminal window. Its path appears after `bash`
4. Press **Return**

A few things download (about 150 MB), and it ends with a green **✅ Almost done**.
The helper then starts by itself every time you log in, so you only do this once.

<sub>Prefer clicking? Double-click the file once, then open *System Settings → Privacy & Security*, scroll down and press **Open Anyway** next to the message about it.</sub>

### 3. Add the extension to Chrome

The installer opens Chrome's Extensions page and a Finder window showing a folder called **YT Downloader Extension**.

1. Turn on **Developer mode** (switch at the top right)
2. Click **Load unpacked**
3. Choose the **YT Downloader Extension** folder

Don't delete that folder afterwards, because Chrome reads the extension from it.
(Tip: click the 🧩 puzzle icon in Chrome and pin YT Downloader.)

### 4. Use it

Open any YouTube video. Under it, next to Like, click **Download**:

1. Pick **Video** or **Audio**
2. Pick the quality or format
3. Press the big **Download** button

Files are saved in your **Downloads → YouTube** folder. Click the extension's toolbar icon to watch progress, open the folder, or change settings.

---

## Something not working?

| What you see | What to do |
|---|---|
| "The helper isn't running" | Run the installer again (step 2 — it's safe to repeat), or restart your Mac |
| A download that used to work now fails | Click the extension icon → ⚙︎ → **Update engine**. YouTube changes often and this fixes most problems |
| "Sign in to confirm you're not a bot", or an age-restricted video | Extension icon → ⚙︎ → **Cookies** → pick the browser you're signed in to YouTube with |
| No "download started" notification | The on-page message always shows. For the system one on Mac: *System Settings → Notifications → Google Chrome* → allow notifications |
| No Download button | A floating **Download** button appears bottom-right if YouTube moves things around. Refresh the page |

## Uninstall

Run `Uninstall on Mac.command`, then remove the extension at `chrome://extensions`. Your downloaded files are never touched.

---

## Windows

There is a `Install on Windows.bat` in the zip that does the same job. **It has not been tested on a real Windows PC yet.**
If Windows says "Windows protected your PC", click *More info → Run anyway*.
If a download then fails right away with a "VCRUNTIME140.dll" error, install the free [Microsoft Visual C++ Redistributable (x64)](https://aka.ms/vs/17/release/vc_redist.x64.exe) and try again.

## How it works

A browser extension on its own can't join video and audio or make MP3s. So there are two parts:

```
Chrome extension  ──►  small helper app on your computer  ──►  yt-dlp + ffmpeg
(the button + panel)   (listens on 127.0.0.1 only)             (do the real work)
```

The helper only talks to this extension (its ID is fixed in `manifest.json`), only accepts YouTube links, and exposes no
arbitrary commands. The installer puts yt-dlp, ffmpeg and deno next to the helper in `~/.yt-downloader`.

## For developers

```
extension/   Chrome extension (Manifest V3)
helper/      the helper, written in Go
package/     installers and the friends' guide
server/      older Python version of the helper (same API)
build.sh     builds dist/YT-Downloader.zip (needs Go from https://go.dev/dl)
dist/        the ready-made zip, so people can download it from here
```

Rebuild the zip after changing code: `./build.sh`, then commit `dist/YT-Downloader.zip`.
Installer test switches: `YTDL_INSTALL_DIR`, `YTDL_EXT_DIR`, `YTDL_NO_AUTOSTART=1`, `YTDL_NO_OPEN=1`.

**Tested:** Apple Silicon Mac, installer end to end, then MP4, MP3, M4A, clips, subtitles, thumbnails, cancel and uninstall.
**Not tested:** Windows and Intel Macs (they compile, but haven't been run).

## A fair-use note

Downloading from YouTube can go against YouTube's Terms of Service. Only download things you have the right to keep
(your own videos, Creative Commons, or personal offline copies where allowed). Because of this the extension can't be on the
Chrome Web Store, which is why you load it manually.
