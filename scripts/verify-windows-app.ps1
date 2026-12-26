param([Parameter(Mandatory = $true)][string]$Installer, [string]$Screenshots, [switch]$VerifyUpgrade, [string]$UpgradeEvidence)
$ErrorActionPreference = 'Stop'
$resolved = (Resolve-Path -LiteralPath $Installer).Path
if ($VerifyUpgrade) {
    # Refuse accidental local execution before installation or registry changes.
    if ($env:CI -ne 'true' -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
        throw 'Installed upgrade acceptance is restricted to a disposable GitHub-hosted Windows runner'
    }
    $actualAppData = [Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)
    if (-not $actualAppData -or -not $env:APPDATA) { throw 'Missing canonical AppData' }
    $actualPath = (Resolve-Path -LiteralPath $actualAppData).Path
    $envPath = (Resolve-Path -LiteralPath $env:APPDATA).Path
    if ($actualPath -ine $envPath -or $actualPath -notmatch '^[a-z]:\\') { throw 'Refuse unexpected AppData path' }
    if (Test-Path -LiteralPath (Join-Path $actualPath 'ghost-bot-v02-dev')) { throw 'Refuse pre-existing Ghost Bot profile before installation' }
    if (-not $Screenshots -or -not $UpgradeEvidence) { throw 'Upgrade acceptance requires screenshot and evidence output paths' }
    $version = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../apps/desktop/package.json') | ConvertFrom-Json).version
    if ((Split-Path -Leaf $resolved) -ne "GhostBot-Windows-$version-x64-Setup.exe") { throw "Expected exact $version installer" }
    $installerSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $resolved).Hash.ToLowerInvariant()
}
$root = Join-Path ([System.IO.Path]::GetTempPath()) ('ghost-windows-alpha-' + [guid]::NewGuid())
$destination = Join-Path $root 'install'
$temp = Join-Path $root 'profile-temporary'
New-Item -ItemType Directory -Path $temp -Force | Out-Null
$previousTemp = $env:TEMP
$previousTmp = $env:TMP
$previousSmoke = $env:GHOST_BOT_SMOKE_EXIT
try {
    # /D must be last and unquoted under NSIS's command line contract.
    $setup = Start-Process -FilePath $resolved -ArgumentList @('/S', ('/D=' + $destination)) -PassThru
    if (-not $setup.WaitForExit(90000)) { Stop-Process -Id $setup.Id -Force; throw 'NSIS installation timed out' }
    if ($setup.ExitCode -ne 0) { throw ('NSIS installation failed: ' + $setup.ExitCode) }
    $exe = Join-Path $destination 'GhostBot.exe'
    if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Missing installed GhostBot.exe' }
    if (-not (Test-Path -LiteralPath (Join-Path $destination 'resources/daemon/daemon.mjs') -PathType Leaf)) { throw 'Missing installed daemon' }
    if (-not (Test-Path -LiteralPath (Join-Path $destination 'resources/native-pty/supervisor.cjs') -PathType Leaf)) { throw 'Missing installed terminal' }
    if (Test-Path -LiteralPath (Join-Path $destination 'resources/native-pty/launch')) { throw 'Linux terminal files must not be in the Windows installer' }
    # Main makes a unique, owned fixture profile within this temporary root. The
    # installed executable does not use the test user's appData during this smoke.
    $env:TEMP = $temp
    $env:TMP = $temp
    $env:GHOST_BOT_SMOKE_EXIT = '1'
    $run = Start-Process -FilePath $exe -WorkingDirectory $destination -PassThru
    if (-not $run.WaitForExit(60000)) { Stop-Process -Id $run.Id -Force; throw 'Installed Ghost Bot smoke timed out' }
    if ($run.ExitCode -ne 0) { throw ('Installed Ghost Bot smoke failed: ' + $run.ExitCode) }
    $ownedChildren = Get-CimInstance Win32_Process -Filter "Name='GhostBot.exe'" | Where-Object { $_.ExecutablePath -eq $exe }
    if ($ownedChildren) { throw 'Installed Ghost Bot left an owned process alive' }
    Write-Output 'WINDOWS_INSTALL_AND_STARTUP_SMOKE_PASSED'
    if ($Screenshots) {
        $env:TEMP = $previousTemp
        $env:TMP = $previousTmp
        $env:GHOST_BOT_SMOKE_EXIT = $previousSmoke
        if ($VerifyUpgrade) {
            New-Item -ItemType Directory -Path $UpgradeEvidence -Force | Out-Null
            node scripts/verify-installed-upgrade.mjs $exe (Join-Path $UpgradeEvidence 'upgrade-0257.json') $resolved $installerSha256
            if ($LASTEXITCODE -ne 0) { throw 'Installed upgrade check failed' }
            if ((Get-FileHash -Algorithm SHA256 -LiteralPath $resolved).Hash.ToLowerInvariant() -ne $installerSha256) { throw 'Tested installer changed' }
        }
        node scripts/verify-windows-app.mjs $exe $Screenshots
        if ($LASTEXITCODE -ne 0) { throw 'Installed Ghost Bot app check failed' }
    }
} finally {
    $env:TEMP = $previousTemp
    $env:TMP = $previousTmp
    $env:GHOST_BOT_SMOKE_EXIT = $previousSmoke
    # Match only the exact temporary installed executable, never a user's app.
    $owned = Get-CimInstance Win32_Process -Filter "Name='GhostBot.exe'" | Where-Object { $_.ExecutablePath -eq (Join-Path $destination 'GhostBot.exe') }
    foreach ($proc in $owned) { Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
