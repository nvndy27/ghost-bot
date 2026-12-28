import { ChevronRight, Circle, CircleCheck, CircleX, Ellipsis, Folder, FolderPlus, GitBranch, GitBranchPlus, ListX, TerminalSquare, TriangleAlert, X } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import type { AgentCli, ProjectEntry, WorktreeEntry, WorktreeInventory } from '@ghost-bot/shared-types/project-registry'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { ProjectIcon } from './ProjectIcon.tsx'
import { readAgentPanes } from './agentPanes.ts'
import { commandRunning, hasWorked, readTerminalOutput, shownAgent, terminalName } from './terminalLink.ts'
import { waitingFor } from './terminalAgent.ts'
import { countState, shownBranches, type CountState, type PanelState } from './panelRows.ts'
import { WorktreePicker } from './WorktreePicker.tsx'
import { IconButton } from '../components/IconButton.tsx'
import { inSource, ProjectFilter, RailSearch, SidebarFoot, SidebarSearch, type ProjectSource } from '../components/LeftSidebar.tsx'
import { MenuButton, MenuItem } from '../components/Menu.tsx'
import { foldSearch } from '../state/userText.ts'
import './projectPanel.css'

const widthKey = 'ghost-project-panel-width'
const clampWidth = (width: number) => Math.min(380, Math.max(180, width))

