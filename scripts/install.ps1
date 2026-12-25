# Installs the newest Ghost Bot for Windows x64 from GitHub Releases.
# Usage: irm https://raw.githubusercontent.com/nvndy27/ghost-bot/main/scripts/install.ps1 | iex
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar makes Invoke-WebRequest very slow on PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$repo = 'nvndy27/ghost-bot'
# Every release is a pre-release for now, so /releases/latest would return 404.
$releases = Invoke-RestMethod "https://api.github.com/repos/$repo/releases?per_page=10" -Headers @{ 'User-Agent' = 'ghost-bot-installer' }
$release = $releases | Where-Object { -not $_.draft -and ($_.assets.name -like 'GhostBot-Windows-*-x64-Setup.exe') } | Select-Object -First 1
if (-not $release) { throw "No Windows installer found in https://github.com/$repo/releases" }
$exe = $release.assets | Where-Object { $_.name -like 'GhostBot-Windows-*-x64-Setup.exe' } | Select-Object -First 1
$sums = $release.assets | Where-Object { $_.name -eq 'SHA256SUMS' } | Select-Object -First 1
if (-not $sums) { throw "$($release.tag_name) has no SHA256SUMS; download it by hand from $($release.html_url)" }

$dir = Join-Path $env:TEMP "ghost-bot-$($release.tag_name)"
New-Item -ItemType Directory -Force $dir | Out-Null
$exePath = Join-Path $dir $exe.name
$sumsPath = Join-Path $dir 'SHA256SUMS'

Write-Host "Downloading Ghost Bot $($release.tag_name)..."
Invoke-WebRequest $sums.browser_download_url -OutFile $sumsPath -UseBasicParsing
Invoke-WebRequest $exe.browser_download_url -OutFile $exePath -UseBasicParsing

$line = Get-Content $sumsPath | Where-Object { ($_ -split '\s+')[-1].TrimStart('*') -eq $exe.name } | Select-Object -First 1
$expected = if ($line) { ($line -split '\s+')[0] } else { '' }
$actual = (Get-FileHash $exePath -Algorithm SHA256).Hash
if ($actual -ne $expected) {
  Remove-Item $exePath -Force
  throw "SHA-256 of $($exe.name) does not match SHA256SUMS; the file was deleted. Try again or report it at https://github.com/$repo/issues"
}
Write-Host "SHA-256 OK: $actual"

Write-Host 'Starting the installer...'
Start-Process $exePath -Wait
Write-Host "Done. Open Ghost Bot from the Start menu. The installer stays in $dir"
