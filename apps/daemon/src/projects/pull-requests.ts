import { PullRequestList } from '@ghost-bot/shared-types/project-registry'
import { z } from 'zod'
import { cleanGitText } from './git.ts'
import { githubToken, normalizeRemote, signedInHome } from './git-push.ts'

const SHOWN = 8
const KEEP_MS = 60_000
const TIMEOUT_MS = 8000
const MAX_BYTES = 4 * 1024 * 1024
const answer = z.array(z.object({ number: z.number().int().positive(), title: z.string() }))

type Repository = { owner: string; repo: string }
type Sources = { fetch: typeof fetch; token: (signal: AbortSignal) => Promise<string | undefined>; now: () => number }

const signIn = async (signal: AbortSignal) => {
  const home = await signedInHome()
  return home && await githubToken(home, signal)
}

/** Owner and name for an `origin` on github.com, over HTTPS or SSH; null for any other address. */
export function githubRepository(address: string): Repository | null {
  try {
    const url = normalizeRemote(address.replace(/^(?:ssh:\/\/git@github\.com\/|git@github\.com:)/, 'https://github.com/'))
    const [owner, repo] = url.slice('https://github.com/'.length, -'.git'.length).split('/')
    return { owner: owner!, repo: repo! }
  } catch { return null }
}

async function limitedText(response: Response) {
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of response.body ?? []) {
    length += chunk.length
    if (length > MAX_BYTES) throw new Error('Too much data')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Reads the open pull requests of a GitHub repository. Anything that goes wrong gives null, never an error text. */
export class PullRequests {
  private readonly kept = new Map<string, { at: number; list: Promise<PullRequestList | null> }>()
  private readonly sources: Sources

  constructor(sources: Partial<Sources> = {}) {
    this.sources = { fetch, token: signIn, now: () => performance.now(), ...sources }
  }

  open(repository: Repository, refresh = false) {
    const key = `${repository.owner}/${repository.repo}`.toLowerCase()
    const now = this.sources.now()
    for (const [name, { at }] of this.kept) if (now - at >= KEEP_MS) this.kept.delete(name)
    const known = this.kept.get(key)
    if (known && !refresh) return known.list
    // Its own time limit, not the caller's: others may wait for the same answer.
    const list = this.read(repository, AbortSignal.timeout(TIMEOUT_MS)).catch(() => null)
    this.kept.set(key, { at: now, list })
    return list
  }

  private async read({ owner, repo }: Repository, signal: AbortSignal) {
    const token = await this.sources.token(signal)
    if (!token) return null
    const response = await this.sources.fetch(`https://api.github.com/repos/${owner}/${repo}/pulls?state=open&per_page=${SHOWN + 1}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ghost-bot', Authorization: `Bearer ${token}` },
      redirect: 'error', signal,
    })
    if (!response.ok) return null
    const open = answer.parse(JSON.parse(await limitedText(response)))
    return PullRequestList.parse({
      owner, repo, more: open.length > SHOWN,
      items: open.slice(0, SHOWN).map(({ number, title }) => ({ number, title: cleanGitText(title, 256).trim() || 'Untitled' })),
    })
  }
}
