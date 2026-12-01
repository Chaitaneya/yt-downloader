#!/usr/bin/env python3
"""Local helper for the "YT Downloader" Chrome extension.

Listens on 127.0.0.1 only, and only answers requests that come from the
extension itself (its Origin is pinned below). All the heavy lifting is done
by yt-dlp + ffmpeg.
"""
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

import yt_dlp
from yt_dlp.utils import DownloadCancelled

HOST, PORT = "127.0.0.1", 9477
# Derived from the "key" in extension/manifest.json, so it is stable on every machine.
EXTENSION_ORIGIN = "chrome-extension://bfkekkfjinnofikifjofnmlalmcemgkc"
RESTART_EXIT_CODE = 75  # start.sh / launchd restart us after a yt-dlp update

os.environ["PATH"] += os.pathsep + os.pathsep.join(
    ["/opt/homebrew/bin", "/usr/local/bin", str(Path.home() / ".deno" / "bin"), str(Path.home() / ".bun" / "bin")]
)

CONFIG_DIR = Path.home() / ".config" / "yt-downloader"
CONFIG_PATH = CONFIG_DIR / "config.json"
HISTORY_PATH = CONFIG_DIR / "history.json"
DEFAULT_CONFIG = {
    "download_dir": str(Path.home() / "Downloads" / "YouTube"),
    "notify": True,
    "cookies_browser": "",  # "" = off. Opt-in: needed for age-gated / "confirm you're not a bot" videos.
}
COOKIE_BROWSERS = {"", "chrome", "firefox", "safari", "edge", "brave", "chromium"}

YT_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"}
AUDIO_FORMATS = {"mp3", "m4a", "opus", "flac", "wav"}
BITRATES = {"128", "192", "256", "320"}
MODES = {"video", "audio", "subs", "thumb"}
LANG_RE = re.compile(r"^[A-Za-z0-9_-]{1,24}$")
ANSI_RE = re.compile(r"\x1b\[[0-9;]*m")

lock = threading.RLock()
jobs: dict[str, "Job"] = {}
slots = threading.Semaphore(2)  # parallel downloads


# --------------------------------------------------------------------------- config

def load_config():
    cfg = dict(DEFAULT_CONFIG)
    try:
        cfg.update(json.loads(CONFIG_PATH.read_text()))
    except Exception:
        pass
    return cfg


def save_config(cfg):
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_PATH.write_text(json.dumps(cfg, indent=2))


# --------------------------------------------------------------------------- yt-dlp helpers

def js_runtime_args():
    for name in ("deno", "node", "bun"):
        if shutil.which(name):
            return ["--js-runtimes", name]
    return []


def parse(args):
    """Turn CLI-style args into yt-dlp API options (gets post-processor ordering right)."""
    cfg = load_config()
    base = ["--color", "never", "--no-warnings", "-q", "--no-mtime"]
    if cfg["cookies_browser"] in COOKIE_BROWSERS and cfg["cookies_browser"]:
        base += ["--cookies-from-browser", cfg["cookies_browser"]]
    try:
        return yt_dlp.parse_options(base + js_runtime_args() + args).ydl_opts
    except SystemExit:  # older yt-dlp without --js-runtimes
        return yt_dlp.parse_options(base + args).ydl_opts


def clean_error(e):
    msg = ANSI_RE.sub("", str(e)).strip()
    msg = re.sub(r"^ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?", "", msg)
    return msg[:400] or "Unknown error"


def valid_url(u):
    try:
        p = urlparse(u)
        return p.scheme in ("http", "https") and (p.hostname or "").lower() in YT_HOSTS
    except Exception:
        return False


