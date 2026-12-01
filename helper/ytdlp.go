package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

// ---------------------------------------------------------------- config

type Config struct {
	DownloadDir    string `json:"download_dir"`
	Notify         bool   `json:"notify"`
	CookiesBrowser string `json:"cookies_browser"`
}

var cookieBrowsers = map[string]bool{"": true, "chrome": true, "firefox": true, "safari": true, "edge": true, "brave": true, "chromium": true}

func configDir() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config", "yt-downloader")
}

func loadConfig() Config {
	home, _ := os.UserHomeDir()
	cfg := Config{DownloadDir: filepath.Join(home, "Downloads", "YouTube"), Notify: true}
	if b, err := os.ReadFile(filepath.Join(configDir(), "config.json")); err == nil {
		_ = json.Unmarshal(b, &cfg)
	}
	return cfg
}

func saveConfig(cfg Config) error {
	if err := os.MkdirAll(configDir(), 0o755); err != nil {
		return err
	}
	b, _ := json.MarshalIndent(cfg, "", "  ")
	return os.WriteFile(filepath.Join(configDir(), "config.json"), b, 0o644)
}

// ---------------------------------------------------------------- finding yt-dlp, ffmpeg, a JS runtime

var binDir string

func init() {
	exe, err := os.Executable()
	if err == nil {
		if r, err := filepath.EvalSymlinks(exe); err == nil {
			exe = r
		}
		binDir = filepath.Join(filepath.Dir(exe), "bin")
	}
	if runtime.GOOS == "darwin" { // launchd gives us a minimal PATH
		_ = os.Setenv("PATH", os.Getenv("PATH")+":/opt/homebrew/bin:/usr/local/bin")
	}
}

// findBin prefers the copy the installer put next to the helper, then falls back to PATH.
func findBin(name string) string {
	file := name
	if runtime.GOOS == "windows" {
		file += ".exe"
	}
	p := filepath.Join(binDir, file)
	if st, err := os.Stat(p); err == nil && !st.IsDir() {
		return p
	}
	if p, err := exec.LookPath(name); err == nil {
		return p
	}
	return ""
}

func jsRuntime() (name, path string) {
	for _, n := range []string{"deno", "node", "bun"} {
		if p := findBin(n); p != "" {
			return n, p
		}
	}
	return "", ""
}

func newCmd(ctx context.Context, args ...string) (*exec.Cmd, error) {
	yt := findBin("yt-dlp")
	if yt == "" {
		return nil, errors.New("yt-dlp is not installed. Run the installer again")
	}
	var cmd *exec.Cmd
	if ctx != nil {
		cmd = exec.CommandContext(ctx, yt, args...)
	} else {
		cmd = exec.Command(yt, args...)
	}
	setProcAttrs(cmd)
	cmd.Env = os.Environ()
	if runtime.GOOS == "darwin" && os.Getenv("SSL_CERT_FILE") == "" {
		// the static ffmpeg we ship doesn't know where macOS keeps its CA certificates;
		// without this it can't open YouTube links itself (needed for clips)
		if _, err := os.Stat("/etc/ssl/cert.pem"); err == nil {
			cmd.Env = append(cmd.Env, "SSL_CERT_FILE=/etc/ssl/cert.pem")
		}
	}
	return cmd, nil
}

func baseArgs(cfg Config) []string {
	a := []string{"--ignore-config", "--no-warnings", "--color", "never", "--no-mtime", "-q"}
	if ff := findBin("ffmpeg"); ff != "" {
		a = append(a, "--ffmpeg-location", filepath.Dir(ff))
	}
	if n, p := jsRuntime(); n != "" {
		a = append(a, "--js-runtimes", n+":"+p)
	}
	if cfg.CookiesBrowser != "" && cookieBrowsers[cfg.CookiesBrowser] {
		a = append(a, "--cookies-from-browser", cfg.CookiesBrowser)
	}
	return a
}

var (
	verMu  sync.Mutex
	verVal string
)

func ytdlpVersion() string {
	verMu.Lock()
	defer verMu.Unlock()
	if verVal != "" {
		return verVal
	}
	cmd, err := newCmd(nil, "--version")
	if err != nil {
		return ""
	}
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	verVal = strings.TrimSpace(string(out))
	return verVal
}

