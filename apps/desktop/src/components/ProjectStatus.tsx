import { useEffect, useState } from 'react'
import { GitBranch } from 'lucide-react'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'

/** Branch and uncommitted-file count of the bot's project; renders nothing for a non-Git folder. */
export function ProjectStatus({ projectId, onOpen }: { projectId: string; onOpen?: (() => void) | undefined }) {
  const [status, setStatus] = useState<{ projectId: string; branch: string; changed: number }>()
  useEffect(() => {
    const bridge = window.ghostBot
    if (!bridge) return
    const controller = new AbortController()
    void retryInspection(() => bridge.listProjectWorktrees(projectId), controller.signal).then(async inventory => {
      if (inventory.kind !== 'git') return
      const result = await retryInspection(() => bridge.inspectProjectGit(
        { projectId, worktreeId: inventory.worktreeId, operationId: crypto.randomUUID() }), controller.signal)
      if (result.kind === 'status' && !controller.signal.aborted) setStatus({ projectId,
        branch: result.branch ?? 'Detached HEAD', changed: result.staged + result.unstaged + result.untracked - (result.both ?? 0) })
    }).catch(() => {})
    return () => controller.abort()
  }, [projectId])
  if (status?.projectId !== projectId) return null
  return <button type="button" className="gb-list-row gb-list-row--sm" title={`Branch ${status.branch}\nReview its changes`} disabled={!onOpen} onClick={onOpen}>
    <GitBranch size={15} aria-hidden="true" /><span className="gb-grow">{status.branch}</span><small>{status.changed ? `${status.changed} changed` : 'clean'}</small></button>
}
