import { ChevronRight, CircleCheck, Ellipsis, GitBranch, Plus, TerminalSquare } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { AGENT_CLI_LABELS, type AgentCli, type ProjectEntry, WorktreeEntry, WorktreeInventory } from '@ghost-bot/shared-types/project-registry'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import { ProjectIcon, isGitHubProject } from './ProjectIcon.tsx'
import { hasWorked, lastActivity, readTerminalOutput, runningAgent } from './terminalLink.ts'
import { waitingFor } from './terminalAgent.ts'
import { groupRows, summarize, type PanelRow, type PanelState, type TypeCounts } from './panelRows.ts'
import './projectPanel.css'

const widthKey = 'ghost-project-panel-width'
const clampWidth = (width: number) => Math.min(380, Math.max(200, width))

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
  /** The buttons that start an agent or a shell; absent when no terminal can be started here. */
  launch?: ReactNode
  /** Why the buttons are disabled, shown in the menu itself. */
  launchNote?: string
  launchWhere?: string
  /** What the list shows while it has nothing to list. */
  empty?: ReactNode
  notes?: ReactNode
}) {
  const { projects, parents, sessions, collapsed } = props
  const [filter, setFilter] = useState('')
  const [source, setSource] = useState<'All' | 'GitHub' | 'Local'>('All')
  const [menu, setMenu] = useState<string>()
  const [finding, setFinding] = useState<Record<string, string>>({})
  const [width, setWidth] = useState(() => Number(localStorage.getItem(widthKey)) || 0)
  const resize = (next: number) => {
    setWidth(clampWidth(next))
    localStorage.setItem(widthKey, String(clampWidth(next)))
  }

  const primaries = (projects ?? []).filter(item => !parents[item.projectId])
  const mixed = primaries.some(item => isGitHubProject(item.projectId)) && primaries.some(item => !isGitHubProject(item.projectId))
  const inSource = (id: string, wanted: typeof source) => wanted === 'All' || isGitHubProject(id) === (wanted === 'GitHub')
  const shown = primaries.filter(item => collapsed
    || ((!mixed || inSource(item.projectId, source)) && item.name.toLowerCase().includes(filter.trim().toLowerCase())))

  const screen = (id: string) => readTerminalOutput(id, 80)
  const stateOf = (session: TerminalSession): PanelState => session.state !== 'live' ? session.state === 'exited' ? 'Exited' : 'Disconnected'
    : props.busyPanes.has(session.id) ? 'Working' : waitingFor(screen(session.id)) ? 'Waiting for you'
    : hasWorked(session.id) ? 'Done' : 'Idle'
  const kindOf = (session: TerminalSession) => props.agentOf(session.title) ?? (session.state === 'live' ? runningAgent(session.id) : undefined)
  const rowsOf = (here: TerminalSession[]) => groupRows(here.map(session => ({ agent: kindOf(session), state: stateOf(session), members: [session] })))
  const mark = (agent: AgentCli | undefined) => agent ? <img alt="" className="wt-agent-mark" data-agent={agent} src={props.agentMarks[agent]} />
    : <TerminalSquare size={16} aria-hidden="true" />
  const stateMark = (state: PanelState) => state === 'Working' ? <i className="pp-spin" aria-hidden="true" />
    : state === 'Done' ? <CircleCheck size={14} className="pp-done" aria-hidden="true" />
    : state === 'Waiting for you' ? <i className="pp-dot" aria-hidden="true" /> : null

  const summaryOf = ({ agent, running, waiting, done }: TypeCounts) => {
    const counts = ([[running, 'running', 'Working'], [waiting, 'needs you', 'Waiting for you'], [done, 'done', 'Done']] as const).filter(([count]) => count)
    const text = `${agent ? AGENT_CLI_LABELS[agent] : 'Terminal'}: ${counts.map(([count, word]) => `${count} ${word}`).join(', ')}`
    return <span className="pp-kind" key={agent ?? 'terminal'} role="img" aria-label={text} title={text}>
      <span className="pp-slot">{mark(agent)}</span>
      {counts.map(([count, word, state]) => <span className="pp-count" key={word}>{stateMark(state)}{count}</span>)}
    </span>
  }

  const terminalRow = ({ agent, state, members }: PanelRow) => {
    const at = members.findIndex(session => session.id === props.focus)
    const first = members[Math.max(at, 0)]!
    const task = agent && props.titles.get(first.id)
    const name = (task || first.title) + (members.length > 1 ? ` +${members.length - 1}` : '')
    // A waiting screen ends in its answer choices, which say less than the state itself.
    const doing = state === 'Working' ? lastActivity(screen(first.id)) : ''
    const detail = [state, doing.replace(/^[●•⏺❯>\s]+/, '')].filter(Boolean).join(' · ')
    return <li key={first.id}>
      <button type="button" className="pp-terminal" data-state={state} aria-current={at >= 0 ? 'true' : undefined}
        title={members.map(session => [agent && props.titles.get(session.id), session.title].filter(Boolean).join(' — ')).join('\n')}
        onClick={() => props.reveal(members[(at + 1) % members.length]!)}>
        <span className="pp-slot">{mark(agent)}</span>
        <span className="pp-text"><strong>{name}</strong><small>{detail}</small></span>
        <span className="pp-slot">{stateMark(state)}</span>
      </button>
    </li>
  }

  const more = (key: string, label: string) => <button type="button" className="pp-more" aria-label={label} title={label}
    aria-expanded={menu === key} onClick={() => setMenu(open => open === key ? undefined : key)}><Ellipsis size={16} aria-hidden="true" /></button>
  const actions = (key: string, items: [string, () => void, boolean?][]) => menu === key && <div className="pp-actions" role="group"
    onKeyDown={event => { if (event.key === 'Escape') setMenu(undefined) }}>
    {items.map(([label, run, danger]) => <button key={label} type="button" data-danger={danger || undefined} disabled={props.busy}
      onClick={() => { setMenu(undefined); run() }}>{label}</button>)}
  </div>

  const projectBlock = (item: ProjectEntry) => {
    const active = item.projectId === props.activeGroup
    const git = active && props.inventory?.kind === 'git' ? props.inventory : undefined
    const known = git?.worktrees ?? props.seen[item.projectId]
    const has = (entry: WorktreeEntry) => sessions.some(session => session.target.worktreeId === entry.worktreeId && session.target.projectId === entry.projectId)
    const cards = known?.filter(entry => entry.projectId || entry.kind === 'primary' || has(entry)) ?? [undefined]
    const hidden = known?.filter(entry => !cards.includes(entry)) ?? []
    const open = !props.closed.has(item.projectId)
    // Its worktree projects belong to it even before its worktree list has been read.
    const owners = new Set([item.projectId, ...Object.keys(parents).filter(id => parents[id] === item.projectId)])
    const mine = sessions.filter(session => owners.has(session.target.projectId))
    const waiting = mine.filter(session => stateOf(session) === 'Waiting for you').length
    const summary = open || collapsed ? [] : summarize(mine.map(session => ({ agent: kindOf(session), state: stateOf(session) })))
    const search = (finding[item.projectId] ?? '').trim().toLowerCase()
    const found = hidden.filter(entry => (entry.branch ?? entry.path).toLowerCase().includes(search))
    return <section className="pp-project" key={item.projectId}>
      <div className="pp-line">
        <button type="button" className="pp-project-row wt-project-row" aria-expanded={open} title={collapsed ? item.name : item.path}
          aria-label={collapsed ? item.name : undefined}
          onClick={() => { if (!active) props.select(item.projectId); props.toggle(item.projectId, active && open) }}>
          <span className="pp-slot"><ProjectIcon projectId={item.projectId} name={item.name} /></span>
          <span className="pp-text"><strong>{item.name}</strong>{item.availability !== 'available' && <small>{props.directoryLabel[item.availability]}</small>}</span>
          {waiting > 0 && (open || collapsed) && <b className="pp-waiting" aria-label={`${waiting} waiting for you`} title={`${waiting} waiting for you`}>{waiting}{!collapsed && <span> waiting</span>}</b>}
        </button>
        {!collapsed && <button type="button" className="pp-more pp-toggle" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${item.name}`}
          title={open ? 'Collapse' : 'Expand'} onClick={() => props.toggle(item.projectId, open)}><ChevronRight size={16} aria-hidden="true" /></button>}
        {!collapsed && !props.fixture && more(item.projectId, 'Actions for ' + item.name)}
      </div>
      {summary.length > 0 && <div className="pp-summary" role="group" aria-label={'Open terminals in ' + item.name}>{summary.map(summaryOf)}</div>}
      {!collapsed && actions(item.projectId, [
        ...(git && props.newWorktree ? [['New worktree', () => props.newWorktree!(item.projectId)] as [string, () => void]] : []),
        ['Remove from list…', () => props.removeProject(item.projectId), true],
      ])}
      {open && !collapsed && <>
        {cards.map(entry => {
          const current = active && (!entry || entry.worktreeId === git?.worktreeId)
          const owner = entry ? entry.projectId : item.projectId
          const here = sessions.filter(session => session.target.projectId === owner && (!entry || session.target.worktreeId === entry.worktreeId))
          const label = entry?.branch ?? 'Detached HEAD'
          const key = entry?.worktreeId ?? item.projectId + ':folder'
          // A plain folder has no branch to name: its terminals sit right under the project.
          if (!entry && !here.length) return null
          return <div className="pp-worktree" key={key} data-current={current || undefined}>
            {entry && <div className="pp-line">
              <button type="button" className="pp-branch wt-worktree" title={`${label}\n${entry.path}`} aria-current={current ? 'true' : undefined}
                onClick={() => { if (entry.projectId) props.select(entry.projectId); else props.openWorktree?.(item.projectId, entry.worktreeId) }}>
                <span className="pp-slot"><GitBranch size={16} aria-hidden="true" /></span>
                <span className="pp-text"><strong>{label}</strong>{entry.locked && <small>Locked</small>}</span>
              </button>
              {entry.kind === 'linked' && entry.projectId && props.removeWorktree && more(key, 'Actions for worktree ' + label)}
            </div>}
            {actions(key, [['Remove worktree…', () => props.removeWorktree!(entry!.projectId!), true]])}
            {here.length > 0 && <ul className="pp-terminals">{rowsOf(here).map(terminalRow)}</ul>}
          </div>
        })}
        {hidden.length > 0 && <details className="pp-hidden">
          <summary><span className="pp-slot"><ChevronRight size={16} aria-hidden="true" /></span>{hidden.length} more worktree{hidden.length > 1 ? 's' : ''}</summary>
          {hidden.length > 6 && <input type="search" aria-label={'Filter worktrees of ' + item.name} placeholder="Filter worktrees"
            value={finding[item.projectId] ?? ''} onChange={event => setFinding({ ...finding, [item.projectId]: event.currentTarget.value })} />}
          <ul>{found.map(entry => <li key={entry.worktreeId}>
            <button type="button" title={`${entry.branch ?? 'Detached HEAD'}\n${entry.path}`} disabled={props.busy || !props.openWorktree}
              onClick={() => props.openWorktree!(item.projectId, entry.worktreeId)}>
              <span className="pp-slot"><GitBranch size={14} aria-hidden="true" /></span>
              <span className="pp-text">{entry.branch ?? entry.path.split(/[\\/]/).pop()}</span><em>Open</em></button></li>)}</ul>
          {found.length === 0 && <p>No worktree matches.</p>}
        </details>}
        {git?.incomplete && <p className="wt-project-note">Showing a limited worktree list</p>}
      </>}
      {active && open && item.availability === 'available' && props.inventory?.kind === 'unsupported' && <p className="wt-project-note">Git layout unsupported</p>}
    </section>
  }

  return <>
    {!collapsed && width > 0 && <style>{`.wt-workspace:not([data-sidebar-collapsed="true"]) { grid-template-columns: ${width}px minmax(0, 1fr); }`}</style>}
    <header><strong>Projects</strong>{(collapsed || !projects?.length) && <button type="button" className="wt-icon" title="Open a folder, download from GitHub or create a project" aria-label="Add project"
      disabled={props.busy} onClick={props.register}><Plus size={16} aria-hidden="true" /></button>}</header>
    {!collapsed && Boolean(projects?.length) && <div className="pp-top">
      {props.launch && <details className="pp-launch wt-launch-menu"
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}
        onKeyDown={event => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus() } }}>
        <summary><Plus size={16} aria-hidden="true" />New terminal</summary>
        <div onClick={event => { event.currentTarget.parentElement!.removeAttribute('open') }}>
          {props.launchNote ? <p role="status">{props.launchNote}</p> : props.launchWhere && <p>Opens in <strong>{props.launchWhere}</strong></p>}{props.launch}
        </div>
      </details>}
      <button type="button" className="pp-register" disabled={props.busy} onClick={props.register}
        title="Open a folder, download from GitHub or create a project" aria-label="Add project">
        {!props.launch && <Plus size={16} aria-hidden="true" />}Add project</button>
    </div>}
    {!collapsed && primaries.length > 3 && <input className="pp-search" type="search" aria-label="Filter projects" placeholder="Filter projects"
      value={filter} onChange={event => setFilter(event.currentTarget.value)} />}
    {!collapsed && mixed && <div className="pp-source" role="group" aria-label="Show projects from">
      {(['All', 'GitHub', 'Local'] as const).map(value => <button key={value} type="button" aria-pressed={source === value} onClick={() => setSource(value)}>
        {value} <small>{primaries.filter(item => inSource(item.projectId, value)).length}</small></button>)}
    </div>}
    <div className="wt-projects pp-list">
      {shown.map(projectBlock)}
      {props.empty}
      {Boolean(projects?.length) && !shown.length && <p>No matching projects.</p>}
      {props.notes}
    </div>
    {!collapsed && <div className="pp-resize" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Panel width"
      aria-valuemin={200} aria-valuemax={380} aria-valuenow={width || 240} style={{ '--pp-at': `${width || 240}px` } as CSSProperties}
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
