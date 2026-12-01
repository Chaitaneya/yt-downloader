// YT Downloader helper: a tiny local web service the browser extension talks to.
// Listens on 127.0.0.1 only and only answers the extension itself; the actual
// downloading is done by yt-dlp + ffmpeg, which the installer puts next to this program.
package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
)

const (
	listenHost      = "127.0.0.1"
	listenPort      = "9477"
	extensionOrigin = "chrome-extension://bfkekkfjinnofikifjofnmlalmcemgkc" // pinned via the key in manifest.json
)

func parseURL(s string) (*url.URL, error) { return url.Parse(s) }

func writeJSON(w http.ResponseWriter, code int, v any) {
	b, _ := json.Marshal(v)
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Access-Control-Allow-Origin", extensionOrigin)
	h.Set("Vary", "Origin")
	w.WriteHeader(code)
	_, _ = w.Write(b)
}

func fail(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func originOK(r *http.Request) bool {
	host := strings.ToLower(r.Host) // DNS-rebinding guard
	if host != listenHost+":"+listenPort && host != "localhost:"+listenPort {
		return false
	}
	return r.Header.Get("Origin") == extensionOrigin
}

func configJSON() Config { return loadConfig() }

func handler(w http.ResponseWriter, r *http.Request) {
	if !originOK(r) {
		fail(w, 403, "forbidden")
		return
	}
	if r.Method == http.MethodOptions {
		h := w.Header()
		h.Set("Access-Control-Allow-Origin", extensionOrigin)
		h.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		h.Set("Access-Control-Allow-Headers", "Content-Type")
		h.Set("Access-Control-Max-Age", "600")
		w.WriteHeader(204)
		return
	}
	path := r.URL.Path

	if r.Method == http.MethodGet {
		switch path {
		case "/health":
			name, _ := jsRuntime()
			var rt any
			if name != "" {
				rt = name
			}
			writeJSON(w, 200, map[string]any{
				"ok": true, "yt_dlp": ytdlpVersion(), "ffmpeg": findBin("ffmpeg") != "", "js_runtime": rt, "config": configJSON(),
			})
		case "/jobs":
			mu.Lock()
			list := make([]*Job, 0, len(jobs))
			for _, j := range jobs {
				list = append(list, j)
			}
			sort.Slice(list, func(a, b int) bool { return list[a].Created > list[b].Created })
			if len(list) > 60 {
				list = list[:60]
			}
			out := make([]JobJSON, 0, len(list))
			for _, j := range list {
				out = append(out, j.public())
			}
			mu.Unlock()
			writeJSON(w, 200, map[string]any{"jobs": out})
		default:
			fail(w, 404, "not found")
		}
		return
	}
	if r.Method != http.MethodPost {
		fail(w, 405, "method not allowed")
		return
	}

	raw, err := io.ReadAll(io.LimitReader(r.Body, 64_000))
	if err != nil {
		fail(w, 400, "bad request")
		return
	}
	body := map[string]any{}
	if len(strings.TrimSpace(string(raw))) > 0 {
		if err := json.Unmarshal(raw, &body); err != nil {
			fail(w, 400, "bad request")
			return
		}
	}

	switch path {
	case "/info":
		u := strings.TrimSpace(str(body, "url", ""))
		if !validURL(u) {
			fail(w, 400, "Only YouTube links are supported")
			return
		}
		info, err := getInfo(u)
		if err != nil {
			fail(w, 500, err.Error())
			return
		}
		writeJSON(w, 200, info)

	case "/download":
		req, err := validate(body)
		if err != nil {
			fail(w, 400, err.Error())
			return
		}
		if findBin("yt-dlp") == "" {
			fail(w, 500, "yt-dlp is not installed. Run the installer again")
			return
		}
		writeJSON(w, 200, map[string]string{"id": startJob(req).ID})

	case "/cancel", "/reveal", "/remove":
		j, err := getJob(str(body, "id", ""))
		if err != nil {
			fail(w, 400, err.Error())
			return
		}
		switch path {
		case "/cancel":
			j.cancel()
		case "/reveal":
			mu.Lock()
			fp := j.Filepath
			mu.Unlock()
			if fp == "" || !reveal(fp) {
				fail(w, 400, "File no longer exists")
				return
			}
		default:
			mu.Lock()
			active := j.isActive()
			if !active {
				delete(jobs, j.ID)
			}
			mu.Unlock()
			if active {
				fail(w, 400, "Job is still running")
				return
			}
			saveHistory()
		}
		writeJSON(w, 200, map[string]bool{"ok": true})

	case "/open-folder":
		reveal(loadConfig().DownloadDir)
		writeJSON(w, 200, map[string]bool{"ok": true})

	case "/clear":
		mu.Lock()
		for id, j := range jobs {
			if !j.isActive() {
				delete(jobs, id)
			}
		}
		mu.Unlock()
		saveHistory()
		writeJSON(w, 200, map[string]bool{"ok": true})

	case "/config":
		cfg := loadConfig()
		if v, ok := body["download_dir"].(string); ok {
			d := strings.TrimSpace(v)
			if strings.HasPrefix(d, "~") {
				home, _ := os.UserHomeDir()
				d = filepath.Join(home, strings.TrimPrefix(d, "~"))
			}
			if !filepath.IsAbs(d) {
				fail(w, 400, "Download folder must be an absolute path")
				return
			}
			if err := os.MkdirAll(d, 0o755); err != nil {
				fail(w, 400, "Can't use that folder: "+err.Error())
				return
			}
			cfg.DownloadDir = d
		}
		if v, ok := body["notify"].(bool); ok {
			cfg.Notify = v
		}
		if v, ok := body["cookies_browser"].(string); ok {
			if !cookieBrowsers[v] {
				fail(w, 400, "unsupported browser")
				return
			}
			cfg.CookiesBrowser = v
		}
		if err := saveConfig(cfg); err != nil {
			fail(w, 500, err.Error())
			return
		}
		writeJSON(w, 200, cfg)

	case "/update":
		// the standalone yt-dlp can replace itself in place
		cmd, err := newCmd(nil, "-U")
		if err != nil {
			fail(w, 500, err.Error())
			return
		}
		out, err := cmd.CombinedOutput()
		resetVersion()
		if err != nil {
			fail(w, 500, cleanError(lastErrorLine(string(out))))
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "version": ytdlpVersion()})

	default:
		fail(w, 404, "not found")
	}
}

func main() {
	_ = os.MkdirAll(configDir(), 0o755)
	logPath := filepath.Join(configDir(), "helper.log")
	if st, err := os.Stat(logPath); err == nil && st.Size() > 1<<20 {
		_ = os.Remove(logPath)
	}
	if f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
		log.SetOutput(f)
	}

	loadHistory()
	ln, err := net.Listen("tcp", net.JoinHostPort(listenHost, listenPort))
	if err != nil {
		if errors.Is(err, syscall.EADDRINUSE) || strings.Contains(err.Error(), "address already in use") || strings.Contains(err.Error(), "Only one usage") {
			log.Println("already running; exiting")
			os.Exit(0)
		}
		log.Fatal(err)
	}
	log.Printf("YT Downloader helper on http://%s:%s (yt-dlp %s)", listenHost, listenPort, ytdlpVersion())
	log.Fatal(http.Serve(ln, http.HandlerFunc(handler)))
}
