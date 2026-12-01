@echo off
title YT Downloader uninstaller
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0files\uninstall-windows.ps1"
echo.
pause
