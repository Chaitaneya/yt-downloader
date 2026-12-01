package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	mu   sync.Mutex // guards jobs and every field of every Job
	jobs = map[string]*Job{}
	sem  = make(chan struct{}, 2) // parallel downloads
)

type Job struct {
	ID, URL, Title, Label, Mode, Status, Error, Filepath string
	Progress, Speed                                      float64
	ETA                                                  *int
	Created                                              float64
	req                                                  *Req
	cancelCh                                             chan struct{}
	cancelOnce                                           sync.Once
	files                                                map[string][2]float64
	idx                                                  int
}

type JobJSON struct {
	ID       string  `json:"id"`
	URL      string  `json:"url"`
	Title    string  `json:"title"`
	Label    string  `json:"label"`
	Mode     string  `json:"mode"`
	Status   string  `json:"status"`
	Progress float64 `json:"progress"`
	Speed    float64 `json:"speed"`
	ETA      *int    `json:"eta"`
	Error    string  `json:"error"`
	Filepath *string `json:"filepath"`
	Created  float64 `json:"created"`
}

func newID() string { return strconv.FormatInt(time.Now().UnixNano(), 36)[4:] }

func newJob(r *Req) *Job {
	title := r.Title
	if title == "" {
		title = r.URL
	}
	return &Job{
		ID: newID(), URL: r.URL, Title: title, Label: r.label(), Mode: r.Mode, Status: "queued",
		Created: float64(time.Now().UnixNano()) / 1e9, req: r, cancelCh: make(chan struct{}),
		files: map[string][2]float64{},
	}
}

func (j *Job) isActive() bool {
	return j.Status == "queued" || j.Status == "downloading" || j.Status == "processing"
}

func (j *Job) public() JobJSON { // caller holds mu
	var fp *string
	if j.Filepath != "" {
		fp = &j.Filepath
	}
	return JobJSON{j.ID, j.URL, j.Title, j.Label, j.Mode, j.Status, math.Round(j.Progress*10) / 10, j.Speed, j.ETA, j.Error, fp, j.Created}
}

func (j *Job) cancel() { j.cancelOnce.Do(func() { close(j.cancelCh) }) }

func (j *Job) cancelled() bool {
	select {
	case <-j.cancelCh:
		return true
	default:
		return false
	}
}

func (j *Job) set(f func()) { mu.Lock(); f(); mu.Unlock() }

func startJob(r *Req) *Job {
	j := newJob(r)
	mu.Lock()
	jobs[j.ID] = j
	mu.Unlock()
	go j.run()
	return j
}

// jobs for the same video run one after another: they share temp/thumbnail file names
var (
	urlMu    sync.Mutex
	urlLocks = map[string]*sync.Mutex{}
)

func urlLock(u string) *sync.Mutex {
	urlMu.Lock()
	defer urlMu.Unlock()
	l, ok := urlLocks[u]
	if !ok {
		l = &sync.Mutex{}
		urlLocks[u] = l
	}
	return l
}

func (j *Job) run() {
	l := urlLock(j.URL)
	l.Lock()
	defer l.Unlock()
	if j.cancelled() {
		j.set(func() { j.Status = "cancelled" })
		return
	}
	select {
	case sem <- struct{}{}:
		defer func() { <-sem }()
	case <-j.cancelCh:
		j.set(func() { j.Status = "cancelled" })
		return
	}
	j.download()
	mu.Lock()
	status, title, label, errMsg := j.Status, j.Title, j.Label, j.Error
	mu.Unlock()
	cfg := loadConfig()
	switch {
	case status == "done":
		if cfg.Notify {
			notify(title, "Saved · "+label)
		}
		saveHistory()
	case status == "error" && cfg.Notify:
		if len(errMsg) > 120 {
			errMsg = errMsg[:120]
		}
		notify("Download failed", errMsg)
	}
}

func orNA(s string) float64 {
	f, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil {
		return 0
	}
	return f
}

