import { useEffect, useState } from 'react'
import { FileDiff } from 'lucide-react'
import { retryInspection } from '../workspace/projectRegistryEvents.ts'

/** The files with uncommitted changes in the bot's project, so they stay in view while chatting. */
export function ProjectChanges({ projectId, refresh, onOpen, onRead }: { projectId: string; refresh: number; onRead: () => void; onOpen?: ((path?: string) => void) | undefined }) {
  const [files, setFiles] = useState<{ projectId: string; paths: string[] }>()
  useEffect(() => {
    const bridge = window.ghostBot
    const inspect = bridge?.inspectProjectGitWrite
    if (!bridge || !inspect) return
    const controller = new AbortController()
    void retryInspection(() => bridge.listProjectWorktrees(projectId), controller.signal).then(async inventory => {
      if (inventory.kind !== 'git') return
      const result = await retryInspection(() => inspect({ projectId, worktreeId: inventory.worktreeId }), controller.signal)
      if (result.kind === 'ready' && !controller.signal.aborted) setFiles({ projectId, paths: result.files.map(file => file.path) })
    }).catch(() => {}).then(() => { if (!controller.signal.aborted) onRead() })
    return () => controller.abort()
  }, [projectId, refresh, onRead])
  if (files?.projectId !== projectId || !files.paths.length) return null
  return <ul className="gb-changed-files" aria-label="Changed files">
    {files.paths.slice(0, 8).map(path => <li key={path}><button type="button" disabled={!onOpen} onClick={() => onOpen?.(path)} className="gb-list-row gb-list-row--sm" title={`${path}\nShow its changes`}>
      <FileDiff size={15} aria-hidden="true" /><span className="gb-grow">{path}</span></button></li>)}
    {files.paths.length > 8 && <li><button type="button" className="gb-list-row gb-list-row--sm" disabled={!onOpen} onClick={() => onOpen?.()}><span className="gb-grow">+{files.paths.length - 8} more</span></button></li>}
  </ul>
}