def get_info(url):
    opts = parse(["--no-playlist", "--skip-download"])
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)

    def size(f):
        return f.get("filesize") or f.get("filesize_approx") or 0

    fmts = info.get("formats") or []
    audio = [f for f in fmts if f.get("vcodec") == "none" and f.get("acodec") not in (None, "none")]
    audio_size = max((size(f) for f in audio), default=0)
    best = {}  # height -> biggest video-only/muxed size
    for f in fmts:
        h, vc = f.get("height"), f.get("vcodec")
        if not h or vc in (None, "none"):
            continue
        best[h] = max(best.get(h, 0), size(f))
    qualities = [{"height": h, "size": (s + audio_size) if s else 0} for h, s in sorted(best.items(), reverse=True)]

    langs = list((info.get("subtitles") or {}).keys())
    auto = info.get("automatic_captions") or {}
    auto_langs = [k for k in auto if k.endswith("-orig")]
    if not auto_langs and info.get("language") in auto:
        auto_langs = [info["language"]]

    chapters = [
        {"title": c.get("title") or "", "start": c.get("start_time") or 0, "end": c.get("end_time")}
        for c in (info.get("chapters") or [])
    ]
    return {
        "id": info.get("id"),
        "title": info.get("title"),
        "channel": info.get("uploader") or info.get("channel"),
        "duration": info.get("duration") or 0,
        "thumbnail": info.get("thumbnail"),
        "is_live": bool(info.get("is_live")),
        "qualities": qualities,
        "audio_size": audio_size,
        "subtitles": langs,
        "auto_subtitles": auto_langs,
        "chapters": chapters,
    }


# --------------------------------------------------------------------------- request validation

def num(v, name):
    if v in (None, ""):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be a number")
    if f < 0 or f > 60 * 60 * 24:
        raise ValueError(f"{name} out of range")
    return f


def validate(req):
    url = (req.get("url") or "").strip()
    if not valid_url(url):
        raise ValueError("Only YouTube links are supported")
    mode = req.get("mode", "video")
    if mode not in MODES:
        raise ValueError("bad mode")
    out = {"url": url, "mode": mode, "title": str(req.get("title") or "")[:200]}
    out["height"] = int(req.get("height") or 0)
    if not 0 <= out["height"] <= 4320:
        raise ValueError("bad height")
    out["audio_format"] = req.get("audio_format", "mp3")
    if out["audio_format"] not in AUDIO_FORMATS:
        raise ValueError("bad audio format")
    out["bitrate"] = str(req.get("bitrate", "192"))
    if out["bitrate"] not in BITRATES:
        raise ValueError("bad bitrate")
    out["start"], out["end"] = num(req.get("start"), "start"), num(req.get("end"), "end")
    if out["end"] is not None and out["end"] <= (out["start"] or 0):
        raise ValueError("Clip end must be after clip start")
    lang = req.get("sub_lang") or ""
    if lang and not LANG_RE.match(lang):
        raise ValueError("bad subtitle language")
    out["sub_lang"] = lang
    for k in ("playlist", "sponsorblock", "metadata"):
        out[k] = bool(req.get(k, k == "metadata"))
    return out


def label_for(r):
    if r["mode"] == "video":
        return "MP4 · " + (f"{r['height']}p" if r["height"] else "best")
    if r["mode"] == "audio":
        fmt = r["audio_format"]
        return fmt.upper() + (f" · {r['bitrate']} kbps" if fmt == "mp3" else "")
    return "Subtitles" if r["mode"] == "subs" else "Thumbnail"


