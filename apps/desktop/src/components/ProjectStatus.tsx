import { useEffect, useState } from 'react'
import { GitBranch } from 'lucide-react'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'

/** Branch and uncommitted-file count of the bot's project; renders nothing for a non-Git folder. */
export function ProjectStatus({ projectId, onOpen }: { projectId: string; onOpen?: () => void }) {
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
  return <p className="gb-project-status"><GitBranch size={12} aria-hidden="true" /> {status.branch}
    {status.changed && onOpen ? <button type="button" onClick={onOpen} title="Review in Git">{status.changed} changed</button>
      : <span>{status.changed ? `${status.changed} changed` : 'clean'}</span>}</p>
}