func resetVersion() { verMu.Lock(); verVal = ""; verMu.Unlock() }

var ansiRe = regexp.MustCompile(`\x1b\[[0-9;]*m`)
var errPrefixRe = regexp.MustCompile(`^ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?`)

func cleanError(s string) string {
	s = strings.TrimSpace(ansiRe.ReplaceAllString(s, ""))
	s = errPrefixRe.ReplaceAllString(s, "")
	if len(s) > 400 {
		s = s[:400]
	}
	if s == "" {
		return "Unknown error"
	}
	return s
}

// lastErrorLine pulls the final "ERROR:" line out of yt-dlp's stderr.
func lastErrorLine(stderr string) string {
	last := ""
	for _, l := range strings.Split(stderr, "\n") {
		if strings.HasPrefix(strings.TrimSpace(l), "ERROR:") {
			last = l
		}
	}
	if last == "" {
		last = strings.TrimSpace(stderr)
		if i := strings.LastIndex(last, "\n"); i >= 0 {
			last = last[i+1:]
		}
	}
	return cleanError(last)
}

// ---------------------------------------------------------------- request validation

var (
	ytHosts      = map[string]bool{"youtube.com": true, "www.youtube.com": true, "m.youtube.com": true, "music.youtube.com": true, "youtu.be": true, "www.youtu.be": true}
	audioFormats = map[string]bool{"mp3": true, "m4a": true, "opus": true, "flac": true, "wav": true}
	bitrates     = map[string]bool{"128": true, "192": true, "256": true, "320": true}
	modes        = map[string]bool{"video": true, "audio": true, "subs": true, "thumb": true}
	langRe       = regexp.MustCompile(`^[A-Za-z0-9_-]{1,24}$`)
)

func validURL(u string) bool {
	p, err := parseURL(u)
	return err == nil && (p.Scheme == "http" || p.Scheme == "https") && ytHosts[strings.ToLower(p.Hostname())]
}

type Req struct {
	URL, Mode, Title, AudioFormat, Bitrate, SubLang string
	Height                                          int
	Start, End                                      *float64
	Playlist, Sponsorblock, Metadata                bool
}

func asNum(v any, name string) (*float64, error) {
	switch t := v.(type) {
	case nil:
		return nil, nil
	case float64:
		if t < 0 || t > 86400 {
			return nil, fmt.Errorf("%s out of range", name)
		}
		return &t, nil
	case string:
		if strings.TrimSpace(t) == "" {
			return nil, nil
		}
	}
	return nil, fmt.Errorf("%s must be a number", name)
}

func str(m map[string]any, k, def string) string {
	if v, ok := m[k].(string); ok && v != "" {
		return v
	}
	return def
}

func boolOr(m map[string]any, k string, def bool) bool {
	if v, ok := m[k].(bool); ok {
		return v
	}
	return def
}

func validate(m map[string]any) (*Req, error) {
	r := &Req{}
	r.URL = strings.TrimSpace(str(m, "url", ""))
	if !validURL(r.URL) {
		return nil, errors.New("Only YouTube links are supported")
	}
	r.Mode = str(m, "mode", "video")
	if !modes[r.Mode] {
		return nil, errors.New("bad mode")
	}
	r.Title = str(m, "title", "")
	if len(r.Title) > 200 {
		r.Title = r.Title[:200]
	}
	if h, ok := m["height"].(float64); ok {
		r.Height = int(h)
	}
	if r.Height < 0 || r.Height > 4320 {
		return nil, errors.New("bad height")
	}
	r.AudioFormat = str(m, "audio_format", "mp3")
	if !audioFormats[r.AudioFormat] {
		return nil, errors.New("bad audio format")
	}
	switch b := m["bitrate"].(type) {
	case string:
		r.Bitrate = b
	case float64:
		r.Bitrate = fmt.Sprintf("%d", int(b))
	default:
		r.Bitrate = "192"
	}
	if !bitrates[r.Bitrate] {
		return nil, errors.New("bad bitrate")
	}
	var err error
	if r.Start, err = asNum(m["start"], "start"); err != nil {
		return nil, err
	}
	if r.End, err = asNum(m["end"], "end"); err != nil {
		return nil, err
	}
	if r.End != nil {
		s := 0.0
		if r.Start != nil {
			s = *r.Start
		}
		if *r.End <= s {
			return nil, errors.New("Clip end must be after clip start")
		}
	}
	r.SubLang = str(m, "sub_lang", "")
	if r.SubLang != "" && !langRe.MatchString(r.SubLang) {
		return nil, errors.New("bad subtitle language")
	}
	r.Playlist = boolOr(m, "playlist", false)
	r.Sponsorblock = boolOr(m, "sponsorblock", false)
	r.Metadata = boolOr(m, "metadata", true)
	return r, nil
}