def build_args(r, outdir):
    folder = "%(playlist_title).100B/%(playlist_index)03d - " if r["playlist"] else ""
    suffix = " (clip)" if (r["start"] is not None or r["end"] is not None) else ""
    args = ["-P", outdir, "--yes-playlist" if r["playlist"] else "--no-playlist", "--newline"]
    mode = r["mode"]

    if mode == "video":
        args += ["-o", f"{folder}%(title).150B [%(height)sp]{suffix}.%(ext)s", "--merge-output-format", "mp4"]
        if r["height"]:
            # closest resolution not above the pick; prefer H.264/AAC (plays everywhere) at that size
            args += ["-f", "bv*+ba/b", "-S", f"res:{r['height']},vcodec:h264,acodec:aac"]
        else:
            args += ["-f", "bv*+ba/b"]
        if r["sub_lang"]:
            args += ["--write-subs", "--write-auto-subs", "--sub-langs", r["sub_lang"], "--convert-subs", "srt"]
    elif mode == "audio":
        fmt = r["audio_format"]
        args += ["-o", f"{folder}%(title).150B{suffix}.%(ext)s", "-f", "ba/b", "-x", "--audio-format", fmt]
        if fmt in ("mp3",):
            args += ["--audio-quality", r["bitrate"] + "K"]
        if r["metadata"] and fmt in ("mp3", "m4a", "opus", "flac"):
            args += ["--embed-thumbnail", "--convert-thumbnails", "jpg"]
    elif mode == "subs":
        lang = r["sub_lang"] or "en"
        args += ["-o", f"{folder}%(title).150B.%(ext)s", "--skip-download", "--write-subs", "--write-auto-subs",
                 "--sub-langs", lang, "--convert-subs", "srt"]
    else:  # thumb
        args += ["-o", f"{folder}%(title).150B.%(ext)s", "--skip-download", "--write-thumbnail",
                 "--convert-thumbnails", "jpg"]

    if mode in ("video", "audio"):
        if r["metadata"]:
            args += ["--embed-metadata", "--embed-chapters"]
        if r["start"] is not None or r["end"] is not None:
            end = "inf" if r["end"] is None else f"{r['end']:g}"
            args += ["--download-sections", f"*{(r['start'] or 0):g}-{end}", "--force-keyframes-at-cuts"]
        if r["sponsorblock"]:
            args += ["--sponsorblock-remove", "sponsor,selfpromo,interaction,intro,outro"]
    return args


# --------------------------------------------------------------------------- jobs

class QuietLogger:
    def __init__(self):
        self.last_error = ""

    def debug(self, m): pass
    def info(self, m): pass
    def warning(self, m): pass

    def error(self, m):
        self.last_error = clean_error(m)


class Job:
    def __init__(self, req):
        self.id = uuid.uuid4().hex[:10]
        self.req = req
        self.title = req["title"] or req["url"]
        self.label = label_for(req)
        self.status = "queued"  # queued | downloading | processing | done | error | cancelled
        self.progress = 0.0
        self.speed = None
        self.eta = None
        self.error = ""
        self.filepath = None
        self.created = time.time()
        self.cancel = threading.Event()
        self._files = {}
        self._idx = None
        self._last_fp = None
        self.logger = QuietLogger()

    def public(self):
        return {
            "id": self.id, "url": self.req["url"], "title": self.title, "label": self.label,
            "mode": self.req["mode"], "status": self.status, "progress": round(self.progress, 1),
            "speed": self.speed, "eta": self.eta, "error": self.error, "filepath": self.filepath,
            "created": self.created,
        }

    # progress hooks ------------------------------------------------------
    def on_progress(self, d):
        if self.cancel.is_set():
            raise DownloadCancelled("cancelled")
        info = d.get("info_dict") or {}
        idx = info.get("playlist_index")
        if idx != self._idx:
            self._idx, self._files = idx, {}
        if info.get("title") and self.title == self.req["url"]:
            self.title = info["title"]
        fn, st = d.get("filename"), d.get("status")
        if st == "downloading":
            self.status = "downloading"
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            self._files[fn] = (d.get("downloaded_bytes") or 0, total)
            self.speed, self.eta = d.get("speed"), d.get("eta")
        elif st == "finished":
            done, total = self._files.get(fn, (0, 0))
            size = d.get("total_bytes") or total or done
            self._files[fn] = (size, size)
        got = sum(v[0] for v in self._files.values())
        tot = sum(v[1] for v in self._files.values())
        frac = min(got / tot, 0.99) if tot else 0
        count = info.get("n_entries") or info.get("playlist_count") or 1
        pos = (idx or 1) - 1
        self.progress = max(self.progress, min(99.0, (pos + frac) / count * 100))

    def on_pp(self, d):
        if self.cancel.is_set():
            raise DownloadCancelled("cancelled")
        if d.get("status") == "started":
            self.status, self.speed, self.eta = "processing", None, None
        elif d.get("status") == "finished":
            fp = (d.get("info_dict") or {}).get("filepath")
            if fp:
                self._last_fp = fp

    # execution -----------------------------------------------------------
    def run(self):
        while not slots.acquire(timeout=0.5):
            if self.cancel.is_set():
                break
        else:
            try:
                if not self.cancel.is_set():
                    self._download()
            finally:
                slots.release()
        if self.cancel.is_set() and self.status not in ("done", "error"):
            self.status = "cancelled"
        finish(self)

    def _download(self):
        cfg = load_config()
        outdir = os.path.expanduser(cfg["download_dir"])
        os.makedirs(outdir, exist_ok=True)
        opts = parse(build_args(self.req, outdir))
        opts.update(progress_hooks=[self.on_progress], postprocessor_hooks=[self.on_pp], logger=self.logger,
                    noprogress=True, ignoreerrors=False, socket_timeout=20, retries=5, fragment_retries=5, concurrent_fragment_downloads=4)
        self.status = "downloading"
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(self.req["url"], download=True)
            if self.cancel.is_set():
                self.status = "cancelled"
                return
            self.title = (info or {}).get("title") or self.title
            self.filepath = self._final_path(info, outdir)
            self.status, self.progress, self.speed, self.eta = "done", 100.0, None, None
        except DownloadCancelled:
            self.status = "cancelled"
        except Exception as e:  # yt_dlp.DownloadError and friends
            if self.cancel.is_set():
                self.status = "cancelled"
            else:
                self.status = "error"
                self.error = self.logger.last_error or clean_error(e)

    def _final_path(self, info, outdir):
        info = info or {}
        if info.get("_type") == "playlist":
            return os.path.join(outdir, (info.get("title") or "")[:100]) if info.get("title") else outdir
        cands = [d.get("filepath") for d in info.get("requested_downloads") or []]
        cands += [s.get("filepath") for s in (info.get("requested_subtitles") or {}).values()]
        cands += [t.get("filepath") for t in (info.get("thumbnails") or [])[-1:]]
        cands.append(self._last_fp)
        for c in cands:
            if c and os.path.exists(c):
                return c
        return outdir


