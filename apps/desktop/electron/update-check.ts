const REPO = 'https://github.com/nvndy27/ghost-bot/'
export const RELEASES_API = 'https://api.github.com/repos/nvndy27/ghost-bot/releases?per_page=10'

export type AvailableUpdate = { version: string; url: string }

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
    const setup = platform === 'win32' && Array.isArray(release.assets)
      ? release.assets.find((asset) => typeof asset?.name === 'string' && asset.name.endsWith('-x64-Setup.exe'))
      : undefined
    // The URL is opened by the system, so anything outside this repository is refused.
    const url = [setup?.browser_download_url, release.html_url]
      .find((value): value is string => typeof value === 'string' && value.startsWith(`${REPO}releases/`))
    if (!url) continue
    best = version
    found = { version: version.join('.'), url }
  }
  return found
}
