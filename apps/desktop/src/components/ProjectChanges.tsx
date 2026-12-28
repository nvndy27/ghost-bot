import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { readWorktrees } from '../workspace/projectRegistryEvents.ts'

type Changed = { path: string; change?: 'added' | 'modified' | 'deleted' | undefined }
const SHOWN = 5
const LETTER = { added: 'A', modified: 'M', deleted: 'D' } as const

/** How many files have uncommitted changes, then the first ones: the kind of change, the name, and its folder under it. */
export function ChangedFiles({ files, clean = false, onOpen }: { files: Changed[]; clean?: boolean; onOpen?: ((path?: string) => void) | undefined }) {
  if (!files.length) return clean ? <p className="gb-list-row gb-list-row--sm"><Check size={15} aria-hidden="true" /><span className="gb-grow">No uncommitted changes</span></p> : null
  return <>
    <h2>Changed<span>{files.length}</span></h2>
    <ul className="gb-changed-files" aria-label="Changed files">
      {files.slice(0, SHOWN).map(({ path, change = 'modified' }) => {
        const at = path.lastIndexOf('/'), name = path.slice(at + 1), folder = at > 0 ? path.slice(0, at) : ''
        return <li key={path}><button type="button" disabled={!onOpen} onClick={() => onOpen?.(path)} className="gb-changed-row" data-change={change}
          aria-label={`${name}, ${change}${folder ? `, in ${folder}` : ''}`} title={`${path}\n${change[0]!.toUpperCase()}${change.slice(1)}. Show its changes`}>
          <b aria-hidden="true">{LETTER[change]}</b><span>{name}</span>{folder && <small>{folder}</small>}</button></li>
      })}
      {files.length > SHOWN && <li><button type="button" className="gb-list-row gb-list-row--sm" disabled={!onOpen} onClick={() => onOpen?.()}><span className="gb-grow">{files.length - SHOWN} more in Changes</span></button></li>}
    </ul>
  </>
}

/** The files with uncommitted changes in the bot's project, so they stay in view while chatting. */
export function ProjectChanges({ projectId, clean = false, refresh, onOpen, onRead }: { projectId: string; clean?: boolean; refresh: number; onRead: () => void; onOpen?: ((path?: string) => void) | undefined }) {
  const [read, setRead] = useState<{ projectId: string; files: Changed[] }>()
  useEffect(() => {
    const bridge = window.ghostBot
    const inspect = bridge?.inspectProjectGitWrite
    if (!bridge || !inspect) return
    const controller = new AbortController()
    void readWorktrees(() => bridge.listProjectWorktrees(projectId), controller.signal).then(async inventory => {
      if (inventory.kind !== 'git') return
      const result = await readWorktrees(() => inspect({ projectId, worktreeId: inventory.worktreeId }), controller.signal)
      if (result.kind === 'ready' && !controller.signal.aborted) setRead({ projectId, files: result.files })
    }).catch(() => {}).then(() => { if (!controller.signal.aborted) onRead() })
    return () => controller.abort()
  }, [projectId, refresh, onRead])
  return read?.projectId === projectId ? <ChangedFiles files={read.files} clean={clean} onOpen={onOpen} /> : null
}
