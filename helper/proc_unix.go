//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

func setProcAttrs(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} // own process group so we can kill ffmpeg too
}

func killTree(cmd *exec.Cmd) {
	if cmd.Process != nil {
		_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
}

// only used on Windows; see proc_windows.go
func explorerSelect(path string) *exec.Cmd { return exec.Command("true") }
