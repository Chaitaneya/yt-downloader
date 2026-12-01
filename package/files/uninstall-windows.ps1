# Removes the YT Downloader helper from this PC. Your downloaded files are not touched.
$app = if ($env:YTDL_INSTALL_DIR) { $env:YTDL_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'YTDownloader' }
Get-Process -Name 'ytdl-helper' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 1
Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'YTDownloaderHelper' -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force $app -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force (Join-Path $env:USERPROFILE '.config\yt-downloader') -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "The YT Downloader helper has been removed." -ForegroundColor Green
Write-Host ""
Write-Host "To finish: open chrome://extensions and click 'Remove' on YT Downloader."
Write-Host "You can then delete the folder 'YT Downloader Extension' from your user folder."
Write-Host "(Your downloaded videos in Downloads\YouTube were not touched.)"
