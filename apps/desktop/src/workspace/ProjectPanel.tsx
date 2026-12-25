import { ChevronDown, ChevronRight, Circle, CircleCheck, CircleX, Ellipsis, Folder, FolderPlus, GitBranch, GitBranchPlus, ListX, TerminalSquare, Trash2, TriangleAlert } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { AGENT_CLI_LABELS, type AgentCli, type ProjectEntry, WorktreeEntry, WorktreeInventory } from '@ghost-bot/shared-types/project-registry'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { ProjectIcon } from './ProjectIcon.tsx'
import { commandRunning, hasWorked, readTerminalOutput, runningAgent } from './terminalLink.ts'
import { waitingFor } from './terminalAgent.ts'
import { groupByKind, type CountState, type PanelRow, type PanelState } from './panelRows.ts'
import { IconButton } from '../components/IconButton.tsx'
import { inSource, ProjectFilter, SidebarFoot, SidebarSearch, type ProjectSource } from '../components/LeftSidebar.tsx'
import { MenuButton, MenuItem } from '../components/Menu.tsx'
import { foldSearch } from '../state/userText.ts'
import './projectPanel.css'

const widthKey = 'ghost-project-panel-width'
const runningKey = 'ghost-project-panel-running'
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
  busy: boolean
  fixture: boolean
  directoryLabel: Record<string, string>
  agentOf: (title: string) => AgentCli | undefined
  agentMarks: Record<AgentCli, string>
  select: (projectId: string) => void
  reveal: (session: TerminalSession) => void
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
  const [listOpen, setListOpen] = useState(() => localStorage.getItem(runningKey) !== 'false')
  const [finding, setFinding] = useState<Record<string, string>>({})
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
  const kindOf = (session: TerminalSession) => props.agentOf(session.title) ?? (session.state === 'live' ? runningAgent(session.id) : undefined)
  const rowsOf = (here: TerminalSession[]): PanelRow[] => here.map(session => ({ agent: kindOf(session), state: stateOf(session), session }))
  const mark = (agent: AgentCli | undefined) => agent ? <img alt="" className="wt-agent-mark" data-agent={agent} src={props.agentMarks[agent]} />
    : <TerminalSquare size={16} aria-hidden="true" />
  const stateMark = (state: PanelState | CountState) => state === 'Working' ? <i className="pp-spin" aria-hidden="true" />
    : state === 'Done' ? <CircleCheck size={14} className="pp-done" aria-hidden="true" />
    : state === 'Waiting for you' ? <TriangleAlert size={14} className="pp-waits" aria-hidden="true" />
    : state === 'Ended' ? <CircleX size={14} className="pp-ended" aria-hidden="true" />
    : state === 'Idle' ? <Circle size={12} className="pp-idle" aria-hidden="true" /> : null

  // One wrapping row: each kind with its states and how many. Pressing a count opens the next terminal in it.
  const words = { Working: 'running', 'Waiting for you': 'needs you', Ended: 'ended or failed', Idle: 'idle', Done: 'done' }
  const runWords: Partial<Record<PanelState, string>> = { Working: 'Running', 'Waiting for you': 'Needs you' }
  const kindRow = (label: string, here: TerminalSession[]) => here.length > 0 && <div className="pp-kinds" role="group" aria-label={label}>
    {groupByKind(rowsOf(here)).map(({ agent, states }) => {
      const kind = agent ? AGENT_CLI_LABELS[agent] : 'Terminal'
      return <span className="pp-kind" key={agent ?? 'terminal'}>
        <span className="pp-slot" title={kind}>{mark(agent)}</span>
        {states.map(({ state, members }) => {
          const at = members.findIndex(row => row.session.id === props.focus)
          return <button type="button" className="pp-count" key={state} data-state={state} aria-current={at >= 0 ? 'true' : undefined}
            aria-label={`${kind}: ${members.length} ${words[state]}`}
            title={members.map(row => `${[agent && props.titles.get(row.session.id), row.session.title].filter(Boolean).join(' — ')} (${row.state})`).join('\n')}
            onClick={() => props.reveal(members[(at + 1) % members.length]!.session)}>{stateMark(state)}{members.length}</button>
        })}
      </span>
    })}
  </div>

  const running = sessions.filter(session => session.state === 'live')
    .map(session => ({ session, state: stateOf(session), title: props.titles.get(session.id) }))
    .filter(row => !query || named(row.session))
    .sort((a, b) => Number(b.state === 'Waiting for you') - Number(a.state === 'Waiting for you'))
  const more = (label: string, items: (close: () => void) => ReactNode) =>
    <MenuButton label={label} title="More" width={240} disabled={props.busy} className="gb-icon-btn pp-more" icon={<Ellipsis size={16} aria-hidden="true" />}>{items}</MenuButton>

  const projectBlock = (item: ProjectEntry) => {
    const active = item.projectId === props.activeGroup
    const git = active && props.inventory?.kind === 'git' ? props.inventory : undefined
    const known = git?.worktrees ?? props.seen[item.projectId]
    // By project, not by worktree: a terminal opened before a git init keeps running in the same folder.
    const has = (entry: WorktreeEntry) => sessions.some(session => session.target.projectId === entry.projectId)
    const cards = known?.filter(entry => entry.projectId || entry.kind === 'primary' || has(entry)) ?? [undefined]
    const hidden = known?.filter(entry => !cards.includes(entry)) ?? []
    const open = !props.closed.has(item.projectId)
    // Its worktree projects belong to it even before its worktree list has been read.
    const owners = new Set([item.projectId, ...Object.keys(parents).filter(id => parents[id] === item.projectId)])
    const mine = sessions.filter(session => owners.has(session.target.projectId))
    const waiting = mine.filter(session => stateOf(session) === 'Waiting for you').length
    const search = (finding[item.projectId] ?? '').trim().toLowerCase()
    const found = hidden.filter(entry => (entry.branch ?? entry.path).toLowerCase().includes(search))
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
      {!open && !collapsed && kindRow('Terminals in ' + item.name, mine)}
      {open && !collapsed && <>
        {cards.map(entry => {
          const current = active && (!entry || entry.worktreeId === git?.worktreeId)
          const owner = entry ? entry.projectId : item.projectId
          const here = sessions.filter(session => session.target.projectId === owner)
          const label = entry?.branch ?? 'Detached HEAD'
          const key = entry?.worktreeId ?? item.projectId + ':folder'
          // A plain folder has no branch to name: its terminals sit right under the project.
          if (!entry && !here.length) return active && props.inventory?.kind === 'non-git'
            ? <p key={key} className="pp-plain"><Folder size={14} aria-hidden="true" />Folder, not a Git repository</p> : null
          return <div className="pp-worktree" key={key} data-current={current || undefined}>
            {entry && <div className="pp-line">
              <button type="button" className="pp-branch wt-worktree" title={`${label}\n${entry.path}`} aria-current={current ? 'true' : undefined}
                onClick={() => { if (entry.projectId) props.select(entry.projectId); else props.openWorktree?.(item.projectId, entry.worktreeId) }}>
                <span className="pp-title"><GitBranch size={16} aria-hidden="true" /><strong>{label}</strong>
                  {entry.kind === 'primary' && <em className="gb-side-tag">primary</em>}{entry.locked && <em className="gb-side-tag">locked</em>}</span>
                <span className="pp-folder"><Folder size={14} aria-hidden="true" /><span>{entry.path.split(/[\\/]/).pop()}</span></span>
              </button>
              {entry.kind === 'linked' && entry.projectId && props.removeWorktree && more('Actions for worktree ' + label, close =>
                <MenuItem icon={Trash2} label="Remove worktree" danger onSelect={() => { close(); props.removeWorktree!(entry.projectId!) }} />)}
            </div>}
            {kindRow('Terminals in ' + (entry ? label : item.name), here)}
          </div>
        })}
        {hidden.length > 0 && <details className="pp-hidden">
          <summary><GitBranch size={16} aria-hidden="true" /><span className="gb-grow">{hidden.length} more worktree{hidden.length > 1 ? 's' : ''}</span><ChevronRight size={14} aria-hidden="true" /></summary>
          {hidden.length > 6 && <input type="search" aria-label={'Filter worktrees of ' + item.name} placeholder="Filter worktrees"
            value={finding[item.projectId] ?? ''} onChange={event => setFinding({ ...finding, [item.projectId]: event.currentTarget.value })} />}
          <ul>{found.map(entry => <li key={entry.worktreeId}>
            <button type="button" title={`${entry.branch ?? 'Detached HEAD'}\n${entry.path}`} disabled={props.busy || !props.openWorktree}
              onClick={() => props.openWorktree!(item.projectId, entry.worktreeId)}>
              <span className="pp-text"><strong>{entry.branch ?? 'Detached HEAD'}</strong><small>{entry.path.split(/[\\/]/).pop()}</small></span>
              <em>Open</em></button></li>)}</ul>
          {found.length === 0 && <p>No worktree matches.</p>}
        </details>}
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
      <IconButton label="Add project" title="Open a folder, download from GitHub or create a project" disabled={props.busy} onClick={props.register}><FolderPlus size={16} aria-hidden="true" /></IconButton>
    </div>
    <div className="wt-projects pp-list">
      {shown.map(projectBlock)}
      {props.empty}
      {Boolean(projects?.length) && !shown.length && <p>{query ? 'No matching projects' : `No ${source} projects`}</p>}
      {props.notes}
    </div>
    {!collapsed && running.length > 0 && <section className="pp-running" aria-label="Running terminals">
      <button type="button" className="gb-side-label" aria-expanded={listOpen} onClick={() => { localStorage.setItem(runningKey, String(!listOpen)); setListOpen(!listOpen) }}>
        <span>Running terminals</span>{running.length}<ChevronDown size={14} data-open={listOpen || undefined} aria-hidden="true" /></button>
      {listOpen && <div className="pp-running-list">{running.map(({ session, state, title }) => <button key={session.id} type="button" className="gb-list-row pp-run"
        aria-current={session.id === props.focus || undefined} title={[title, session.title].filter(Boolean).join('\n')} onClick={() => props.reveal(session)}>
        <span className="pp-slot">{mark(kindOf(session))}</span>
        <span className="gb-grow"><span>{title ?? session.title}</span>{title && <small>{session.title}</small>}</span>
        <span className="pp-run-state" data-state={state}>{stateMark(state)}{runWords[state] ?? state}</span>
      </button>)}</div>}
    </section>}
    <SidebarFoot onOpenSettings={props.openSettings} collapsed={collapsed} />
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
