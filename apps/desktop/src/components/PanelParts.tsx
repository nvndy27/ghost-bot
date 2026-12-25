import { useCallback, useState } from 'react'
import { ArrowRight, Check, CircleAlert, Clock, FolderOpen } from 'lucide-react'
import { elapsed } from '../state/userText.ts'
import { TerminalProjectSelectedEvent } from '../workspace/projectRegistryEvents.ts'
import type { PanelMode, PanelTerminal } from '../workspace/panelCell.ts'
import { questionLine } from '../workspace/terminalAgent.ts'
import { requestWorkspace } from '../workspace/workspaceEvents.ts'
import { ProjectChanges } from './ProjectChanges.tsx'
import { PullRequests } from './PullRequests.tsx'
import { ProjectStatus } from './ProjectStatus.tsx'

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/** When the last piece of work ended and how long it took. */
export function WorkTimes({ since, ended }: { since?: number | undefined; ended?: number | undefined }) {
  const took = since && elapsed(new Date(since).toISOString(), ended ?? Date.now())
  if (!since || (!ended && !took)) return null
  return <p className="gb-panel-meta">
    {ended && <span title="Finished"><Check size={13} aria-hidden="true" />{clock(ended)}</span>}
    {took && <span title={ended ? 'Time it took' : 'Working for'}><Clock size={13} aria-hidden="true" />{took}</span>}
  </p>
}

/** Shows a terminal: from the chat that means Split. */
function goTo(terminal: PanelTerminal, mode: PanelMode) {
  if (terminal.projectId) window.dispatchEvent(new TerminalProjectSelectedEvent(terminal.projectId, terminal.id))
  if (mode === 'chat') requestWorkspace({ kind: 'inspector', tab: 'Changes' })
}

export function TerminalOverview({ terminal, mode }: { terminal: PanelTerminal; mode: PanelMode }) {
  const { question } = terminal
  const asks = question && questionLine(question)
  return <>
    <header className="gb-panel-title"><h1 title={terminal.title || terminal.label}>{terminal.title || terminal.label}</h1>
      <WorkTimes since={terminal.since} ended={terminal.ended} /></header>
    {terminal.state === 'needs you' && asks && <button type="button" className="gb-panel-waiting" title="Go to terminal" aria-label={`Go to terminal: ${asks}`} onClick={() => goTo(terminal, mode)}>
      <CircleAlert size={16} aria-hidden="true" /><strong>{asks}</strong><ArrowRight size={16} aria-hidden="true" /></button>}
  </>
}

/** What changed in the pane's own folder; the branch only when that is not the chat's worktree. */
export function PanelProject({ projectId, otherWorktree, name, folder, refresh, reload = 0, onOpenGit, onOpenTerminal }: {
  projectId: string | null | undefined; otherWorktree: boolean; name?: string | undefined; folder?: string | undefined; refresh: number; reload?: number
  onOpenGit?: ((path?: string) => void) | undefined; onOpenTerminal?: (() => void) | undefined
}) {
  // Pull requests are read after the changed files, never at their cost. A press of Refresh makes a new `onRead`, so both are read again.
  const [turn, setTurn] = useState<{ projectId: string; reload: number }>()
  const onRead = useCallback(() => { if (projectId) setTurn({ projectId, reload }) }, [projectId, reload])
  return <section className="gb-panel-rows" aria-label="Project">
    {name && onOpenTerminal && <button type="button" className="gb-list-row gb-list-row--sm" aria-label="Open in Ghost Terminal" title={`${folder ?? name}\nOpen in Ghost Terminal`} onClick={onOpenTerminal}>
      <FolderOpen size={15} aria-hidden="true" /><span className="gb-grow">{name}</span></button>}
    {projectId && otherWorktree && <ProjectStatus projectId={projectId} onOpen={onOpenGit && (() => onOpenGit())} />}
    {projectId && <ProjectChanges projectId={projectId} refresh={refresh} onOpen={onOpenGit} onRead={onRead} />}
    {projectId && <PullRequests projectId={projectId} turn={turn} />}
  </section>
}
