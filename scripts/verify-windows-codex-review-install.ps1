param([Parameter(Mandatory = $true)][string]$Installer)
$ErrorActionPreference = 'Stop'
if ($env:CI -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Use a disposable hosted Windows runner' }
$installer = (Resolve-Path -LiteralPath $Installer).Path
$root = Join-Path ([System.IO.Path]::GetTempPath()) ('ghost-win-codex-review-' + [guid]::NewGuid())
$destination = Join-Path $root 'install'
$exe = Join-Path $destination 'GhostBotCodexReview.exe'
New-Item -ItemType Directory -Path $root -Force | Out-Null
try {
    $setup = Start-Process -FilePath $installer -ArgumentList @('/S', ('/D=' + $destination)) -PassThru
    if (-not $setup.WaitForExit(120000)) { Stop-Process -Id $setup.Id -Force; throw 'Review installer timed out' }
    if ($setup.ExitCode -ne 0) { throw "Review installer exit code: $($setup.ExitCode)" }
    foreach ($path in @($exe,(Join-Path $destination 'resources/windows-codex/edition.txt'),(Join-Path $destination 'resources/daemon/daemon.mjs'))) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Review installer is missing required content' }
    }
    $codex = Join-Path $destination 'resources/windows-codex/codex.exe'
    $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $codex).Hash.ToLowerInvariant()
    if ($digest -ne '3f42b12274b353ecb3ec555e6c8d0a43f6c6cb29c3a546179bc12dee4855deb6') { throw 'Installed Codex binary does not match the reviewed binary' }
    if (Test-Path -LiteralPath (Join-Path $destination 'resources/native-pty')) { throw 'Unexpected PTY in Windows package' }
    node ./scripts/verify-windows-codex-review-install.mjs $exe
    if ($LASTEXITCODE -ne 0) { throw 'Installed review app check failed' }
    $owned = Get-CimInstance Win32_Process -Filter "Name='GhostBotCodexReview.exe'" | Where-Object { $_.ExecutablePath -eq $exe }
    if ($owned) { throw 'Installed app left an owned process alive' }
    $setupDigest = (Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash.ToLowerInvariant()
    Write-Output "WINDOWS_CODEX_REVIEW_INSTALL_PASSED $setupDigest"
} finally {
    $owned = Get-CimInstance Win32_Process -Filter "Name='GhostBotCodexReview.exe'" | Where-Object { $_.ExecutablePath -eq $exe }
    foreach ($proc in $owned) { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