export function ProjectPanel(props: {
  projects: ProjectEntry[] | undefined
  /** Worktree projects folded under their primary project, by project id. */
  parents: Record<string, string>
  activeGroup: string | undefined
  inventory: WorktreeInventory | undefined
  seen: Record<string, WorktreeEntry[]>
  sessions: TerminalSession[]
  busyPanes: ReadonlySet<string>
  titles: ReadonlyMap<string, string>
  focus: string | undefined
  closed: ReadonlySet<string>
  toggle: (projectId: string, closed: boolean) => void
  collapsed: boolean
  onToggle: () => void
  busy: boolean
  fixture: boolean
  directoryLabel: Record<string, string>
  agentOf: (title: string) => AgentCli | undefined
  agentMarks: Record<AgentCli, string>
  select: (projectId: string) => void
  reveal: (session: TerminalSession) => void
  /** Closes one terminal; a running one asks first (Workspace.tsx). */
  close?: (id: string) => void
  openWorktree?: (projectId: string, worktreeId: string) => void
  register: () => void
  newWorktree?: (projectId: string) => void
  removeProject: (projectId: string) => void
  removeWorktree?: (projectId: string) => void
  /** What the list shows while it has nothing to list. */
  empty?: ReactNode
  notes?: ReactNode
  openSettings: () => void
}) {
  const { projects, parents, sessions, collapsed } = props
  const [filter, setFilter] = useState('')
  const [source, setSource] = useState<ProjectSource>('All')
  const [width, setWidth] = useState(() => Number(localStorage.getItem(widthKey)) || 0)
  const resize = (next: number) => {
    setWidth(clampWidth(next))
    localStorage.setItem(widthKey, String(clampWidth(next)))
  }

  const primaries = (projects ?? []).filter(item => !parents[item.projectId])
  const query = foldSearch(filter.trim())
  const named = (session: TerminalSession) => foldSearch(`${props.titles.get(session.id) ?? ''} ${session.title}`).includes(query)
  const ownerOf = (id: string) => parents[id] ?? id
  const shown = primaries.filter(item => collapsed || (inSource(item.projectId, source)
    && (!query || foldSearch(item.name).includes(query) || sessions.some(session => ownerOf(session.target.projectId) === item.projectId && named(session)))))

  const screen = (id: string) => readTerminalOutput(id, 80)
  const stateOf = (session: TerminalSession): PanelState => session.state !== 'live' ? session.state === 'exited' ? 'Exited' : 'Disconnected'
    : props.busyPanes.has(session.id) ? 'Working' : waitingFor(screen(session.id)) ? 'Waiting for you'
    : !kindOf(session) && commandRunning(session.id) ? 'Working' : hasWorked(session.id) ? 'Done' : 'Idle'
  // What runs there now goes before the name the pane was opened with.
  const kindOf = (session: TerminalSession) => {
    const known = readAgentPanes().find(item => item.terminal === session.id)?.agent ?? props.agentOf(session.title)
    return session.state === 'live' ? shownAgent(session.id, known) : known
  }
  const mark = (agent: AgentCli | undefined) => agent ? <img alt="" className="wt-agent-mark" data-agent={agent} src={props.agentMarks[agent]} />
    : <TerminalSquare size={16} aria-hidden="true" />
  const stateMark = (state: PanelState | CountState) => state === 'Working' ? <i className="pp-spin" aria-hidden="true" />
    : state === 'Done' ? <CircleCheck size={14} className="pp-done" aria-hidden="true" />
    : state === 'Waiting for you' ? <TriangleAlert size={14} className="pp-waits" aria-hidden="true" />
    : state === 'Ended' ? <CircleX size={14} className="pp-ended" aria-hidden="true" />
    : state === 'Idle' ? <Circle size={12} className="pp-idle" aria-hidden="true" /> : null

  const stateWords: Record<CountState, string> = { Working: 'Running', 'Waiting for you': 'Needs you', Ended: 'Ended', Idle: 'Idle', Done: 'Done' }
  // One line of 32: the task, with the terminal's own name in the tooltip; its state on the right, × on hover.
  const terminalRow = (session: TerminalSession) => {
    const name = terminalName(session.title, props.titles.get(session.id))
    const state = countState(stateOf(session))
    return <div className="pp-line pp-term" key={session.id}>
      <button type="button" className="gb-list-row gb-list-row--sm pp-term-row" aria-current={session.id === props.focus || undefined}
        title={[...new Set([name, session.title])].join('\n')} aria-label={`${name}, ${stateWords[state].toLowerCase()}`} onClick={() => props.reveal(session)}>
        <span className="pp-slot">{mark(kindOf(session))}</span><span className="gb-grow pp-text">{name}</span>
        <span className="pp-term-state" title={stateWords[state]}>{stateMark(state)}</span>
      </button>
      {props.close && <IconButton className="pp-term-close" label={'Close ' + session.title} disabled={props.busy} onClick={() => props.close!(session.id)}><X size={14} aria-hidden="true" /></IconButton>}
    </div>
  }

  const more = (label: string, items: (close: () => void) => ReactNode) =>
    <MenuButton label={label} title="More" width={240} disabled={props.busy} className="gb-icon-btn pp-more" icon={<Ellipsis size={16} aria-hidden="true" />}>{items}</MenuButton>

  const projectBlock = (item: ProjectEntry) => {
    const active = item.projectId === props.activeGroup
    const git = active && props.inventory?.kind === 'git' ? props.inventory : undefined
    const known = git?.worktrees ?? props.seen[item.projectId]
    // By project, not by worktree: a terminal opened before a git init keeps running in the same folder.
    const has = (entry: WorktreeEntry) => sessions.some(session => session.target.projectId === entry.projectId)
    const current = active ? known?.find(entry => entry.worktreeId === git?.worktreeId) : undefined
    const branches = known ? shownBranches(known, current, has) : []
    const terminalsOf = (entry: WorktreeEntry) => entry.projectId ? sessions.filter(session => session.target.projectId === entry.projectId).length : 0
    const open = !props.closed.has(item.projectId)
    // Its worktree projects belong to it even before its worktree list has been read.
    const owners = new Set([item.projectId, ...Object.keys(parents).filter(id => parents[id] === item.projectId)])
    const mine = sessions.filter(session => owners.has(session.target.projectId))
    const waiting = mine.filter(session => stateOf(session) === 'Waiting for you').length
    return <section className="pp-project" key={item.projectId}>
      <div className="pp-line">
        <button type="button" className="gb-list-row pp-project-row wt-project-row" aria-expanded={open} title={collapsed ? item.name : item.path}
          aria-label={collapsed ? item.name : undefined}
          onClick={() => { if (!active) props.select(item.projectId); props.toggle(item.projectId, active && open) }}>
          <ProjectIcon projectId={item.projectId} name={item.name} />
          <strong className="gb-grow pp-text">{item.name}</strong>
          {item.availability !== 'available' && !collapsed && <span className="gb-side-waiting" role="img" title={props.directoryLabel[item.availability]} aria-label={props.directoryLabel[item.availability]}>
            <TriangleAlert size={14} aria-hidden="true" /><b>Reconnect</b></span>}
          {waiting > 0 ? <b className="pp-waiting" role="img" aria-label={`${waiting} waiting for you`} title={`${waiting} waiting for you`}><TriangleAlert size={12} aria-hidden="true" />{waiting}</b>
            : mine.length > 0 && !collapsed && <small title={`${mine.length} terminal${mine.length > 1 ? 's' : ''}`}>{mine.length}</small>}
          {!collapsed && <ChevronRight size={14} className="gb-side-chevron" data-open={open || undefined} aria-hidden="true" />}
        </button>
        {!collapsed && !props.fixture && more('Actions for ' + item.name, close => <>
          {git && props.newWorktree && <><MenuItem icon={GitBranchPlus} label="New worktree" onSelect={() => { close(); props.newWorktree!(item.projectId) }} /><hr /></>}
          <MenuItem icon={ListX} label="Remove from list" danger onSelect={() => { close(); props.removeProject(item.projectId) }} />
        </>)}
      </div>
      {open && !collapsed && <>
        {/* A plain folder has no branch: its terminals sit right under the project. */}
        {!known && (active && props.inventory?.kind === 'non-git' && !mine.length
          ? <p className="pp-plain"><Folder size={14} aria-hidden="true" />Folder, not a Git repository</p> : mine.map(terminalRow))}
        {branches.map(entry => {
          const here = entry.projectId ? sessions.filter(session => session.target.projectId === entry.projectId) : []
          const label = entry.branch ?? 'Detached HEAD'
          const openEntry = (target: WorktreeEntry) => { if (target.projectId) props.select(target.projectId); else props.openWorktree?.(item.projectId, target.worktreeId) }
          return <div className="pp-worktree" key={entry.worktreeId} data-current={entry === current || undefined}>
            {entry.kind === 'primary' && known ? <WorktreePicker project={item.name} branch={label} worktrees={known} current={current} terminalsOf={terminalsOf} busy={props.busy}
              open={openEntry} create={git && props.newWorktree && !props.fixture ? () => props.newWorktree!(item.projectId) : undefined}
              remove={target => target.kind === 'linked' && target.projectId && props.removeWorktree ? () => props.removeWorktree!(target.projectId!) : undefined} />
              : <button type="button" className="gb-list-row pp-branch-row wt-worktree" title={`${label}\n${entry.path}`} aria-current={entry === current ? 'true' : undefined}
                onClick={() => openEntry(entry)}><GitBranch size={14} aria-hidden="true" /><span className="gb-grow pp-text">{label}</span></button>}
            {here.map(terminalRow)}
          </div>
        })}
        {git?.incomplete && <p className="wt-project-note">Showing a limited worktree list</p>}
      </>}
      {active && open && item.availability === 'available' && props.inventory?.kind === 'unsupported' && <p className="wt-project-note">Git layout unsupported</p>}
    </section>
  }

  return <>
    {!collapsed && width > 0 && <style>{`.wt-workspace:not([data-sidebar-collapsed="true"]) { grid-template-columns: ${width}px minmax(0, 1fr); }`}</style>}
    <div className="gb-side-top">
      {!collapsed && <>
        <SidebarSearch label="Search projects and terminals" value={filter} onChange={setFilter} />
        <ProjectFilter projectIds={primaries.map(item => item.projectId)} value={source} onChange={setSource} />
      </>}
      {collapsed && <RailSearch />}
      <IconButton label="Add project" title="Open a folder, download from GitHub or create a project" disabled={props.busy} onClick={props.register}><FolderPlus size={16} aria-hidden="true" /></IconButton>
    </div>
    <div className="wt-projects pp-list">
      {shown.map(projectBlock)}
      {props.empty}
      {Boolean(projects?.length) && !shown.length && <p>{query ? 'No matching projects' : `No ${source} projects`}</p>}
      {props.notes}
    </div>
    <SidebarFoot label="Toggle projects sidebar" onOpenSettings={props.openSettings} collapsed={collapsed} onToggle={props.onToggle} />
    {!collapsed && <div className="pp-resize" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Panel width"
      aria-valuemin={180} aria-valuemax={380} aria-valuenow={width || 240} style={{ '--pp-at': `${width || 240}px` } as CSSProperties}
      onDoubleClick={() => { setWidth(0); localStorage.removeItem(widthKey) }}
      onKeyDown={event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        resize((width || event.currentTarget.parentElement!.clientWidth) + (event.key === 'ArrowLeft' ? -16 : 16))
      }}
      onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId) }}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(event.clientX - event.currentTarget.parentElement!.getBoundingClientRect().left)
      }} />}
  </>
}