func (r *Req) label() string {
	switch r.Mode {
	case "video":
		if r.Height > 0 {
			return fmt.Sprintf("MP4 · %dp", r.Height)
		}
		return "MP4 · best"
	case "audio":
		if r.AudioFormat == "mp3" {
			return "MP3 · " + r.Bitrate + " kbps"
		}
		return strings.ToUpper(r.AudioFormat)
	case "subs":
		return "Subtitles"
	}
	return "Thumbnail"
}

func fnum(f float64) string {
	return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.3f", f), "0"), ".")
}

func buildArgs(r *Req, outdir string) []string {
	folder := ""
	if r.Playlist {
		folder = "%(playlist_title).100B/%(playlist_index)03d - "
	}
	suffix := ""
	clipped := r.Start != nil || r.End != nil
	if clipped {
		suffix = " (clip)"
	}
	a := []string{"-P", outdir, "--newline"}
	if r.Playlist {
		a = append(a, "--yes-playlist")
	} else {
		a = append(a, "--no-playlist")
	}

	switch r.Mode {
	case "video":
		a = append(a, "-o", folder+"%(title).150B [%(height)sp]"+suffix+".%(ext)s", "--merge-output-format", "mp4", "-f", "bv*+ba/b")
		if r.Height > 0 {
			// closest resolution not above the pick; prefer H.264/AAC (plays everywhere) at that size
			a = append(a, "-S", fmt.Sprintf("res:%d,vcodec:h264,acodec:aac", r.Height))
		}
		if r.SubLang != "" {
			a = append(a, "--write-subs", "--write-auto-subs", "--sub-langs", r.SubLang, "--convert-subs", "srt")
		}
	case "audio":
		a = append(a, "-o", folder+"%(title).150B"+suffix+".%(ext)s", "-f", "ba/b", "-x", "--audio-format", r.AudioFormat)
		if r.AudioFormat == "mp3" {
			a = append(a, "--audio-quality", r.Bitrate+"K")
		}
		if r.Metadata && r.AudioFormat != "wav" {
			a = append(a, "--embed-thumbnail", "--convert-thumbnails", "jpg")
		}
	case "subs":
		lang := r.SubLang
		if lang == "" {
			lang = "en"
		}
		a = append(a, "-o", folder+"%(title).150B.%(ext)s", "--skip-download", "--write-subs", "--write-auto-subs",
			"--sub-langs", lang, "--convert-subs", "srt")
	default: // thumb
		a = append(a, "-o", folder+"%(title).150B.%(ext)s", "--skip-download", "--write-thumbnail", "--convert-thumbnails", "jpg")
	}

	if r.Mode == "video" || r.Mode == "audio" {
		if r.Metadata {
			a = append(a, "--embed-metadata", "--embed-chapters")
		}
		if clipped {
			s, end := 0.0, "inf"
			if r.Start != nil {
				s = *r.Start
			}
			if r.End != nil {
				end = fnum(*r.End)
			}
			a = append(a, "--download-sections", "*"+fnum(s)+"-"+end, "--force-keyframes-at-cuts")
		}
		if r.Sponsorblock {
			a = append(a, "--sponsorblock-remove", "sponsor,selfpromo,interaction,intro,outro")
		}
	}

	// machine-readable lines that the helper parses (see jobs.go)
	a = append(a,
		"--progress", "--progress-template",
		"download:@@D|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.playlist_index)s|%(info.n_entries)s|%(progress.filename)s",
		"--progress-template", "postprocess:@@P|%(progress.status)s",
		"--print", "before_dl:@@T|%(title)s",
		"--print", "after_move:@@F|%(filepath)s",
	)
	return a
}

