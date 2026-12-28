import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronRight, Circle, CircleAlert, Clock, Columns2, Ellipsis, Folder, Loader2, Plus, TriangleAlert, X } from 'lucide-react'
import { elapsed } from '../state/userText.ts'
import { TerminalProjectSelectedEvent } from '../workspace/projectRegistryEvents.ts'
import { pickCell, projectNames, repoOf, type PanelMode, type PanelTerminal } from '../workspace/panelCell.ts'
import { questionLine } from '../workspace/terminalAgent.ts'
import { requestWorkspace } from '../workspace/workspaceEvents.ts'
import { ProjectChanges } from './ProjectChanges.tsx'
import { PullRequests } from './PullRequests.tsx'
import { useProjectBranch } from './ProjectStatus.tsx'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { TerminalMark } from './TerminalMark.tsx'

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

/** Under a minute in seconds, then minutes, then hours and minutes. */
function quietFor(ms: number): string {
  const s = Math.floor(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60)
  return s < 60 ? `${s}s` : h ? `${h}h ${m % 60}m` : `${m}m`
}
/** A terminal's state in words with its icon, never colour alone. Without a known start, no number. */
export function TerminalState({ terminal, long = false }: { terminal: PanelTerminal; long?: boolean }) {
  const { state, since, ended } = terminal
  const took = state === 'working' ? since && elapsed(new Date(since).toISOString(), Date.now()) : ended && quietFor(Date.now() - ended)
  const word = state === 'needs you' ? 'Needs you' : [state === 'working' ? 'Working' : 'Idle', took && long ? 'for' : '', took].filter(Boolean).join(' ')
  return <span className="gb-term-state" data-state={state}>
    {state === 'needs you' ? <TriangleAlert size={14} aria-hidden="true" /> : state === 'working' ? <Loader2 size={14} className="gb-spin" aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
    {word}</span>
}

/** Picks a terminal: in the chat it shows in the panel; in Split the centre goes to it too. */
function openTerminal(terminal: PanelTerminal, mode: PanelMode) {
  pickCell(terminal.id)
  if (mode === 'split') requestWorkspace({ kind: 'terminal', id: terminal.id })
}

function TerminalRow({ terminal, mode }: { terminal: PanelTerminal; mode: PanelMode }) {
  const branch = useProjectBranch(terminal.state === 'needs you' ? undefined : terminal.projectId)
  const asks = terminal.state === 'needs you' && terminal.question ? questionLine(terminal.question) : undefined
  const name = terminal.name ?? (terminal.title || terminal.label)
  const where = asks ?? [terminal.place, branch].filter(Boolean).join(', ')
  return <button type="button" className="gb-term-row" data-state={terminal.state} title={name === terminal.label ? name : `${name}\n${terminal.label}`}
    onClick={() => openTerminal(terminal, mode)}>
    <TerminalMark agent={terminal.agent} /><span className="gb-term-row-name">{name}</span><TerminalState terminal={terminal} />
    {where && <small>{where}</small>}
  </button>
}

const SHOWN = 6
/** The terminals of `home`, two lines each: those that need the person stay in the first six. The other projects' are one row
 *  that opens, except a terminal that needs the person: it is listed wherever it is. */
export function TerminalRows({ title, terminals: every, home, mode, onNew }: { title: string; terminals: PanelTerminal[]; home?: string | null | undefined; mode: PanelMode; onNew?: (() => void) | undefined }) {
  const [all, setAll] = useState(false)
  const [others, setOthers] = useState(false)
  const repo = repoOf(home)
  const away = repo ? every.filter(item => item.state !== 'needs you' && repoOf(item.projectId) !== repo) : []
  const terminals = every.filter(item => !away.includes(item))
  const shown = all ? terminals : terminals.slice(0, SHOWN)
  return <section className="gb-panel-rows gb-term-rows" aria-label={title}>
    <h2>{title}{terminals.length > 0 && <span>{terminals.length}</span>}
      {terminals.length > 0 && onNew && <IconButton className="gb-term-new" label="New terminal" onClick={onNew}><Plus size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>}</h2>
    {!terminals.length && onNew && <button type="button" className="gb-list-row gb-list-row--sm" onClick={onNew}><Plus size={15} aria-hidden="true" /><span className="gb-grow">New terminal</span></button>}
    {shown.map(terminal => <TerminalRow key={terminal.id} terminal={terminal} mode={mode} />)}
    {shown.length < terminals.length && <button type="button" className="gb-list-row gb-list-row--sm" onClick={() => setAll(true)}>
      <span className="gb-grow">Show {terminals.length - shown.length} more</span></button>}
    {away.length > 0 && <button type="button" className="gb-list-row gb-list-row--sm gb-term-away" aria-expanded={others} onClick={() => setOthers(!others)}>
      <ChevronRight size={14} aria-hidden="true" /><span className="gb-grow">Other projects</span><small>{away.length} terminal{away.length > 1 ? 's' : ''}</small></button>}
    {others && away.map(terminal => <TerminalRow key={terminal.id} terminal={terminal} mode={mode} />)}
  </section>
}

/** The chat's panel showing one running terminal, which can be typed in: the same pane Terminal has, moved here. */
export function ChatTerminal({ terminal }: { terminal: PanelTerminal }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const branch = useProjectBranch(terminal.projectId)
  useEffect(() => {
    if (!slot) return
    requestWorkspace({ kind: 'dock', slot, id: terminal.id })
    return () => requestWorkspace({ kind: 'dock', slot: null })
  }, [slot, terminal.id])
  const where = [terminal.place, branch].filter(Boolean).join(', ')
  return <>
    <div className="gb-chat-term-bar">
      <Folder size={14} aria-hidden="true" /><span className="gb-grow" title={where}>{where}</span>
      <IconButton label="Open beside the chat" onClick={() => requestWorkspace({ kind: 'terminal', id: terminal.id })}><Columns2 size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
      {/* The pane's own menu (TerminalPane.tsx) opens on a right-click of the terminal. */}
      <IconButton label="Terminal actions" onClick={event => {
        const box = event.currentTarget.getBoundingClientRect()
        slot?.querySelector('.wt-terminal')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left, clientY: box.bottom + 4 }))
      }}><Ellipsis size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
      <IconButton label="Back to the chat" onClick={() => pickCell(null)}><X size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
    </div>
    <div ref={setSlot} className="gb-chat-term-slot" />
  </>
}

