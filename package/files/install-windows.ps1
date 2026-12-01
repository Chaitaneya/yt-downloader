# YT Downloader installer for Windows (run via "Install on Windows.bat").
# Installs a small helper app + yt-dlp + ffmpeg into %LOCALAPPDATA%\YTDownloader and starts it at every login.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes downloads much faster in Windows PowerShell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$files   = Split-Path -Parent $MyInvocation.MyCommand.Path
$root    = Split-Path -Parent $files
$app     = if ($env:YTDL_INSTALL_DIR) { $env:YTDL_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'YTDownloader' }
$extDest = if ($env:YTDL_EXT_DIR) { $env:YTDL_EXT_DIR } else { Join-Path $env:USERPROFILE 'YT Downloader Extension' }
$bin     = Join-Path $app 'bin'
$origin  = 'chrome-extension://bfkekkfjinnofikifjofnmlalmcemgkc'

function Say($t)  { Write-Host ""; Write-Host $t -ForegroundColor Cyan }
function Fail($t) {
  Write-Host ""; Write-Host "X $t" -ForegroundColor Red
  Write-Host "  Nothing is broken on your PC. Check your internet connection and run this installer again."
  Write-Host "  If it keeps failing, send a screenshot of this window to whoever shared this with you."
  exit 1
}
function Download($url, $dest, $label) {
  Write-Host -NoNewline "  - $label ... "
  for ($i = 1; $i -le 3; $i++) {
    try { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $dest; Write-Host "done"; return }
    catch { if ($i -eq 3) { Fail "Download failed: $label" }; Start-Sleep -Seconds 2 }
  }
}

try {
  Say "YT Downloader - installing (about a minute, ~150 MB download)"

  $helper = Join-Path $files 'helper-windows-amd64.exe'
  if (-not (Test-Path $helper)) { Fail "Missing helper-windows-amd64.exe - did you unzip the whole folder?" }

  # stop an older copy if there is one
  Get-Process -Name 'ytdl-helper' -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 1

  New-Item -ItemType Directory -Force -Path $bin | Out-Null
  Copy-Item -Force $helper (Join-Path $app 'ytdl-helper.exe')

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("ytdl-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null

  Say "Downloading components"
  Download 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' (Join-Path $bin 'yt-dlp.exe') 'yt-dlp (the downloader engine)'

  if (-not ((Test-Path (Join-Path $bin 'ffmpeg.exe')) -and (Test-Path (Join-Path $bin 'ffprobe.exe')))) {
    $zip = Join-Path $tmp 'ffmpeg.zip'
    Download 'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/ffmpeg-master-latest-win64-gpl.zip' $zip 'ffmpeg (audio/video converter)'
    Expand-Archive -Force -Path $zip -DestinationPath (Join-Path $tmp 'ff')
    Get-ChildItem -Path (Join-Path $tmp 'ff') -Recurse -Include 'ffmpeg.exe','ffprobe.exe' | ForEach-Object { Copy-Item -Force $_.FullName $bin }
  }
  if (-not (Test-Path (Join-Path $bin 'deno.exe'))) {
    $zip = Join-Path $tmp 'deno.zip'
    Download 'https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip' $zip 'deno (YouTube helper)'
    Expand-Archive -Force -Path $zip -DestinationPath $bin
  }
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue

  foreach ($t in 'yt-dlp.exe','ffmpeg.exe','ffprobe.exe','deno.exe') {
    if (-not (Test-Path (Join-Path $bin $t))) { Fail "$t is missing after install" }
  }
  Get-ChildItem -Recurse $app | Unblock-File -ErrorAction SilentlyContinue

  Say "Setting up the browser extension"
  if (Test-Path $extDest) { Remove-Item -Recurse -Force $extDest }
  Copy-Item -Recurse -Force (Join-Path $root 'extension') $extDest

  Say "Starting the helper"
  $exe = Join-Path $app 'ytdl-helper.exe'
  if (-not $env:YTDL_NO_AUTOSTART) {
    New-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'YTDownloaderHelper' `
      -Value ('"' + $exe + '"') -PropertyType String -Force | Out-Null
  }
  Start-Process -FilePath $exe -WindowStyle Hidden

  $ok = $false
  for ($i = 0; $i -lt 15; $i++) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:9477/health' -Headers @{ Origin = $origin } -TimeoutSec 2
      if ($r.Content -match '"ok":\s*true') { $ok = $true; break }
    } catch { }
    Start-Sleep -Seconds 1
  }
  if (-not $ok) { Fail "The helper didn't start. Try restarting your PC, then run this installer again." }
  Write-Host "  OK - helper is running (and will start automatically whenever you log in)"

  if (-not $env:YTDL_NO_OPEN) {
    Start-Process explorer.exe -ArgumentList ('"' + $extDest + '"')
    try { Start-Process chrome 'chrome://extensions' } catch { }
  }

  Write-Host ""
  Write-Host "------------------------------------------------------------" -ForegroundColor Green
  Write-Host " DONE - one last step in Chrome:" -ForegroundColor Green
  Write-Host ""
  Write-Host "   1. On the Extensions page, switch ON 'Developer mode' (top right)"
  Write-Host "   2. Click 'Load unpacked'"
  Write-Host "   3. Choose this folder:  $extDest"
  Write-Host "      (a File Explorer window with it just opened)"
  Write-Host ""
  Write-Host " Then open any YouTube video - there's a Download button under it."
  Write-Host " Downloads are saved in  Downloads\YouTube"
  Write-Host "------------------------------------------------------------" -ForegroundColor Green
}
catch {
  Fail $_.Exception.Message
}
