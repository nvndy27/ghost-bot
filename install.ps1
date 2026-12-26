# Installs or updates Ghost Bot on Windows:
#   irm https://raw.githubusercontent.com/nvndy27/ghost-bot/main/install.ps1 | iex
# A script block, never `exit`: under iex that would close the person's shell.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # the progress bar makes Windows PowerShell downloads very slow
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  # The newest release with a Windows installer. Every release so far is a pre-release, so not /latest.
  $release = Invoke-RestMethod 'https://api.github.com/repos/nvndy27/ghost-bot/releases?per_page=10' |
    ForEach-Object { $_ } |
    Where-Object { -not $_.draft -and ($_.assets.name -like '*-x64-Setup.exe') } |
    Select-Object -First 1
  if (-not $release) { throw 'No Windows release of Ghost Bot was found.' }
  $version = $release.tag_name.TrimStart('v')
  $setup = $release.assets | Where-Object { $_.name -like '*-x64-Setup.exe' } | Select-Object -First 1

  $installed = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object { $_.DisplayName -like 'Ghost Bot*' } | Select-Object -ExpandProperty DisplayVersion -First 1
  if ($installed -eq $version) { Write-Host "Ghost Bot $version is already installed."; return }
  if (Get-Process -Name GhostBot -ErrorAction SilentlyContinue) { throw 'Close Ghost Bot, then run this command again.' }

  $folder = Join-Path ([IO.Path]::GetTempPath()) ('ghost-bot-' + [guid]::NewGuid())
  New-Item -ItemType Directory $folder | Out-Null
  try {
    $file = Join-Path $folder $setup.name
    Write-Host "Downloading Ghost Bot $version..."
    Invoke-WebRequest $setup.browser_download_url -OutFile $file -UseBasicParsing

    $expected = $null
    foreach ($sums in $release.assets | Where-Object { $_.name -like 'SHA256SUMS*' }) {
      $sumsFile = Join-Path $folder $sums.name
      Invoke-WebRequest $sums.browser_download_url -OutFile $sumsFile -UseBasicParsing
      foreach ($line in Get-Content $sumsFile) {
        $hash, $name = $line -split '\s+', 2
        if ($name -and $name.TrimStart('*') -eq $setup.name) { $expected = $hash }
      }
    }
    if (-not $expected) { throw "No checksum is published for $($setup.name). Nothing was installed." }
    if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $expected) { throw 'The download does not match its checksum. Nothing was installed.' }

    Write-Host 'Installing...'
    $code = (Start-Process $file -ArgumentList '/S' -Wait -PassThru).ExitCode
    if ($code -ne 0) { throw "The installer stopped with code $code." }
    Write-Host "Ghost Bot $version is installed. Open it from the Start menu."
  } finally {
    Remove-Item -Recurse -Force $folder -ErrorAction SilentlyContinue
  }
}