def finish(job):
    cfg = load_config()
    if job.status == "done":
        if cfg["notify"]:
            notify(job.title, f"Saved · {job.label}")
        save_history()
    elif job.status == "error" and cfg["notify"]:
        notify("Download failed", job.error[:120])


def save_history():
    with lock:
        done = sorted((j for j in jobs.values() if j.status == "done"), key=lambda j: -j.created)[:100]
        data = [j.public() for j in done]
    try:
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        HISTORY_PATH.write_text(json.dumps(data))
    except OSError:
        pass


def notify(title, body):
    if platform.system() != "Darwin":
        return
    script = "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run"
    try:
        subprocess.Popen(["osascript", "-e", script, "--", title, body],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        pass


def load_history():
    try:
        for d in json.loads(HISTORY_PATH.read_text()):
            j = Job({"url": d["url"], "title": d["title"], "mode": d["mode"]})
            j.id, j.label, j.status, j.progress = d["id"], d["label"], "done", 100.0
            j.filepath, j.created = d.get("filepath"), d.get("created", 0)
            jobs[j.id] = j
    except Exception:
        pass


def reveal(path):
    if not path or not os.path.exists(path):
        return False
    sysname = platform.system()
    if sysname == "Darwin":
        subprocess.Popen(["open", "-R", path] if os.path.isfile(path) else ["open", path])
    elif sysname == "Windows":
        subprocess.Popen(["explorer", "/select,", path] if os.path.isfile(path) else ["explorer", path])
    else:
        subprocess.Popen(["xdg-open", path if os.path.isdir(path) else os.path.dirname(path)])
    return True


def update_ytdlp():
    r = subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-U", "yt-dlp[default]"],
                       capture_output=True, text=True, timeout=300)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip()[-300:] or "pip failed")
    # restart so the new version is loaded (start.sh / launchd bring us back up)
    threading.Timer(1.0, lambda: os._exit(RESTART_EXIT_CODE)).start()