// ---------------------------------------------------------------- /info

type ytFormat struct {
	Height         int     `json:"height"`
	VCodec         string  `json:"vcodec"`
	ACodec         string  `json:"acodec"`
	Filesize       float64 `json:"filesize"`
	FilesizeApprox float64 `json:"filesize_approx"`
}

func (f ytFormat) size() float64 {
	if f.Filesize > 0 {
		return f.Filesize
	}
	return f.FilesizeApprox
}

type ytInfo struct {
	ID        string                     `json:"id"`
	Title     string                     `json:"title"`
	Uploader  string                     `json:"uploader"`
	Channel   string                     `json:"channel"`
	Duration  float64                    `json:"duration"`
	Thumbnail string                     `json:"thumbnail"`
	IsLive    bool                       `json:"is_live"`
	Language  string                     `json:"language"`
	Formats   []ytFormat                 `json:"formats"`
	Subtitles map[string]json.RawMessage `json:"subtitles"`
	Auto      map[string]json.RawMessage `json:"automatic_captions"`
	Chapters  []struct {
		Title string  `json:"title"`
		Start float64 `json:"start_time"`
		End   float64 `json:"end_time"`
	} `json:"chapters"`
}

func sortedKeys(m map[string]json.RawMessage) []string {
	k := make([]string, 0, len(m))
	for key := range m {
		k = append(k, key)
	}
	sort.Strings(k)
	return k
}

func getInfo(url string) (map[string]any, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	args := append(baseArgs(loadConfig()), "--no-playlist", "--skip-download", "-J", url)
	cmd, err := newCmd(ctx, args...)
	if err != nil {
		return nil, err
	}
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		if ctx.Err() != nil {
			return nil, errors.New("Timed out talking to YouTube")
		}
		return nil, errors.New(lastErrorLine(stderr.String()))
	}
	var in ytInfo
	if err := json.Unmarshal(out, &in); err != nil {
		return nil, errors.New("Couldn't read video details")
	}

	audioSize := 0.0
	best := map[int]float64{}
	for _, f := range in.Formats {
		if f.VCodec == "none" && f.ACodec != "" && f.ACodec != "none" && f.size() > audioSize {
			audioSize = f.size()
		}
		if f.Height > 0 && f.VCodec != "" && f.VCodec != "none" && f.size() >= best[f.Height] {
			best[f.Height] = f.size()
		}
	}
	heights := make([]int, 0, len(best))
	for h := range best {
		heights = append(heights, h)
	}
	sort.Sort(sort.Reverse(sort.IntSlice(heights)))
	quals := []map[string]any{}
	for _, h := range heights {
		sz := 0.0
		if best[h] > 0 {
			sz = best[h] + audioSize
		}
		quals = append(quals, map[string]any{"height": h, "size": sz})
	}

	autoLangs := []string{}
	for _, k := range sortedKeys(in.Auto) {
		if strings.HasSuffix(k, "-orig") {
			autoLangs = append(autoLangs, k)
		}
	}
	if _, ok := in.Auto[in.Language]; len(autoLangs) == 0 && ok && in.Language != "" {
		autoLangs = []string{in.Language}
	}
	chapters := []map[string]any{}
	for _, c := range in.Chapters {
		chapters = append(chapters, map[string]any{"title": c.Title, "start": c.Start, "end": c.End})
	}
	channel := in.Uploader
	if channel == "" {
		channel = in.Channel
	}
	return map[string]any{
		"id": in.ID, "title": in.Title, "channel": channel, "duration": in.Duration, "thumbnail": in.Thumbnail,
		"is_live": in.IsLive, "qualities": quals, "audio_size": audioSize,
		"subtitles": sortedKeys(in.Subtitles), "auto_subtitles": autoLangs, "chapters": chapters,
	}, nil
}
