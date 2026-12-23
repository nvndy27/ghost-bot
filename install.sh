#!/usr/bin/env bash
# Installs or updates Ghost Bot on Linux x86_64:
#   curl -fsSL https://raw.githubusercontent.com/nvndy27/ghost-bot/main/install.sh | bash
# Everything is inside main(), so a cut-off download runs nothing.
set -euo pipefail

main() {
  [ "$(uname -s)" = Linux ] && [ "$(uname -m)" = x86_64 ] || { echo 'This script supports Linux x86_64 only.' >&2; exit 1; }

  local downloads='https://github.com/nvndy27/ghost-bot/releases/download'
  local app="$HOME/.local/bin/ghost-bot"
  local data="${XDG_DATA_HOME:-$HOME/.local/share}"
  local url tag name version expected=''

  # The newest release with an AppImage. Every release so far is a pre-release, so not /latest.
  url=$(curl -fsSL 'https://api.github.com/repos/nvndy27/ghost-bot/releases?per_page=10' |
    grep -o "$downloads/[^\"]*x86_64\.AppImage" | sed -n 1p) || true
  [ -n "$url" ] || { echo 'No Linux release of Ghost Bot was found.' >&2; exit 1; }
  name=${url##*/}
  tag=${url%/*}; tag=${tag##*/}
  version=${tag#v}

  if [ -f "$app" ] && [ "$(cat "$data/ghost-bot/installed-version" 2>/dev/null)" = "$version" ]; then
    echo "Ghost Bot $version is already installed."
    return
  fi

  # Not local: the trap runs after main has returned.
  folder=$(mktemp -d)
  trap 'rm -rf "$folder"' EXIT
  echo "Downloading Ghost Bot $version..."
  curl -fL --progress-bar -o "$folder/$name" "$url"

  local sums
  for sums in SHA256SUMS SHA256SUMS-other; do
    expected=$(curl -fsSL "$downloads/$tag/$sums" 2>/dev/null | awk -v n="$name" '$2 == n || $2 == "*" n { print $1 }') || true
    [ -n "$expected" ] && break
  done
  [ -n "$expected" ] || { echo "No checksum is published for $name. Nothing was installed." >&2; exit 1; }
  echo "$expected  $folder/$name" | sha256sum -c --status ||
    { echo 'The download does not match its checksum. Nothing was installed.' >&2; exit 1; }

  mkdir -p "$(dirname "$app")" "$data/ghost-bot" "$data/applications"
  chmod +x "$folder/$name"
  mv -f "$folder/$name" "$app"
  echo "$version" > "$data/ghost-bot/installed-version"
  printf '[Desktop Entry]\nType=Application\nName=Ghost Bot\nExec="%s"\nTerminal=false\nCategories=Development;\n' "$app" \
    > "$data/applications/ghost-bot.desktop"
  echo "Ghost Bot $version is installed: $app"
  echo 'Restart Ghost Bot if it is open.'
}

main