func (j *Job) download() {
	cfg := loadConfig()
	outdir := cfg.DownloadDir
	if err := os.MkdirAll(outdir, 0o755); err != nil {
		j.set(func() { j.Status, j.Error = "error", "Can't create the download folder: "+err.Error() })
		return
	}
	started := time.Now().Add(-2 * time.Second)
	args := append(baseArgs(cfg), buildArgs(j.req, outdir)...)
	args = append(args, j.req.URL)
	cmd, err := newCmd(nil, args...)
	if err != nil {
		j.set(func() { j.Status, j.Error = "error", err.Error() })
		return
	}
	stdout, _ := cmd.StdoutPipe()
	stderr, _ := cmd.StderrPipe()
	if err := cmd.Start(); err != nil {
		j.set(func() { j.Status, j.Error = "error", err.Error() })
		return
	}
	j.set(func() { j.Status = "downloading" })

	done := make(chan struct{})
	go func() { // cancel = kill yt-dlp and ffmpeg
		select {
		case <-j.cancelCh:
			killTree(cmd)
		case <-done:
		}
	}()

	var errText strings.Builder
	var errWG sync.WaitGroup
	errWG.Add(1)
	go func() {
		defer errWG.Done()
		b, _ := io.ReadAll(stderr)
		errText.Write(b)
	}()

	lastFile := ""
	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		switch {
		case strings.HasPrefix(line, "@@D|"):
			j.onProgress(line[4:])
		case strings.HasPrefix(line, "@@P|"):
			if strings.HasPrefix(line[4:], "started") {
				j.set(func() { j.Status, j.Speed, j.ETA = "processing", 0, nil })
			}
		case strings.HasPrefix(line, "@@T|"):
			if t := line[4:]; t != "" && t != "NA" {
				j.set(func() {
					if j.Title == j.URL {
						j.Title = t
					}
				})
			}
		case strings.HasPrefix(line, "@@F|"):
			if f := line[4:]; f != "" && f != "NA" {
				lastFile = f
			}
		}
	}
	waitErr := cmd.Wait()
	errWG.Wait()
	close(done)

	j.set(func() {
		switch {
		case j.cancelled():
			j.Status = "cancelled"
		case waitErr != nil:
			j.Status = "error"
			j.Error = lastErrorLine(errText.String())
			if j.Error == "Unknown error" {
				j.Error = "yt-dlp stopped unexpectedly: " + waitErr.Error()
			}
		default:
			j.Status, j.Progress, j.Speed, j.ETA = "done", 100, 0, nil
			j.Filepath = outdir
			if lastFile == "" && (j.req.Mode == "subs" || j.req.Mode == "thumb") {
				lastFile = newestSince(outdir, started, j.req.Mode, j.req.Playlist)
			}
			if lastFile != "" {
				if _, err := os.Stat(lastFile); err == nil {
					j.Filepath = lastFile
					if j.req.Playlist {
						j.Filepath = filepath.Dir(lastFile)
					}
				}
			}
		}
	})
}

// download:@@D|status|downloaded|total|estimate|speed|eta|idx|n|filename
func (j *Job) onProgress(s string) {
	p := strings.SplitN(s, "|", 9)
	if len(p) < 9 {
		return
	}
	status, fn := p[0], p[8]
	downloaded, total, est := orNA(p[1]), orNA(p[2]), orNA(p[3])
	speed, eta := orNA(p[4]), orNA(p[5])
	idx, n := int(orNA(p[6])), int(orNA(p[7]))
	if total == 0 {
		total = est
	}

	mu.Lock()
	defer mu.Unlock()
	if idx != j.idx {
		j.idx, j.files = idx, map[string][2]float64{}
	}
	if status == "finished" {
		size := total
		if size == 0 {
			size = downloaded
		}
		j.files[fn] = [2]float64{size, size}
	} else {
		j.Status = "downloading"
		j.files[fn] = [2]float64{downloaded, total}
		j.Speed = speed
		if eta > 0 {
			e := int(eta)
			j.ETA = &e
		} else {
			j.ETA = nil
		}
	}
	var got, tot float64
	for _, v := range j.files {
		got += v[0]
		tot += v[1]
	}
	frac := 0.0
	if tot > 0 {
		frac = math.Min(got/tot, 0.99)
	}
	count := math.Max(float64(n), 1)
	pos := math.Max(float64(idx)-1, 0)
	j.Progress = math.Max(j.Progress, math.Min(99, (pos+frac)/count*100))
}

// ---------------------------------------------------------------- history

func historyPath() string { return filepath.Join(configDir(), "history.json") }

func saveHistory() {
	mu.Lock()
	var done []*Job
	for _, j := range jobs {
		if j.Status == "done" {
			done = append(done, j)
		}
	}
	sort.Slice(done, func(a, b int) bool { return done[a].Created > done[b].Created })
	if len(done) > 100 {
		done = done[:100]
	}
	out := make([]JobJSON, 0, len(done))
	for _, j := range done {
		out = append(out, j.public())
	}
	mu.Unlock()
	if os.MkdirAll(configDir(), 0o755) == nil {
		b, _ := json.Marshal(out)
		_ = os.WriteFile(historyPath(), b, 0o644)
	}
}

func loadHistory() {
	b, err := os.ReadFile(historyPath())
	if err != nil {
		return
	}
	var items []JobJSON
	if json.Unmarshal(b, &items) != nil {
		return
	}
	mu.Lock()
	defer mu.Unlock()
	for _, it := range items {
		j := &Job{ID: it.ID, URL: it.URL, Title: it.Title, Label: it.Label, Mode: it.Mode, Status: "done",
			Progress: 100, Created: it.Created, cancelCh: make(chan struct{})}
		if it.Filepath != nil {
			j.Filepath = *it.Filepath
		}
		jobs[j.ID] = j
	}
}

var errUnknownJob = errors.New("unknown job")

func getJob(id string) (*Job, error) {
	mu.Lock()
	defer mu.Unlock()
	if j, ok := jobs[id]; ok {
		return j, nil
	}
	return nil, errUnknownJob
}

// subtitle / thumbnail-only runs don't report a final path, so find the file that was just written.
func newestSince(dir string, since time.Time, mode string, recursive bool) string {
	exts := map[string]bool{".srt": mode == "subs", ".jpg": mode == "thumb"}
	best, bestT := "", time.Time{}
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if p != dir && !recursive {
				return filepath.SkipDir
			}
			return nil
		}
		if !exts[strings.ToLower(filepath.Ext(p))] {
			return nil
		}
		if info, err := d.Info(); err == nil && info.ModTime().After(since) && info.ModTime().After(bestT) {
			best, bestT = p, info.ModTime()
		}
		return nil
	})
	return best
}
