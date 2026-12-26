import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const REPO = 'https://github.com/nvndy27/ghost-bot/'
export const RELEASES_API = 'https://api.github.com/repos/nvndy27/ghost-bot/releases?per_page=10'

/** `url` is the installer the app can install itself, or the release page; `page` is always the release page. */
export type AvailableUpdate = { version: string; url: string; page: string }

const INSTALLERS: Record<string, string> = { win32: '-x64-Setup.exe', linux: '.x86_64.rpm' }

type Release = {
  tag_name?: unknown; draft?: unknown; html_url?: unknown
  assets?: Array<{ name?: unknown; browser_download_url?: unknown }>
}

function parts(version: string): number[] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)
  return match ? match.slice(1).map(Number) : undefined
}

function newer(a: number[], b: number[]): boolean {
  const at = a.findIndex((value, index) => value !== b[index])
  return at >= 0 && a[at]! > b[at]!
}

/** The newest release above `current`. Pre-releases count: every release so far is one. */
export function pickUpdate(releases: unknown, current: string, platform: string): AvailableUpdate | null {
  let best = parts(current)
  if (!best || !Array.isArray(releases)) return null
  let found: AvailableUpdate | null = null
  for (const release of releases as Release[]) {
    const version = typeof release?.tag_name === 'string' ? parts(release.tag_name) : undefined
    if (!version || release.draft || !newer(version, best)) continue
    const suffix = INSTALLERS[platform]
    const setup = suffix && Array.isArray(release.assets)
      ? release.assets.find((asset) => typeof asset?.name === 'string' && asset.name.endsWith(suffix))
      : undefined
    // The URL is opened by the system, so anything outside this repository is refused.
    const inRepo = (value: unknown): value is string => typeof value === 'string' && value.startsWith(`${REPO}releases/`)
    const page = inRepo(release.html_url) ? release.html_url : undefined
    if (!page) continue
    best = version
    found = { version: version.join('.'), url: inRepo(setup?.browser_download_url) ? setup.browser_download_url : page, page }
  }
  return found
}

const read = (file: string) => { try { return readFileSync(file, 'utf8') } catch { return '' } }

/** The installed Windows app and the Fedora RPM replace themselves; the portable exe, the AppImage and dev builds do not. */
export function canSelfUpdate(platform: string, resources: string, env: NodeJS.ProcessEnv): boolean {
  if (platform === 'win32') return !env.PORTABLE_EXECUTABLE_DIR
  // electron-updater picks its RPM updater from this file, written by scripts/build-rpm.mjs.
  return platform === 'linux' && read(join(resources, 'package-type')).trim() === 'rpm'
}

/** Where electron-updater keeps the downloaded installer, as it computes it from app-update.yml. */
export function updaterPendingDir(platform: string, resources: string, env: NodeJS.ProcessEnv, home: string): string | null {
  // electron-builder writes '@ghost-botdesktop-updater' for Windows (the package is scoped) and the RPM build a plain name.
  const name = /^updaterCacheDirName:\s*['"]?([\w@.-]+)['"]?\s*$/m.exec(read(join(resources, 'app-update.yml')))?.[1]
  // Only a plain folder name: this path is deleted.
  if (!name || name.startsWith('.')) return null
  const base = platform === 'win32' ? env.LOCALAPPDATA || join(home, 'AppData', 'Local') : env.XDG_CACHE_HOME || join(home, '.cache')
  return join(base, name, 'pending')
}
