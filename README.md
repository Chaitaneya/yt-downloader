<div align="center">

<img src="extension/icons/128.png" width="96" alt="YT Downloader icon">

# YT Downloader

**A Download button under every YouTube video.**
Save it as MP4 or MP3, in the quality you pick, without leaving the page.

![Chrome](https://img.shields.io/badge/Chrome-extension-4285F4?logo=googlechrome&logoColor=white)
![macOS](https://img.shields.io/badge/macOS-tested-000000?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-not%20tested%20yet-0078D6?logo=windows&logoColor=white)
![Runs locally](https://img.shields.io/badge/runs-100%25%20on%20your%20computer-2e9d57)
![Powered by yt-dlp](https://img.shields.io/badge/powered%20by-yt--dlp%20%2B%20ffmpeg-ff6f00)

[**⬇ Download the zip**](https://github.com/Chaitaneya/yt-downloader/raw/main/dist/YT-Downloader.zip) &nbsp;·&nbsp; [Install in 3 steps](#-install-mac-about-3-minutes) &nbsp;·&nbsp; [Something wrong?](#-something-not-working) &nbsp;·&nbsp; [How it works](#-how-it-works)

<br>

<img src="docs/panel.png" width="330" alt="The download panel under a YouTube video">

<sub>The panel that opens when you click Download (sample data)</sub>

</div>

<br>

## ✨ What you get

| | |
|---|---|
| 🎬 **Video (MP4)** | Best quality, or pick **144p up to 4K**. The file size is shown *before* you download |
| 🎵 **Audio** | **MP3** (128–320 kbps), M4A, Opus, FLAC or WAV, with cover art and title tags built in |
| ✂️ **Clips** | Save just a part of a video. Type the times, press **Now** while it plays, or pick a chapter |
| 💬 **Subtitles & thumbnails** | Grab the `.srt` subtitles or the cover `.jpg` on their own |
| 📋 **Playlists** | Tick one box to download the whole playlist |
| ⏭️ **SponsorBlock** | Optionally cut out sponsor and intro segments |
| 🔔 **Instant feedback** | A message pops up the moment a download starts, and tells you if it can't |
| 🖱️ **Right-click** | Right-click any YouTube link → *Download audio* / *Download video* |
| ⌨️ **Shortcuts** | `Alt+Shift+A` = audio, `Alt+Shift+V` = video, of the video you're watching |

<div align="center">
<img src="docs/toast.png" width="234" alt="The Download started message">
&nbsp;&nbsp;&nbsp;
<img src="docs/popup.png" width="300" alt="The toolbar popup with progress">
<br>
<sub>The "Download started" message, and the toolbar popup with live progress</sub>
</div>

> [!NOTE]
> Everything runs **on your own computer**. Nothing is uploaded anywhere, and there is no account or sign-in.

<br>

## 🚀 Install (Mac, about 3 minutes)

You need **Google Chrome** and an internet connection. Nothing else.

### Step 1 · Get the zip

Download **[YT-Downloader.zip](https://github.com/Chaitaneya/yt-downloader/raw/main/dist/YT-Downloader.zip)** (8 MB) and double-click it to unzip. Put the folder anywhere, for example on your Desktop.

### Step 2 · Run the installer

Newer versions of macOS often block a plain double-click on the installer. This way always works:

1. Open **Terminal** (press `Cmd + Space`, type `Terminal`, press Return)
2. Type `bash` and then **a space**. Don't press Return yet
3. **Drag** `Install on Mac.command` from Finder into the Terminal window. Its path appears after `bash`
4. Press **Return**

It downloads a few things (about 150 MB) and finishes with a green **✅ Almost done**.
It also makes the helper start by itself whenever you log in, so you only do this once.

<sub>Prefer clicking? Double-click the file once, then go to *System Settings → Privacy & Security*, scroll down and press **Open Anyway**.</sub>

### Step 3 · Add the extension to Chrome

The installer opens Chrome's Extensions page and a Finder window with a folder called **YT Downloader Extension**.

1. Turn on **Developer mode** (the switch at the top right)
2. Click **Load unpacked**
3. Choose the **YT Downloader Extension** folder

> [!TIP]
> Don't delete that folder afterwards, because Chrome reads the extension from it.
> Click the 🧩 puzzle icon in Chrome and pin YT Downloader to keep it handy.

<details>
<summary><b>🪟 On Windows?</b></summary>

<br>

The zip has an `Install on Windows.bat` that does the same job. Double-click it, then follow Step 3 above (the folder is created in your user folder).

> [!WARNING]
> The Windows installer **has not been tested on a real Windows PC yet.** If you try it and something breaks, please open an issue.

- If Windows says **"Windows protected your PC"**, click *More info → Run anyway*.
- If a download then fails right away with a `VCRUNTIME140.dll` error, install the free [Microsoft Visual C++ Redistributable (x64)](https://aka.ms/vs/17/release/vc_redist.x64.exe) and try again.

</details>

<br>

## 🎯 Using it

1. Open any YouTube video
2. Click **Download** under the video, next to Like
3. Pick **Video** or **Audio**, choose the quality or format
4. Press the big **Download** button

Files are saved in your **Downloads → YouTube** folder. Click the extension's toolbar icon to watch progress, open the folder, or change your defaults.

<br>

## 🛠 Something not working?

| What you see | What to do |
|---|---|
| **"The helper isn't running"** | Run the installer again (Step 2, it's safe to repeat), or restart your Mac |
| A download that used to work now fails | Click the extension icon → ⚙︎ → **Update engine**. YouTube changes often, and this fixes most problems |
| **"Sign in to confirm you're not a bot"**, or an age-restricted video | Extension icon → ⚙︎ → **Cookies** → pick the browser you're signed in to YouTube with |
| No "download started" notification | The on-page message always shows. For the system notification: *System Settings → Notifications → Google Chrome* → allow |
| No Download button | A floating **Download** button appears bottom-right if YouTube moves things around. Try refreshing the page |

**To uninstall:** run `Uninstall on Mac.command` the same way as the installer, then remove the extension at `chrome://extensions`. Your downloaded files are never touched.

<br>

## 🔒 Privacy & safety

- **Nothing leaves your computer.** The only network traffic is between your computer and YouTube, the same as watching the video.
- **No accounts, no tracking, no ads.**
- The helper listens on `127.0.0.1` only, answers **only this extension**, accepts **only YouTube links**, and exposes no arbitrary commands.
- Everything is open source in this repo, so you can read exactly what it does.

<br>

## 🧩 How it works

A browser extension alone can't join video and audio streams or make MP3s. So there are two small parts that talk to each other:

```
 ┌───────────────────┐        ┌──────────────────────┐        ┌────────────────┐
 │  Chrome extension │  ───►  │  Helper app (Go)     │  ───►  │ yt-dlp + ffmpeg │
 │  button + panel   │        │  runs on your own PC │        │  do the work    │
 └───────────────────┘        └──────────────────────┘        └────────────────┘
                              listens on 127.0.0.1 only
```

The installer puts the helper, yt-dlp, ffmpeg and deno in `~/.yt-downloader` (Mac) or `%LOCALAPPDATA%\YTDownloader` (Windows).

<details>
<summary><b>👩‍💻 For developers</b></summary>

<br>

```
extension/   Chrome extension (Manifest V3)
helper/      the helper, written in Go
package/     installers and the friends' guide
server/      older Python version of the helper (same API)
docs/        screenshots used in this README
build.sh     builds dist/YT-Downloader.zip (needs Go: https://go.dev/dl)
dist/        the ready-made zip, so people can download it from here
```

- Rebuild the zip after changing code: `./build.sh`, then commit `dist/YT-Downloader.zip`.
- Installer test switches: `YTDL_INSTALL_DIR`, `YTDL_EXT_DIR`, `YTDL_NO_AUTOSTART=1`, `YTDL_NO_OPEN=1`.
- The extension ID is fixed by the `key` in `manifest.json`, and the helper only trusts that ID.

**Tested:** Apple Silicon Mac, with the installer end to end, then MP4, MP3, M4A, clips, subtitles, thumbnails, cancel and uninstall.
**Not tested:** Windows and Intel Macs. They compile, but haven't been run.

</details>

<br>

## ⚖️ Fair use

> [!IMPORTANT]
> Downloading from YouTube can go against YouTube's Terms of Service. Only download things you have the right to keep, such as your own videos, Creative Commons content, or personal offline copies where allowed.
> Because of this, the extension can't be on the Chrome Web Store, which is why you load it manually.
