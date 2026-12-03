import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ChevronDown, ChevronRight, Files, Folder, GitBranch, Plus, Settings, TerminalSquare } from 'lucide-react'
import type { BotRecord, GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry, ProjectTarget, WorktreeInventory } from '@ghost-bot/shared-types/project-registry'
import type { FixtureTerminalBridge, TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'
import type { WorkspaceRuntimeCatalog } from '@ghost-bot/shared-types/cli-fixture'
import type { WorkspaceSettingsSection } from '../App.tsx'
import type { ActivityProjection } from '@ghost-bot/shared-types/activity'
import { ActivityMascot } from './ActivityMascot.tsx'
import { WorkspaceFilesTab } from '../components/workspace/WorkspaceFilesTab.tsx'
import { WorkspaceGitChanges } from '../components/workspace/WorkspaceGitChanges.tsx'
import { WorkspaceOutputTab } from '../components/workspace/WorkspaceOutputTab.tsx'
import { projectsChanged, trustLabel } from './ProjectSettings.tsx'
import { arrange, geometry, leaf, maxPanes, movePane, panes, resized, retain, withLeaf, type Divider, type Edge } from './layout.ts'
import { defaultWorkspace, layoutKey, restoreLayouts, splitId, type WorkspaceLayout } from './terminalLayouts.ts'
import { readTerminalPreferences, terminalPreferencesChanged } from './terminalPreferences.ts'
import codex from './runtime/codex.svg'
import claude from './runtime/claude.svg'
import opencode from './runtime/opencode.svg'
import gemini from './runtime/gemini.svg'
import kimi from './runtime/kimi.svg'

const ActivityDemoPanel = lazy(() => import('./ActivityDemoPanel.tsx').then(module => ({ default: module.ActivityDemoPanel })))
const TerminalPane = lazy(() => import('./TerminalPane.tsx').then(module => ({ default: module.TerminalPane })))
const marks = { codex, claude, opencode, gemini, kimi, agy: undefined }
const tabs = ['Terminal', 'Overview', 'Changes', 'Output', 'Agents'] as const
type Tab = typeof tabs[number]
const installation = {
  installed: 'Installed', 'not-installed': 'Missing in system locations', unavailable: 'Unavailable', unverified: 'Unverified executable',
}
const workspaceSelection = 'ghost-workspace-selection-v1'

function getStored(key: string, fixture = true) {
  try { return (fixture ? sessionStorage : localStorage).getItem(key) } catch { return null }
}
function store(key: string, value: string, fixture = true) {
  try { (fixture ? sessionStorage : localStorage).setItem(key, value) } catch { /* presentation can continue without storage */ }
}

export function PixelGhost() {
  return <svg viewBox="0 0 120 120" className="wt-pixel" aria-hidden="true">
    <path fill="currentColor" d="M24 13H34V31H46V25H74V31H86V13H96V20H103V38H96V53H101V85H90V101H75V94H66V108H54V94H45V101H30V85H19V53H24V38H17V20H24Z" />
    <path fill="var(--wt-side)" d="M39 46H81V51H85V71H81V76H39V71H35V51H39Z" />
    <path fill="none" stroke="currentColor" strokeWidth="5" d="M43 53L53 61L43 69" />
    <rect fill="currentColor" x="63" y="66" width="15" height="5" />
  </svg>
}

function RuntimePicker({ bridge }: { bridge: GhostBotBridge }) {
  const [catalog, setCatalog] = useState<WorkspaceRuntimeCatalog>()
  const [failed, setFailed] = useState(false)
  const [selection, setSelection] = useState('codex')
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    let active = true
    setFailed(false)
    void bridge.listWorkspaceRuntimes().then(result => { if (active) setCatalog(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [bridge, open])
  const selected = catalog?.find(item => item.id === selection)
  return <div className="wt-runtime" onKeyDown={event => { if (event.key === 'Escape') setOpen(false) }}>
    <button aria-expanded={open} onClick={() => setOpen(value => !value)}>Runtimes <ChevronDown size={13} /></button>
    {open && <section className="wt-runtime-card" aria-label="Runtime capabilities">
      {failed ? <p role="status">Runtime discovery unavailable.</p> : !catalog ? <p role="status">Checking system locations…</p> : <>
        <label>Runtime <select value={selection} onChange={event => setSelection(event.currentTarget.value)}>
          {catalog.map(runtime => <option key={runtime.id} value={runtime.id}>{runtime.name}</option>)}
        </select></label>
        {selected && <><h2>{marks[selected.id] && <img alt="" src={marks[selected.id]} />} {selected.name}</h2>
          <dl><dt>Installation</dt><dd>{installation[selected.installation]}</dd>
            <dt>Version</dt><dd>Unknown</dd><dt>Authentication</dt><dd>Unverified</dd>
            <dt>Models</dt><dd>{selected.models}</dd><dt>Usage</dt><dd>Unknown</dd>
            <dt>Interactive</dt><dd>{selected.interactive}</dd><dt>Structured</dt><dd>{selected.structured}</dd></dl>
          <p>Login and verification are unavailable here.</p></>}
      </>}
    </section>}
  </div>
}

function GitChanges({ bridge, target }: { bridge: GhostBotBridge; target: ProjectTarget }) {
  const [status, setStatus] = useState<Awaited<ReturnType<GhostBotBridge['inspectProjectGit']>>>()
  const [error, setError] = useState(false)
  const { projectId, worktreeId } = target
  useEffect(() => {
    if (!worktreeId) return
    const input = { projectId, worktreeId, operationId: crypto.randomUUID() }
    let active = true
    void bridge.inspectProjectGit(input).then(result => { if (active) setStatus(result) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false; void bridge.cancelProjectGit(input).catch(() => undefined) }
  }, [bridge, projectId, worktreeId])
  if (!worktreeId) return <p>Git changes are unavailable for this directory.</p>
  if (error || status?.kind === 'unavailable') return <p role="status">Git status unavailable.</p>
  if (!status) return <p role="status">Inspecting Git changes…</p>
  return <><p>{status.branch ?? 'Detached HEAD'}</p>
    <dl><dt>Staged</dt><dd>{status.staged}</dd><dt>Unstaged</dt><dd>{status.unstaged}</dd>
      <dt>Untracked</dt><dd>{status.untracked}</dd></dl>
    {status.truncated && <p>Git status is truncated.</p>}</>
}

function AgentsPanel({ bridge }: { bridge: GhostBotBridge }) {
  const [catalog, setCatalog] = useState<WorkspaceRuntimeCatalog>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setFailed(false)
    void bridge.listWorkspaceRuntimes()
      .then(result => { if (active) setCatalog(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [bridge])
  if (failed) return <p role="status">Coding agent discovery unavailable.</p>
  if (!catalog) return <p role="status">Checking system locations…</p>
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10, marginTop: 10 }}>
      {catalog.map(runtime => (
        <div key={runtime.id} style={{ border: '1px solid var(--wt-line)', borderRadius: 7, padding: 12, background: 'var(--wt-surface)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            {marks[runtime.id] && <img alt="" src={marks[runtime.id]} width={18} height={18} />}
            <strong>{runtime.name}</strong>
          </div>
          <dl>
            <dt>Installation</dt><dd>{installation[runtime.installation]}</dd>
            <dt>Authentication</dt><dd>Unverified</dd>
            <dt>Models</dt><dd>{runtime.models}</dd>
            <dt>Interactive</dt><dd>{runtime.interactive}</dd>
            <dt>Structured</dt><dd>{runtime.structured}</dd>
          </dl>
        </div>
      ))}
    </div>
  )
}

export function Workspace({ bridge, fixture, visible, sidebarCollapsed, openSettings, onIdentity, onTerminalSessionsChange }: {
  bridge: GhostBotBridge
  fixture?: FixtureTerminalBridge
  visible: boolean
  sidebarCollapsed: boolean
  openSettings: (section: WorkspaceSettingsSection) => void
  openChatPanel?: (panel: unknown) => void
  onIdentity: (name: string) => void
  onTerminalSessionsChange?: (sessions: TerminalSession[]) => void
}) {
  const [projects, setProjects] = useState<ProjectEntry[]>()
  const [projectId, setProjectId] = useState<string | null>(null)
  const [inventory, setInventory] = useState<{ projectId: string; value?: WorktreeInventory }>()
  const [bots, setBots] = useState<BotRecord[]>([])
  const [filesPanelOpen, setFilesPanelOpen] = useState(false)
  const [filesPanelWidth, setFilesPanelWidth] = useState(360)
  const [expanded, setExpanded] = useState(true)
  const [filter, setFilter] = useState('')
  const [tab, setTab] = useState<Tab>('Terminal')
  const [terminalPreviewAvailable, setTerminalPreviewAvailable] = useState(false)
  useEffect(() => {
    if (fixture || !bridge.openTerminalPreview) return
    let active = true
    void bridge.getAppInfo().then(info => {
      if (active) setTerminalPreviewAvailable(info.terminalPreviewAvailable === true)
    }).catch(() => {})
    return () => { active = false }
  }, [bridge, fixture])
  const [workspaceId, setWorkspaceId] = useState(() => getStored(workspaceSelection, Boolean(fixture)) ?? defaultWorkspace)
  const [layouts, setLayouts] = useState<WorkspaceLayout[]>(() => fixture ? [] : restoreLayouts(getStored(layoutKey, false), []))
  const [sessions, setSessions] = useState<TerminalSession[]>([])
  const [demoProjection, setDemoProjection] = useState<ActivityProjection | null>(null)
  const [documentVisible, setDocumentVisible] = useState(!document.hidden)
  const [restored, setRestored] = useState(!fixture)
  const [focus, setFocus] = useState<string>()
  const [maximize, setMaximize] = useState<string>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [prefs, setPrefs] = useState(readTerminalPreferences)
  const [dark, setDark] = useState(document.documentElement.dataset.theme !== 'light')
  const area = useRef<HTMLDivElement>(null)
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 })
  const focusAfterCreate = useRef<string>(undefined)

  const project = projects?.find(item => item.projectId === projectId)
  const projectInventory = inventory?.projectId === projectId ? inventory?.value : undefined
  const target = project && projectInventory && projectInventory.kind !== 'unsupported'
    ? { projectId: project.projectId, worktreeId: projectInventory.worktreeId } : undefined
  const projectLayouts = layouts.filter(item => item.projectId === projectId)
  const workspace = projectLayouts.find(item => item.id === workspaceId) ??
    projectLayouts.find(item => item.id === defaultWorkspace)
  const tree = workspace?.tree ?? null
  const activeWorkspaceId = workspace?.id ?? defaultWorkspace
  const showing = visible && tab === 'Terminal'
  const maximized = maximize && panes(tree).some(pane => pane.id === maximize) ? maximize : undefined
  const layout = geometry(maximized ? leaf(maximized) : tree, dimensions.width, dimensions.height)
  const focusedTerminal = sessions.find(item => item.id === focus && layout.leaves.has(item.id))
    ?? sessions.find(item => layout.leaves.has(item.id))
  const terminalActivity = focusedTerminal?.state === 'disconnected' ? 'disconnected' : focusedTerminal ? 'unknown' : 'idle'
  const activity = demoProjection?.activity ?? terminalActivity
  const provenance = demoProjection?.provenance === 'synthetic-demo' ? 'Synthetic demo'
    : demoProjection?.provenance === 'fixture-structured' ? 'Structured fixture'
    : demoProjection?.provenance === 'fixture-interactive' ? 'Interactive fixture' : focusedTerminal ? 'Human-operated PTY' : ''
  useEffect(() => {
    const update = () => setDocumentVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  useEffect(() => {
    if (!visible) return
    let active = true
    void bridge.listBots().then(result => {
      if (active) setBots(result.bots)
    }).catch(() => undefined)
    return () => { active = false }
  }, [bridge, visible])

  const linkedBot = (project ? bots.find(b => b.workspacePath === project.path) : undefined)
    ?? bots.find(b => Boolean(b.workspacePath))
    ?? bots[0]
    ?? null

  const trusted = project?.trust === 'remembered' || project?.trust === 'session'

  useEffect(() => { onIdentity(project?.name ?? '') }, [onIdentity, project?.name])
  useEffect(() => { onTerminalSessionsChange?.(sessions) }, [onTerminalSessionsChange, sessions])
  useEffect(() => {
    let active = true
    let request = 0
    const refresh = async () => {
      const version = ++request
      try {
        const result = await bridge.listProjects()
        if (!active || version !== request) return
        setProjects(result.projects)
        setProjectId(id => result.projects.some(item => item.projectId === id)
          ? id : result.selectedProjectId ?? result.projects[0]?.projectId ?? null)
      } catch {
        if (active && version === request) setMessage('Project registry unavailable.')
      }
    }
    const update = () => { void refresh() }
    update()
    window.addEventListener(projectsChanged, update)
    return () => { active = false; window.removeEventListener(projectsChanged, update) }
  }, [bridge])

  useEffect(() => {
    if (!projectId) return
    let active = true
    void bridge.listProjectWorktrees(projectId).then(value => {
      if (active) setInventory({ projectId, value })
    }).catch(() => {
      if (active) { setInventory({ projectId }); setMessage('Worktree inventory unavailable.') }
    })
    return () => { active = false }
  }, [bridge, projectId, projects])

  useEffect(() => {
    let active = true
    const theme = new MutationObserver(() => setDark(document.documentElement.dataset.theme !== 'light'))
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const preferences = () => setPrefs(readTerminalPreferences())
    window.addEventListener(terminalPreferencesChanged, preferences)
    let release: (() => void) | undefined
    if (fixture) {
      let ready = false
      let revision = 0
      const refresh = async () => {
        const stamp = ++revision
        try {
          const values = await fixture.sessions()
          if (!active || stamp !== revision) return
          setSessions(values)
          if (!ready) {
            ready = true
            setLayouts(restoreLayouts(getStored(layoutKey), values))
            setRestored(true)
          } else {
            const ids = new Set(values.map(session => session.id))
            setLayouts(current => current.map(item => ({ ...item, tree: retain(item.tree, id => ids.has(id)) })))
          }
        } catch { if (active) setMessage('Terminal supervisor unavailable.') }
      }
      release = fixture.changes(() => { void refresh() })
      void refresh()
    }
    return () => { active = false; release?.(); theme.disconnect(); window.removeEventListener(terminalPreferencesChanged, preferences) }
  }, [fixture])

  useEffect(() => { if (restored) store(layoutKey, JSON.stringify(layouts), Boolean(fixture)) }, [fixture, layouts, restored])
  useEffect(() => { store(workspaceSelection, workspaceId, Boolean(fixture)) }, [fixture, workspaceId])
  useEffect(() => {
    if (!area.current) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width && entry.contentRect.height) setDimensions({
        width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height),
      })
    })
    observer.observe(area.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (!showing || !focusAfterCreate.current) return
    const id = focusAfterCreate.current
    if (!sessions.some(session => session.id === id)) return
    const viewport = area.current
    if (!viewport) return
    const focus = () => {
      const input = viewport.querySelector<HTMLElement>('[data-session="' + id + '"] .xterm-helper-textarea')
      if (!input || focusAfterCreate.current !== id) return false
      input.focus({ preventScroll: true })
      focusAfterCreate.current = undefined
      return true
    }
    if (focus()) return
    // The fixture-only xterm module can arrive after the session metadata.
    const observer = new MutationObserver(() => { if (focus()) observer.disconnect() })
    observer.observe(viewport, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [layouts, sessions, showing])

  async function run(operation: () => Promise<unknown>) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setMessage('')
    try { await operation() }
    catch {
      setMessage('Workspace action could not be completed. Check availability and trust.')
      window.dispatchEvent(new Event(projectsChanged))
    } finally { busyRef.current = false; setBusy(false) }
  }
  function update(change: (tree: WorkspaceLayout['tree']) => WorkspaceLayout['tree']) {
    if (!projectId) return
    setLayouts(current => {
      const existing = current.find(item => item.projectId === projectId && item.id === activeWorkspaceId)
      if (existing) return current.map(item => item === existing ? { ...item, tree: change(item.tree) } : item)
      return [...current, { id: defaultWorkspace, projectId, title: 'Workspace', tree: change(null) }]
    })
  }
  function select(id: string) {
    if (id === projectId) return
    void run(async () => { await bridge.selectProject(id); setProjectId(id); setWorkspaceId(defaultWorkspace); setMaximize(undefined) })
  }
  function create(from?: string, edge?: Edge) {
    if (!fixture || !target || !trusted || !restored || sessions.length >= maxPanes) return
    void run(async () => {
      const session = await fixture.create(target, { cols: 80, rows: 24 })
      setSessions(current => current.some(item => item.id === session.id) ? current : [...current, session])
      focusAfterCreate.current = session.id
      const next = splitId()
      const ids = Array.from({ length: maxPanes }, splitId)
      update(current => current && from && edge
        ? withLeaf(current, from, leaf(session.id), edge, next)
        : arrange([...panes(current), leaf(session.id)], () => ids.shift()!))
      setTab('Terminal')
      setFocus(session.id)
      setMaximize(undefined)
    })
  }
  function resize(divider: Divider, event: PointerEvent<HTMLButtonElement> | KeyboardEvent<HTMLButtonElement>) {
    if (!tree) return
    const horizontal = divider.axis === 'horizontal'
    const current = horizontal ? divider.rect.x - divider.bounds.x : divider.rect.y - divider.bounds.y
    if ('key' in event) {
      const change = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
      if (!change.includes(event.key)) return
      event.preventDefault()
      const offset = current + (event.key === change[0] ? -12 : 12)
      update(node => node && resized(node, divider, offset))
    } else {
      const bounds = event.currentTarget.parentElement?.getBoundingClientRect()
      if (!bounds) return
      const offset = horizontal ? event.clientX - bounds.left - divider.bounds.x : event.clientY - bounds.top - divider.bounds.y
      update(node => node && resized(node, divider, offset))
    }
  }
  function addWorkspace() {
    if (!projectId || projectLayouts.length >= 12 || layouts.length >= 96) return
    const id = crypto.randomUUID()
    setLayouts(current => [...current, { id, projectId, title: 'Workspace ' + (projectLayouts.filter(item => item.id !== defaultWorkspace).length + 2), tree: null }])
    setWorkspaceId(id)
    setTab('Terminal')
    setMaximize(undefined)
  }

  const canCreate = Boolean(fixture && target && trusted && project?.availability === 'available' && restored && sessions.length < maxPanes && !busy)
  return <div className="wt-workspace" data-sidebar-collapsed={sidebarCollapsed} hidden={!visible}>
    <aside id="wt-projects-sidebar" className="wt-sidebar" aria-label="Projects">
      <header><strong>Projects</strong><button className="wt-icon" title="Register project" aria-label="Register project" disabled={busy} onClick={() => void run(async () => {
        const registration = await bridge.addProject()
        if (registration) {
          await bridge.selectProject(registration.projectId)
          setProjectId(registration.projectId)
          setWorkspaceId(defaultWorkspace)
          window.dispatchEvent(new Event(projectsChanged))
        }
      })}><Plus size={16} /></button></header>
      <input className="wt-search" aria-label="Filter projects" placeholder="Filter projects" value={filter}
        onChange={event => setFilter(event.currentTarget.value)} />
      <div className="wt-projects">
        {projects?.filter(item => sidebarCollapsed || item.name.toLowerCase().includes(filter.toLowerCase())).map(item => {
          const active = item.projectId === projectId
          return <div className="wt-project" key={item.projectId}>
            <button className="wt-project-row" aria-current={active ? 'true' : undefined}
              aria-label={sidebarCollapsed ? item.name : undefined} title={sidebarCollapsed ? item.name : item.path}
              onClick={() => { if (active) setExpanded(value => !value); else { setExpanded(true); select(item.projectId) } }}>
              {active && expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <Folder size={15} /><span>{item.name}<small>{trustLabel[item.trust]} · {item.availability}</small></span>
            </button>
            {active && expanded && projectInventory?.kind === 'git' && projectInventory.worktrees.map(entry =>
              <button className="wt-worktree" key={entry.worktreeId} title={entry.path}
                aria-label={sidebarCollapsed ? (entry.kind === 'primary' ? 'Primary checkout' : 'Linked worktree') : undefined}
                aria-current={entry.worktreeId === projectInventory.worktreeId ? 'true' : undefined}
                onClick={() => {
                  if (entry.projectId) select(entry.projectId)
                  else setMessage('Register this worktree through the native project chooser first.')
                }}>
                <GitBranch size={15} /><span>{entry.kind === 'primary' ? 'Primary checkout' : 'Linked worktree'}
                  <small>{entry.detached ? 'Detached HEAD' : entry.branch ?? entry.availability}{entry.locked ? ' · Locked' : ''}</small></span>
              </button>)}
            {active && expanded && projectInventory?.kind === 'non-git' && <small className="wt-project-note">Non-Git directory</small>}
            {active && expanded && projectInventory?.kind === 'unsupported' && <small className="wt-project-note">Git layout unsupported</small>}
          </div>
        })}
        {!projects && <p>Loading projects…</p>}
        {projects?.length === 0 && <p>No projects registered.</p>}
      </div>
      {window.ghostActivityDemo && <Suspense fallback={null}>
        <ActivityDemoPanel report={setDemoProjection} visible={visible && documentVisible} />
      </Suspense>}
      <ActivityMascot activity={activity} provenance={provenance} visible={visible && documentVisible} motion={visible && documentVisible} />
      <footer><button aria-label="Settings" title="Settings" onClick={() => openSettings('terminal')}><Settings size={15} /> <span>Settings</span></button>
        {fixture && <small>Developer fixture</small>}</footer>
    </aside>
    <main className="wt-main">
      <div className="wt-workbar">
        <div className="wt-workspaces" aria-label="Workspaces">
          {project && [{ id: defaultWorkspace, title: 'Workspace' }, ...projectLayouts.filter(item => item.id !== defaultWorkspace)].map(item =>
            <button key={item.id} aria-pressed={activeWorkspaceId === item.id} onClick={() => {
              setWorkspaceId(item.id); setTab('Terminal'); setMaximize(undefined)
            }}>{item.title}</button>)}
          {project && <button className="wt-icon" aria-label="Add workspace" title="Add workspace" onClick={addWorkspace}><Plus size={14} /></button>}
        </div>
        <RuntimePicker bridge={bridge} />
        <button
          type="button"
          className="wt-icon"
          aria-label="Toggle files and editor panel"
          title="Toggle files & editor panel"
          aria-pressed={filesPanelOpen}
          onClick={() => setFilesPanelOpen(value => !value)}
        >
          <Files size={15} aria-hidden="true" />
        </button>
        {fixture && <button className="wt-icon" title="New terminal" aria-label="New terminal" disabled={!canCreate} onClick={() => create()}>
          <TerminalSquare size={16} /><Plus size={11} />
        </button>}
      </div>
      <nav className="wt-tabs" role="tablist" aria-label="Workspace panels" onKeyDown={event => {
        const index = tabs.indexOf(tab)
        const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1]
          : event.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length]
          : event.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length] : null
        if (next) { event.preventDefault(); setTab(next); document.getElementById('wt-tab-' + next)?.focus() }
      }}>
        {tabs.map(item => <button key={item} id={'wt-tab-' + item} role="tab" aria-selected={item === tab}
          aria-controls="wt-active-panel" tabIndex={item === tab ? 0 : -1} onClick={() => setTab(item)}>{item}</button>)}
        {project && <button className="wt-trust" onClick={() => openSettings('security')}>{trustLabel[project.trust]}</button>}
      </nav>
      {message && <div className="wt-notice" role="status">{message}</div>}
      <div id="wt-active-panel" className="wt-content wt-content--split" role="tabpanel" aria-labelledby={'wt-tab-' + tab}>
        <div className="wt-content-primary">
          <div className="wt-viewport" ref={area} hidden={tab !== 'Terminal'}>
          {!tree && <div className="wt-empty">
            <TerminalSquare size={24} />
            <h2>{project ? 'No open terminals' : 'Select a project'}</h2>
            <p>{!project ? 'Register a local directory to view its worktrees and Workspace details.'
              : fixture ? (trusted ? 'Open a terminal in this disposable workspace.' : 'Authorize this disposable workspace before opening a terminal.')
                : 'Opening a native shell in this project is not enabled yet.'}</p>
            {!fixture && terminalPreviewAvailable && bridge.openTerminalPreview && (
              <button type="button" disabled={busy} onClick={() => void run(async () => {
                const result = await bridge.openTerminalPreview?.()
                if (result === 'started') setMessage('Opening the disposable Ghost Terminal preview…')
                if (result === 'already-open') setMessage('The disposable Ghost Terminal preview is already open.')
              })}>
                Open disposable terminal preview
              </button>
            )}
            {fixture && project && (trusted
              ? <button disabled={!canCreate} onClick={() => create()}>New terminal</button>
              : <button disabled={!target || busy} onClick={() => openSettings('security')}>Review workspace trust</button>)}
          </div>}
          {fixture && <div className="wt-surface" style={{ width: layout.width, height: layout.height }}>
            <Suspense fallback={<span className="wt-render-loading" role="status">Loading terminals…</span>}>{sessions.map(session => <TerminalPane key={session.id} bridge={fixture} session={session}
              rect={showing ? layout.leaves.get(session.id) : undefined} active={focus === session.id} maximized={maximized === session.id}
              prefs={prefs} dark={dark} pending={busy} canSplit={canCreate} focus={() => setFocus(session.id)}
              split={edge => create(session.id, edge)} close={() => void run(() => fixture.close(session.id))}
              toggleMaximize={() => { setFocus(session.id); setMaximize(value => value === session.id ? undefined : session.id) }}
              move={(from, zone) => {
                const next = splitId()
                update(value => value && movePane(value, from, session.id, zone, next))
                setFocus(from)
              }} report={setMessage} />)}</Suspense>
            {layout.dividers.map(divider => <button key={divider.id} className="wt-divider"
              aria-label={divider.axis === 'horizontal' ? 'Resize left and right panes' : 'Resize top and bottom panes'}
              style={{ left: divider.rect.x, top: divider.rect.y, width: divider.rect.width, height: divider.rect.height }}
              data-axis={divider.axis} onPointerDown={event => {
                if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId)
              }} onPointerMove={event => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(divider, event)
              }} onKeyDown={event => resize(divider, event)} />)}
          </div>}
        </div>
        {tab !== 'Terminal' && <section className="wt-panel">
          <h2>{tab}</h2>
          {tab === 'Overview' && (project ? <>
            <dl><dt>Project</dt><dd>{project.name}</dd><dt>Directory</dt><dd>{project.path}</dd>
              <dt>Availability</dt><dd>{project.availability}</dd><dt>Shell trust</dt><dd>{trustLabel[project.trust]}</dd></dl>
            <button disabled={busy} onClick={() => openSettings('security')}>Manage trust</button>
            <button disabled={busy || sessions.some(session => session.target.projectId === project.projectId)} onClick={() => {
              if (!window.confirm('Remove the project registration? Files will stay on disk.')) return
              void run(async () => {
                await bridge.removeProject(project.projectId)
                setLayouts(items => items.filter(item => item.projectId !== project.projectId))
                window.dispatchEvent(new Event(projectsChanged))
              })
            }}>Remove registration</button>
          </> : <p>Select a registered project.</p>)}
          {tab === 'Changes' && (
            <>
              {target ? <GitChanges key={target.projectId + target.worktreeId} bridge={bridge} target={target} /> : <p>Select an available Git worktree.</p>}
              {linkedBot && (
                <div style={{ marginTop: 16 }}>
                  <WorkspaceGitChanges botId={linkedBot.id} />
                </div>
              )}
            </>
          )}
          {tab === 'Output' && (
            linkedBot ? (
              <WorkspaceOutputTab
                contextKey={`bot:${linkedBot.id}`}
                contextKind="bot"
                ownerId={linkedBot.id}
                isMockMode={false}
              />
            ) : (
              <p>Link a bot workspace to inspect run, tool, and build/test execution output.</p>
            )
          )}
          {tab === 'Agents' && <AgentsPanel bridge={bridge} />}
        </section>}
        </div>
        {filesPanelOpen && (
          <>
            <div
              className="wt-files-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize files panel"
              tabIndex={0}
              onPointerDown={(event) => {
                event.preventDefault()
                const startX = event.clientX
                const startWidth = filesPanelWidth
                const onMove = (ev: globalThis.PointerEvent) => {
                  const delta = startX - ev.clientX
                  setFilesPanelWidth(Math.min(720, Math.max(240, startWidth + delta)))
                }
                const onUp = () => {
                  window.removeEventListener('pointermove', onMove)
                  window.removeEventListener('pointerup', onUp)
                }
                window.addEventListener('pointermove', onMove)
                window.addEventListener('pointerup', onUp)
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') {
                  event.preventDefault()
                  setFilesPanelWidth(w => Math.min(720, w + 16))
                } else if (event.key === 'ArrowRight') {
                  event.preventDefault()
                  setFilesPanelWidth(w => Math.max(240, w - 16))
                }
              }}
            />
            <aside className="wt-files-panel" style={{ width: `${filesPanelWidth}px` }} aria-label="Files and editor">
              {linkedBot ? (
                <WorkspaceFilesTab
                  contextKey={`bot:${linkedBot.id}`}
                  contextKind="bot"
                  ownerId={linkedBot.id}
                  contextLabel={project?.name ?? linkedBot.name}
                  workspacePath={project?.path ?? linkedBot.workspacePath}
                  isMockMode={false}
                  visible={visible && filesPanelOpen}
                />
              ) : (
                <div className="wt-panel">
                  <h2>Files &amp; Editor</h2>
                  <p className="gb-muted">Select or link a bot workspace to browse and edit project files here.</p>
                </div>
              )}
            </aside>
          </>
        )}
      </div>
    </main>
  </div>
}