export function TerminalOverview({ terminal, mode }: { terminal: PanelTerminal; mode: PanelMode }) {
  const { question } = terminal
  const asks = question && questionLine(question)
  const name = terminal.name ?? (terminal.title || terminal.label)
  return <>
    <header className="gb-panel-title"><h1 title={name}>{name}</h1>
      <p className="gb-panel-meta"><TerminalState terminal={terminal} long />{name !== terminal.label && <span className="gb-term-called" title="The name bots call it by">{terminal.label}</span>}</p></header>
    {terminal.state === 'needs you' && asks && <button type="button" className="gb-panel-waiting" title="Go to terminal" aria-label={`Go to terminal: ${asks}`} onClick={() => goTo(terminal, mode)}>
      <CircleAlert size={16} aria-hidden="true" /><strong>{asks}</strong><ArrowRight size={16} aria-hidden="true" /></button>}
  </>
}

/** The folder with its branch, what changed in it, then `children` and its pull requests. With `clean`, nothing changed is said too. */
export function PanelProject({ projectId, clean = false, name, folder, refresh, reload = 0, onOpenGit, onOpenTerminal, children }: {
  children?: ReactNode
  projectId: string | null | undefined; clean?: boolean; name?: string | undefined; folder?: string | undefined; refresh: number; reload?: number
  onOpenGit?: ((path?: string) => void) | undefined; onOpenTerminal?: (() => void) | undefined
}) {
  // Pull requests are read after the changed files, never at their cost. A press of Refresh makes a new `onRead`, so both are read again.
  const [turn, setTurn] = useState<{ projectId: string; reload: number }>()
  const onRead = useCallback(() => { if (projectId) setTurn({ projectId, reload }) }, [projectId, reload])
  const branch = useProjectBranch(projectId, refresh + reload)
  const label = name ?? (projectId ? projectNames.get(projectId) : undefined)
  return <><section className="gb-panel-rows" aria-label="Project">
    {label && <button type="button" className="gb-list-row gb-list-row--sm" disabled={!onOpenTerminal} aria-label={`${label}, open in Ghost Terminal`} title={`${folder ?? label}\nOpen in Ghost Terminal`} onClick={onOpenTerminal}>
      <Folder size={15} aria-hidden="true" /><span className="gb-grow">{label}</span>{branch && <small>{branch}</small>}</button>}
    {projectId && <ProjectChanges projectId={projectId} clean={clean} refresh={refresh + reload} onOpen={onOpenGit} onRead={onRead} />}
  </section>
    {children}
    {projectId && <PullRequests projectId={projectId} turn={turn} />}</>
}