# --------------------------------------------------------------------------- HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = "ytdl-helper"

    def log_message(self, *a):
        pass

    def _origin_ok(self):
        host = (self.headers.get("Host") or "").lower()
        if host not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}"):  # DNS-rebinding guard
            return False
        return self.headers.get("Origin") == EXTENSION_ORIGIN

    def _send(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", EXTENSION_ORIGIN)
        self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if not self._origin_ok():
            return self._send(403, {"error": "forbidden"})
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", EXTENSION_ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if not self._origin_ok():
            return self._send(403, {"error": "forbidden"})
        path = urlparse(self.path).path
        if path == "/health":
            return self._send(200, {
                "ok": True, "yt_dlp": yt_dlp.version.__version__, "ffmpeg": bool(shutil.which("ffmpeg")),
                "js_runtime": (js_runtime_args() or [None, None])[1], "config": load_config(),
            })
        if path == "/jobs":
            with lock:
                items = sorted(jobs.values(), key=lambda j: -j.created)[:60]
                return self._send(200, {"jobs": [j.public() for j in items]})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if not self._origin_ok():
            return self._send(403, {"error": "forbidden"})
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 64_000:
                return self._send(413, {"error": "too large"})
            body = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(body, dict):
                raise ValueError("bad body")
        except (ValueError, json.JSONDecodeError):
            return self._send(400, {"error": "bad request"})
        path = urlparse(self.path).path
        try:
            self._route(path, body)
        except ValueError as e:
            self._send(400, {"error": str(e)})
        except Exception as e:
            self._send(500, {"error": clean_error(e)})

    def _route(self, path, body):
        if path == "/info":
            url = (body.get("url") or "").strip()
            if not valid_url(url):
                raise ValueError("Only YouTube links are supported")
            return self._send(200, get_info(url))

        if path == "/download":
            job = Job(validate(body))
            with lock:
                jobs[job.id] = job
            threading.Thread(target=job.run, daemon=True).start()
            return self._send(200, {"id": job.id})

        if path in ("/cancel", "/reveal", "/remove"):
            with lock:
                job = jobs.get(str(body.get("id")))
            if not job:
                raise ValueError("unknown job")
            if path == "/cancel":
                job.cancel.set()
            elif path == "/reveal":
                if not reveal(job.filepath):
                    raise ValueError("File no longer exists")
            else:
                if job.status in ("queued", "downloading", "processing"):
                    raise ValueError("Job is still running")
                with lock:
                    jobs.pop(job.id, None)
                save_history()
            return self._send(200, {"ok": True})

        if path == "/open-folder":
            reveal(os.path.expanduser(load_config()["download_dir"]))
            return self._send(200, {"ok": True})

        if path == "/clear":
            with lock:
                for k in [k for k, j in jobs.items() if j.status in ("done", "error", "cancelled")]:
                    jobs.pop(k)
            save_history()
            return self._send(200, {"ok": True})

        if path == "/config":
            cfg = load_config()
            if "download_dir" in body:
                d = os.path.expanduser(str(body["download_dir"]).strip())
                if not os.path.isabs(d):
                    raise ValueError("Download folder must be an absolute path")
                os.makedirs(d, exist_ok=True)
                cfg["download_dir"] = d
            if "notify" in body:
                cfg["notify"] = bool(body["notify"])
            if "cookies_browser" in body:
                if body["cookies_browser"] not in COOKIE_BROWSERS:
                    raise ValueError("unsupported browser")
                cfg["cookies_browser"] = body["cookies_browser"]
            save_config(cfg)
            return self._send(200, cfg)

        if path == "/update":
            update_ytdlp()
            return self._send(200, {"ok": True, "restarting": True})

        self._send(404, {"error": "not found"})


def main():
    load_history()
    srv = ThreadingHTTPServer((HOST, PORT), Handler)
    srv.daemon_threads = True
    print(f"YT Downloader helper on http://{HOST}:{PORT}  (yt-dlp {yt_dlp.version.__version__})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
