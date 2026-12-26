import { useEffect, useState } from 'react'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'

type Status = { branch: string; changed: number }
// Several rows (one per terminal) can ask about one project at once: one Git read answers them for a minute.
const cache = new Map<string, Promise<Status | null>>()
function read(projectId: string): Promise<Status | null> {
  const bridge = window.ghostBot
  if (!bridge) return Promise.resolve(null)
  const kept = cache.get(projectId)
  if (kept) return kept
  const signal = new AbortController().signal
  const next = retryInspection(() => bridge.listProjectWorktrees(projectId), signal).then(async inventory => {
    if (inventory.kind !== 'git') return null
    const result = await retryInspection(() => bridge.inspectProjectGit({ projectId, worktreeId: inventory.worktreeId, operationId: crypto.randomUUID() }), signal)
    return result.kind === 'status' ? { branch: result.branch ?? 'Detached HEAD', changed: result.staged + result.unstaged + result.untracked - (result.both ?? 0) } : null
  }).catch(() => null)
  cache.set(projectId, next)
  setTimeout(() => { if (cache.get(projectId) === next) cache.delete(projectId) }, 60_000)
  return next
}

/** Branch and uncommitted-file count of a project; undefined for a non-Git folder or while it is read. A new `refresh` reads again. */
export function useProjectStatus(projectId: string | null | undefined, refresh = 0) {
  const [status, setStatus] = useState<{ projectId: string; value: Status | null }>()
  useEffect(() => {
    if (!projectId) return
    let active = true
    if (refresh) cache.delete(projectId)
    void read(projectId).then(value => { if (active) setStatus({ projectId, value }) })
    return () => { active = false }
  }, [projectId, refresh])
  return status && status.projectId === projectId ? status.value ?? undefined : undefined
}
