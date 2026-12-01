package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

// reveal shows a file (or opens a folder) in Finder / Explorer.
func reveal(path string) bool {
	st, err := os.Stat(path)
	if err != nil {
		return false
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		if st.IsDir() {
			cmd = exec.Command("open", path)
		} else {
			cmd = exec.Command("open", "-R", path)
		}
	case "windows":
		if st.IsDir() {
			cmd = exec.Command("explorer", path)
		} else {
			cmd = exec.Command("explorer", "/select,"+path)
		}
	default:
		dir := path
		if !st.IsDir() {
			dir = filepath.Dir(path)
		}
		cmd = exec.Command("xdg-open", dir)
	}
	if cmd.Start() != nil {
		return false
	}
	go func() { _ = cmd.Wait() }()
	return true
}

// notify shows a desktop notification where it is cheap to do so. Arguments are
// passed as argv, never spliced into a script, so video titles can't inject anything.
func notify(title, body string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		script := "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run"
		cmd = exec.Command("osascript", "-e", script, "--", title, body)
	case "linux":
		cmd = exec.Command("notify-send", title, body)
	default:
		return
	}
	if cmd.Start() == nil {
		go func() { _ = cmd.Wait() }()
	}
}
