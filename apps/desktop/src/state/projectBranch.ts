import { projectsChanged, readWorktrees } from '../workspace/projectRegistryEvents.ts'

// Several rows (one per terminal) can ask about one project at once: one read answers them for a minute.
const cache = new Map<string, Promise<string | null>>()
// A change to the projects, such as a branch switched in a terminal, makes every kept answer old. The first row that hears
// of it drops them; the others then share the new read.
const changes = new WeakSet<Event>()
export function forgetBranches(change: Event): void { if (!changes.has(change)) { changes.add(change); cache.clear() } }
export { projectsChanged }

/** The branch a project's folder is on; null without Git. From the worktree list alone: reading every changed file as well took
 *  longer than the app allows in a large repository, and then no branch showed at all. A failure is not kept. */
export function readBranch(projectId: string): Promise<string | null> {
  const bridge = window.ghostBot
  if (!bridge) return Promise.resolve(null)
  const kept = cache.get(projectId)
  if (kept) return kept
  const next = readWorktrees(() => bridge.listProjectWorktrees(projectId), new AbortController().signal).then(inventory => {
    if (inventory.kind !== 'git') return null
    const entry = inventory.worktrees.find(item => item.worktreeId === inventory.worktreeId)
    return entry && !entry.detached && entry.branch ? entry.branch : 'Detached HEAD'
  }).catch(() => { if (cache.get(projectId) === next) cache.delete(projectId); return null })
  cache.set(projectId, next)
  const timer: unknown = setTimeout(() => { if (cache.get(projectId) === next) cache.delete(projectId) }, 60_000)
  if (timer && typeof timer === 'object' && 'unref' in timer) (timer as { unref(): void }).unref() // Node, in tests
  return next
}
export const forgetBranch = (projectId: string): void => { cache.delete(projectId) }
