import { createPortal } from 'react-dom'
import { idlePanes } from './panelRows.ts'
import { openFileRefEvent, projectRelative, setFileCheck, type FileRef } from '../state/fileRef.ts'
import { errorText } from '../state/userText.ts'
import { WorkspaceBrowserTab } from '../components/workspace/WorkspaceBrowserTab.tsx'
import { ProjectGitPanel, type DiffTarget } from './ProjectGitPanel.tsx'
import { hasUnsentNotes } from '../state/diffNotes.ts'
import { useCallback, lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, useSyncExternalStore } from 'react'
import { AskDialog } from '../components/AskDialog.tsx'
import { AgentSetupList } from '../components/AgentSetup.tsx'
import { MenuButton, MenuItem } from '../components/Menu.tsx'
import { agentsChanged, missingAgents, openAgentSetup, useAgentSetup } from '../state/agentSetup.ts'
import { LayoutGrid, Check, FileText, GitBranch, PanelRight, Pencil, Plus, ShieldCheck, TerminalSquare, X } from 'lucide-react'
import type { BotRecord, GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import { AGENT_CLI_LABELS, type AgentCli, type ProjectEntry, type WorktreeEntry, type WorktreeInventory } from '@ghost-bot/shared-types/project-registry'
import { type FixtureTerminalBridge, type ShellProfile, type TerminalSession, type WorkspaceTerminalBridge } from '@ghost-bot/shared-types/terminal-fixture'
import type { WorkspaceSettingsSection } from '../App.tsx'
import type { ActivityProjection } from '@ghost-bot/shared-types/activity'
import { ActivityMascot } from './ActivityMascot.tsx'
import { ProjectFilesPanel } from './ProjectFilesPanel.tsx'
import { WorkspaceGitChanges } from '../components/workspace/WorkspaceGitChanges.tsx'
import { trustLabel } from './ProjectSettings.tsx'
import { projectsChanged, readWorktrees, refreshProjects, retryInspection, TerminalProjectSelectedEvent, watchWorktrees } from './projectRegistryEvents.ts'
import { arrange, geometry, leaf, maxPanes, movePane, panes, resized, retain, withLeaf, type Divider, type Edge } from './layout.ts'
import { defaultWorkspace, layoutKey, restoreLayouts, splitId, type WorkspaceLayout } from './terminalLayouts.ts'
import { onWindows, readTerminalPreferences, terminalPreferencesChanged, windowsShells } from './terminalPreferences.ts'
import { WorkspaceState } from '../components/WorkspaceState.tsx'
import { projectListState, terminalSurfaceState, type WorkspaceActionId } from './workspaceStates.ts'
import type { AgentSession } from '@ghost-bot/shared-types/ipc'
import { SessionsPanel, resumeCommand } from './SessionsPanel.tsx'
import { chatPlace, moveTab, requestWorkspace, taskChatOpen, watchChat, workspaceRequest, type WorkspaceRequest } from './workspaceEvents.ts'
import { continues, loseConversation, type OpenedAgent } from './terminalAgent.ts'
import { pickCell, projectNames, projectParents } from './panelCell.ts'
import { busyTerminals, paneById, runInNewTerminal, watchBusy, listTerminals, paneTitles, readTerminalOutput, settledOutput, looksRunning, commandRunning, agentNow, noteFolders, shownAgent, takenOverName, terminalName } from './terminalLink.ts'
import { agentCommand, codexToReopen, forgetAgentPane, noteRunningAgents, panesToReopen, readAgentPanes, saveAgentPane, withWaiting, type AgentPane, type RunChoice } from './agentPanes.ts'
import { TerminalScreen } from '../components/CommandCard.tsx'
import { NewDialog, type NewKind } from './NewDialog.tsx'
import { ProjectPanel } from './ProjectPanel.tsx'
import { parseClosed } from './panelRows.ts'
import claudeMark from './runtime/claude.svg'
import codexMark from './runtime/codex.svg'
import antigravityMark from './runtime/antigravity.svg'

const agentMarks: Record<AgentCli, string> = { claude: claudeMark, codex: codexMark, antigravity: antigravityMark }
/** How to install an agent that is not on this computer; its button stays, faint, and says this. */

const ActivityDemoPanel = lazy(() => import('./ActivityDemoPanel.tsx').then(module => ({ default: module.ActivityDemoPanel })))
const TerminalPane = lazy(() => import('./TerminalPane.tsx').then(module => ({ default: module.TerminalPane })))
const inspectorTabs = ['Changes', 'Files', 'Sessions', 'Browser'] as const
type InspectorTab = typeof inspectorTabs[number]
type CenterTab = 'Terminal' | 'Editor'

type ProjectTarget = { projectId: string; worktreeId: string | null }

const directoryLabel = {
  available: 'Connected', changed: 'Folder identity changed', missing: 'Folder not found', denied: 'Permission denied', unavailable: 'Folder unavailable',
} as const
const limitNote = `${maxPanes} terminals is the limit. Close one to open another.`
const workspaceSelection = 'ghost-workspace-selection-v1'
const fileSplitKey = 'ghost-workspace-file-split-v1'

function getStored(key: string, fixture = true) {
  try { return (fixture ? sessionStorage : localStorage).getItem(key) } catch { return null }
}
function store(key: string, value: string, fixture = true) {
  try { (fixture ? sessionStorage : localStorage).setItem(key, value) } catch { /* presentation can continue without storage */ }
}

/** Why an action failed, in words the person can use. */
function failureText(error: unknown): string {
  const message = errorText(error, '')
  if (message.includes('Select the original folder')) return 'Select the original folder to reconnect. If it moved, register the new folder.'
  if (message.includes('directory changed') || message.includes('is no longer current')) return 'The project folder changed. Reconnect it before opening a terminal.'
  if (/Could not start (Ptyxis|Ghostty|kitty)\./.test(message)) return `Could not start ${/Could not start (Ptyxis|Ghostty|kitty)\./.exec(message)![1]}. Check that the terminal is installed and available.`
  if (message.includes('system terminal is not available')) return 'The system terminal is not available. Install Ptyxis, Ghostty or kitty.'
  if (message.includes('Could not confirm embedded terminal cleanup')) return 'Could not confirm that the embedded terminals stopped. The project is still registered.'
  if (/uncommitted changes|not a worktree|worktree remove/.test(message)) return errorText(message, 'Could not remove the worktree.').slice(0, 300)
  if (message.includes('This shell is not installed')) return 'That shell is not installed. Git Bash comes with Git for Windows.'
  if (message.includes('Close a terminal before opening another')) return limitNote
  if (/supervisor|native PTY|launch denied/i.test(message)) return 'The terminal could not start. Try again; the cause is in terminal-supervisor.log in the app’s logs folder.'
  return 'Workspace action could not be completed. Check availability and trust.'
}

export function Workspace({ bridge, fixture, terminal, visible, follow = false, sidebarCollapsed, toggleSidebar, openSettings, onTerminalSessionsChange, makeRoom, sharedPanel = false }: {
  /** A diff was asked for: fold what is in its way. */
  makeRoom?: () => void
  /** The chat's right panel stands in for the inspector (DesktopShell.tsx); Git, Files and Sessions draw into it. */
  sharedPanel?: boolean
  bridge: GhostBotBridge
  fixture?: FixtureTerminalBridge
  terminal?: WorkspaceTerminalBridge
  visible: boolean
  /** Chat and Split: the project is the chat's. Terminal has its own. */
  follow?: boolean
  sidebarCollapsed: boolean
  toggleSidebar: () => void
  openSettings: (section: WorkspaceSettingsSection) => void
  openChatPanel?: (panel: unknown) => void
  onTerminalSessionsChange?: (sessions: TerminalSession[]) => void
}) {
  const [projects, setProjects] = useState<ProjectEntry[]>()
  const [registryError, setRegistryError] = useState(false)
  /** The project chosen in Terminal. */
  const [own, setOwn] = useState<string | null>(null)
  /** Another project's terminals, opened on purpose from this chat; opening another chat ends it. */
  const [visit, setVisit] = useState<{ chat: string; projectId: string }>()
  const place = useSyncExternalStore(watchChat, chatPlace)
  // Worked out at every render, never copied: beside a chat there is no second project that could stay behind.
  const homeId = follow && place ? projects?.find(item => place.projectId ? item.projectId === place.projectId : item.path === place.path)?.projectId : undefined
  const visiting = homeId && visit?.chat === place?.key && visit?.projectId !== homeId && projects?.some(item => item.projectId === visit?.projectId) ? visit?.projectId : undefined
  const projectId = visiting ?? homeId ?? own
  const following = useRef(follow)
  following.current = follow
  const setProjectId = useCallback((id: string | null) => {
    setOwn(id)
    const chat = chatPlace()
    setVisit(id && chat && following.current ? { chat: chat.key, projectId: id } : undefined)
  }, [])
  useEffect(() => { if (!follow) setVisit(undefined) }, [follow])
  // Terminal goes on with what Split showed.
  useEffect(() => {
    if (!follow || !visible || !homeId || !projectId || own === projectId) return
    setOwn(projectId)
    void bridge.selectProject(projectId).catch(() => undefined)
  }, [bridge, follow, visible, homeId, projectId, own])
  const [inventory, setInventory] = useState<{ projectId: string; value?: WorktreeInventory }>()
  const [bots, setBots] = useState<BotRecord[]>([])
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [inspectorWidth, setInspectorWidth] = useState(380)
  const [explorerHost, setExplorerHost] = useState<HTMLDivElement | null>(null)
  const [centerTab, setCenterTab] = useState<CenterTab>('Terminal')
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('Changes')
  // While the chat shows, its right panel can host the inspector body (workspaceEvents.ts).
  const [embedSlot, setEmbedSlot] = useState<HTMLElement | null>(null)
  // The chat's right panel shows one running terminal itself; it is the same pane, moved there while the chat shows.
  const [dock, setDock] = useState<{ slot: HTMLElement; id: string }>()
  /** A terminal asked for in a project that is not read yet: it opens once it is, and never after leaving that project. */
  const [pendingCreate, setPendingCreate] = useState<{ projectId: string; agent?: AgentCli | undefined; shell?: ShellProfile | undefined; from?: string; edge?: Edge }>()
  /** A changed file the chat panel asked Git to open. */
  const [focusPath, setFocusPath] = useState<string>()
  const embedded = (sharedPanel || !visible) && Boolean(embedSlot)
  const inspecting = (visible && inspectorOpen && !sharedPanel) || embedded
  // Terminal can stay mounted while Chat shows; its worktree list is only re-read while it is on screen.
  const shown = useRef(false)
  shown.current = visible || embedded
  // Opening a file or a diff needs the centre: from the chat, that means Split.
  const needCentre = () => { if (!visible) requestWorkspace({ kind: 'inspector', tab: inspectorTab }) }
  const [openFiles, setOpenFiles] = useState<Record<string, { open: string[]; active?: string }>>({})
  const [drafts, setDrafts] = useState<ReadonlySet<string>>(() => new Set())
  /** What a command printed, opened from a chat: one tab after the files, in any project. */
  const [output, setOutput] = useState<{ name: string; text: string }>()
  const [outputFront, setOutputFront] = useState(false)
  // Electron turns this into a question in the main process; unsaved files and running terminals die with the window.
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { if (drafts.size > 0 || listTerminals().length > 0 || hasUnsentNotes()) event.preventDefault() }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [drafts])
  const [terminalPreviewAvailable, setTerminalPreviewAvailable] = useState(false)
  const [agentClis, setAgentClis] = useState<AgentCli[]>([])
  useEffect(() => {
    if (fixture) return
    let active = true
    const read = () => void bridge.getAppInfo().then(info => {
      if (!active) return
      setTerminalPreviewAvailable(info.terminalPreviewAvailable === true)
      setAgentClis(info.agentClis ?? [])
    }).catch(() => {})
    read()
    window.addEventListener(agentsChanged, read)
    return () => { active = false; window.removeEventListener(agentsChanged, read) }
  }, [bridge, fixture])
  const setup = useAgentSetup()
  const [renamingWorkspace, setRenamingWorkspace] = useState<{ id: string; title: string }>()
  const saveWorkspaceName = () => {
    const target = renamingWorkspace
    setRenamingWorkspace(undefined)
    const title = target?.title.trim()
    if (!target || !title) return
    setLayouts(current => current.map(item => item.id === target.id ? { ...item, title } : item))
  }
  const [workspaceToClose, setWorkspaceToClose] = useState<WorkspaceLayout>()
  const [workspaceId, setWorkspaceId] = useState(() => getStored(workspaceSelection, Boolean(fixture)) ?? defaultWorkspace)
  const [layouts, setLayouts] = useState<WorkspaceLayout[]>(() => fixture ? [] : restoreLayouts(getStored(layoutKey, false), []))
  const [sessions, setSessions] = useState<TerminalSession[]>([])
  const [demoProjection, setDemoProjection] = useState<ActivityProjection | null>(null)
  const [documentVisible, setDocumentVisible] = useState(!document.hidden)
  const [restored, setRestored] = useState(!terminal)
  const [focus, setFocus] = useState<string>()
  const [maximize, setMaximize] = useState<string>()
  const [message, setMessage] = useState('')
  const [transient, setTransient] = useState<{ message: string }>()
  useEffect(() => {
    if (!transient || message !== transient.message) return
    const timer = setTimeout(() => {
      setMessage(current => current === transient.message ? '' : current)
      setTransient(undefined)
    }, 6500)
    return () => clearTimeout(timer)
  }, [message, transient])
  function announce(message: string) {
    setTransient({ message })
    setMessage(message)
  }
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
  // Ended terminals stay on screen until closed, but only running ones count towards the limit.
  const full = sessions.filter(item => item.state === 'live').length >= maxPanes
  const files = (projectId ? openFiles[projectId] : undefined) ?? { open: [] }
  // The stored tab can outlive what it showed (closed, or another project selected).
  const view: CenterTab = centerTab === 'Editor' && !files.active ? 'Terminal' : centerTab
  const tabKey = view === 'Editor' ? 'file:' + files.active : view
  // Open files sit in their own pane beside the terminals; with no terminal they take the whole centre.
  const outputShown = Boolean(output) && (outputFront || !files.active)
  const filesShown = Boolean(files.active) || outputShown
  const splitFiles = Boolean(tree) && filesShown
  const showing = visible && (Boolean(tree) || !filesShown)
  const [fileShare, setFileShare] = useState(() => {
    const saved = Number(getStored(fileSplitKey, Boolean(fixture)))
    return Number.isFinite(saved) && saved >= 0.2 && saved <= 0.8 ? saved : 0.5
  })
  useEffect(() => { store(fileSplitKey, String(fileShare), Boolean(fixture)) }, [fileShare, fixture])
  const maximized = maximize && panes(tree).some(pane => pane.id === maximize) ? maximize : undefined
  const layout = geometry(maximized ? leaf(maximized) : tree, dimensions.width, dimensions.height)
  const focusedTerminal = sessions.find(item => item.id === focus && layout.leaves.has(item.id))
    ?? sessions.find(item => layout.leaves.has(item.id))
  const terminalActivity = focusedTerminal?.state === 'disconnected' ? 'disconnected' : focusedTerminal ? 'unknown' : 'idle'
  const activity = demoProjection?.activity ?? terminalActivity
  const provenance = demoProjection?.provenance === 'synthetic-demo' ? 'Synthetic demo'
    : demoProjection?.provenance === 'fixture-structured' ? 'Structured fixture'
    : demoProjection?.provenance === 'fixture-interactive' ? 'Interactive fixture' : focusedTerminal ? 'terminal running' : ''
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

  const linkedBot = project ? bots.find(bot => bot.workspacePath === project.path) : undefined

  const trusted = project?.trust === 'remembered' || project?.trust === 'session'

  useEffect(() => { onTerminalSessionsChange?.(sessions) }, [onTerminalSessionsChange, sessions])
  useEffect(() => {
    let active = true
    let request = 0
    const refresh = async (event?: Event) => {
      const version = ++request
      try {
        const result = await refreshProjects(bridge, event)
        if (!active || version !== request) return
        setRegistryError(false)
        setMessage(message => message === 'Project registry unavailable.' ? '' : message)
        setProjects(result.projects)
        for (const item of result.projects) projectNames.set(item.projectId, item.name)
        noteFolders(result.projects.flatMap(item => [item.name, item.path]))
        setOwn(id => result.projects.some(item => item.projectId === id)
          ? id : result.selectedProjectId ?? result.projects[0]?.projectId ?? null)
      } catch {
        if (active && version === request) {
          setRegistryError(true)
          setMessage('Project registry unavailable.')
        }
      }
    }
    const update = (event: Event) => {
      if (event instanceof TerminalProjectSelectedEvent) {
        setProjectId(event.projectId)
        setWorkspaceId(defaultWorkspace)
        setMaximize(undefined)
        setCenterTab('Terminal')
        if (event.terminalId) { setFocus(event.terminalId); focusAfterCreate.current = event.terminalId }
      }
      void refresh(event)
    }
    void refresh()
    window.addEventListener(projectsChanged, update)
    return () => { active = false; window.removeEventListener(projectsChanged, update) }
  }, [bridge])

  useEffect(() => {
    if (!projectId) return
    const request = new AbortController()
    const { signal } = request
    let stopWatching = () => {}
    void readWorktrees(() => bridge.listProjectWorktrees(projectId), signal).then(value => {
      if (signal.aborted) return
      setInventory({ projectId, value })
      setMessage(message => message === 'Worktree inventory unavailable.' ? '' : message)
      // A branch switched while the window keeps focus (an embedded terminal) has no focus event to reload on;
      // a change reloads the projects, which reads this list again and the chat's project rows too.
      stopWatching = watchWorktrees(() => bridge.listProjectWorktrees(projectId), value,
        () => window.dispatchEvent(new Event(projectsChanged)),
        undefined, () => document.visibilityState === 'visible' && shown.current)
    }).catch(() => {
      if (!signal.aborted) { setInventory({ projectId }); setMessage('Worktree inventory unavailable.') }
    })
    return () => { request.abort(); stopWatching() }
  }, [bridge, projectId, projects])

  useEffect(() => {
    let active = true
    const theme = new MutationObserver(() => setDark(document.documentElement.dataset.theme !== 'light'))
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const preferences = () => setPrefs(readTerminalPreferences())
    window.addEventListener(terminalPreferencesChanged, preferences)
    let release: (() => void) | undefined
    if (terminal) {
      let ready = false
      let revision = 0
      const refresh = async () => {
        const stamp = ++revision
        try {
          const values = (await terminal.sessions()).filter(session => !session.chat)
          if (!active || stamp !== revision) return
          setSessions(values)
          if (!ready) {
            ready = true
            setLayouts(restoreLayouts(getStored(layoutKey, Boolean(fixture)), withWaiting(values)))
            setRestored(true)
          } else {
            const ids = new Set(withWaiting(values).map(session => session.id))
            setLayouts(current => current.map(item => ({ ...item, tree: retain(item.tree, id => ids.has(id)) })))
          }
        } catch { if (active) setMessage('Terminal supervisor unavailable.') }
      }
      release = terminal.changes(() => { void refresh() })
      void refresh()
      void terminal.setProfile(readTerminalPreferences().shell).catch(() => {
        if (active) setMessage('Could not load the default shell preference.')
      })
    }
    return () => { active = false; release?.(); theme.disconnect(); window.removeEventListener(terminalPreferencesChanged, preferences) }
  }, [fixture, terminal])

  useEffect(() => {
    if (!projects || !restored || registryError) return
    const registered = new Set(projects.map(item => item.projectId))
    setLayouts(current => current.some(item => !registered.has(item.projectId))
      ? current.filter(item => registered.has(item.projectId)) : current)
  }, [projects, restored, registryError])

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
      // A pane that is not laid out yet cannot take the focus: asked again when it is.
      if (document.activeElement !== input) return false
      focusAfterCreate.current = undefined
      return true
    }
    if (focus()) return
    // The fixture-only xterm module can arrive after the session metadata.
    const observer = new MutationObserver(() => { if (focus()) observer.disconnect() })
    observer.observe(viewport, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] })
    return () => observer.disconnect()
  }, [layouts, sessions, showing])

  async function run(operation: () => Promise<unknown>) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setMessage('')
    try { await operation() }
    catch (error) {
      setMessage(failureText(error))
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
  /** Brings a terminal from the project list to the centre, also when it sits in another layout or in none. */
  function reveal(session: TerminalSession, all = sessions) {
    const owner = session.target.projectId
    const show = () => {
      const next = restoreLayouts(JSON.stringify(layouts), all)
      const home = next.find(item => item.projectId === owner && panes(item.tree).some(pane => pane.id === session.id))
      setLayouts(next)
      setWorkspaceId(home?.id ?? defaultWorkspace)
      setCenterTab('Terminal')
      setFocus(session.id)
      setMaximize(undefined)
    }
    if (owner === projectId) show()
    else void run(async () => { await bridge.selectProject(owner); setProjectId(owner); show() })
  }
  function select(id: string) {
    if (id === projectId) return
    void run(async () => { await bridge.selectProject(id); setProjectId(id); setWorkspaceId(defaultWorkspace); setMaximize(undefined) })
  }
  const busyPanes = useSyncExternalStore(watchBusy, busyTerminals)
  const titles = useSyncExternalStore(watchBusy, paneTitles)
  useSyncExternalStore(watchBusy, settledOutput)
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null)
  const [statusSlot, setStatusSlot] = useState<HTMLElement | null>(null)
  useEffect(() => { setTitleSlot(document.getElementById('wt-titlebar-tools')); setStatusSlot(document.getElementById('wt-top-status')) }, [])
  const [adding, setAdding] = useState<{ kind: NewKind; projectId?: string }>()
  // Linked worktrees sit under their primary project, not beside it. Learned from each inventory, kept across restarts.
  const [parents, setParents] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('ghost-worktree-parents') ?? '{}') as Record<string, string> } catch { return {} }
  })
  projectParents.clear()
  for (const [id, parent] of Object.entries(parents)) projectParents.set(id, parent)
  const groupId = projectId ? parents[projectId] ?? projectId : undefined
  const inventoryValue = inventory?.value
  const [seen, setSeen] = useState<Record<string, WorktreeEntry[]>>(() => {
    try { return JSON.parse(localStorage.getItem('ghost-worktrees') ?? '{}') as Record<string, WorktreeEntry[]> } catch { return {} }
  })
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => parseClosed(getStored('ghost-project-panel-closed', false)))
  // A folder that was reconnected, or is no longer a repository, must not keep the branches of the old one in the list.
  const forgetWorktrees = (id: string) => setSeen(current => {
    if (!(id in current)) return current
    const { [id]: _, ...next } = current
    localStorage.setItem('ghost-worktrees', JSON.stringify(next))
    return next
  })
  useEffect(() => {
    if (inventoryValue?.kind === 'non-git' && inventory) forgetWorktrees(inventory.projectId)
    if (inventoryValue?.kind !== 'git') return
    const primary = inventoryValue.worktrees.find(entry => entry.kind === 'primary')?.projectId
    if (!primary) return
    setSeen(current => {
      if (JSON.stringify(current[primary]) === JSON.stringify(inventoryValue.worktrees)) return current
      const next = { ...current, [primary]: inventoryValue.worktrees }
      localStorage.setItem('ghost-worktrees', JSON.stringify(next))
      return next
    })
    setParents(current => {
      const next = { ...current }
      delete next[primary]
      for (const entry of inventoryValue.worktrees) if (entry.kind === 'linked' && entry.projectId) next[entry.projectId] = primary
      if (JSON.stringify(next) === JSON.stringify(current)) return current
      localStorage.setItem('ghost-worktree-parents', JSON.stringify(next))
      return next
    })
  }, [inventoryValue])
  /** Opens a terminal in exactly this project and worktree. `at` is what was on screen when it was asked for. */
  function create(at: ProjectTarget | undefined, { from, edge, agent, past, shell }: { from?: string; edge?: Edge; agent?: AgentCli | undefined; past?: AgentSession; shell?: ShellProfile | undefined } = {}) {
    if (!terminal || !at || at.projectId !== projectId || project?.availability !== 'available' || !restored ||
        full || (from && !trusted)) return
    void run(async () => {
      if (!trusted) {
        const authorized = await bridge.authorizeProjectShell(at)
        if (!authorized) return
      }
      // Main and the daemon still revalidate the selected target and permission at launch.
      // Agents are typed into a shell so the app knows which conversation each pane holds and can reopen it.
      const kind = past?.agent ?? (fixture ? undefined : agent)
      const session = await terminal.create(at, { cols: 80, rows: 24 }, kind || !agent ? shell && { profile: shell } : { agent })
      if (kind) {
        const folder = branch?.path ?? project.path
        const sessionId = past?.id ?? (kind === 'claude' ? crypto.randomUUID() : undefined)
        const command = past ? resumeCommand(past, session.profile) : agentCommand(kind, sessionId, false)
        await terminal.rename(session.id, `${AGENT_CLI_LABELS[kind]} ${/\d+$/.exec(session.title)?.[0] ?? ''}`.trim()).catch(() => undefined)
        saveAgentPane({ key: crypto.randomUUID(), projectId: at.projectId, worktreeId: at.worktreeId ?? undefined,
          agent: kind, terminal: session.id, started: Date.now(), sessionId, cwd: past?.cwd ?? folder })
        if (command) void runInNewTerminal(session.id, command).then(ok => { if (!ok) setMessage('Could not start the agent. Run it yourself: ' + command) })
      }
      setSessions(current => current.some(item => item.id === session.id) ? current : [...current, session])
      focusAfterCreate.current = session.id
      // The panel is about the new terminal; from the chat it opens there.
      pickCell(session.id)
      const next = splitId()
      const ids = Array.from({ length: maxPanes }, splitId)
      // Ended terminals can fill this layout; the new one then opens in another.
      if (panes(tree).length >= maxPanes) reveal(session, [...sessions, session])
      else update(current => current && from && edge
        ? withLeaf(current, from, leaf(session.id), edge, next)
        : arrange([...panes(current), leaf(session.id)], () => ids.shift()!))
      setCenterTab('Terminal')
      setFocus(session.id)
      setMaximize(undefined)
      if (!trusted) {
        const event = new Event(projectsChanged)
        window.dispatchEvent(event)
        await refreshProjects(bridge, event).catch(() => undefined)
      }
    })
  }
  /** An agent for a prompt in the chat, in that chat's own project and worktree. What Terminal has selected stays as it is.
   *  `after`: a terminal whose agent has closed; its conversation goes on in the new one. */
  async function openAgent(id: string, choice: RunChoice, after?: string): Promise<OpenedAgent> {
    const { cli: agent, model, effort } = choice
    const owner = projects?.find(item => item.projectId === id)
    if (!terminal || !restored) return { error: 'This build cannot open terminals.' }
    if (!owner) return { error: 'This project is not in Ghost Terminal any more.' }
    if (owner.availability !== 'available') return { error: `The folder ${owner.name} is missing.`, reason: 'folder' }
    // Asked again each time: it may have been installed since. An empty list means nothing was looked for.
    const installed = (await bridge.getAppInfo().catch(() => undefined))?.agentClis ?? []
    if (installed.length && !installed.includes(agent)) return { error: `${AGENT_CLI_LABELS[agent]} is not installed on this computer.`, reason: 'missing' }
    try {
      const now = await retryInspection(() => bridge.listProjectWorktrees(id), new AbortController().signal)
      if (now.kind === 'unsupported') return { error: 'Ghost Terminal cannot read this folder’s Git data.' }
      const place = { projectId: id, worktreeId: now.worktreeId }
      const untrusted = owner.trust !== 'remembered' && owner.trust !== 'session'
      if (untrusted && !await bridge.authorizeProjectShell(place)) return { error: 'This project does not allow terminals.', reason: 'denied' }
      const old = after ? readAgentPanes().find(item => item.terminal === after) : undefined, goesOn = after && continues(after, choice)
      let cwd = goesOn && old?.cwd || owner.path
      if (after) {
        const past = goesOn && agent === 'codex' ? (await retryInspection(() => bridge.listAgentSessions!(id), new AbortController().signal)).find(item => item.id === goesOn) : undefined
        if (past) cwd = past.cwd
        if (!goesOn || !(past ?? (agent === 'claude' && (!terminal.saved || await terminal.saved(goesOn))))) {
          if (goesOn) loseConversation(goesOn)
          return { error: `The conversation of ${paneById(after)?.label ?? AGENT_CLI_LABELS[agent]} was not found on this computer. Nothing was sent. Try again opens a new one.` }
        }
      }
      const sessionId = goesOn || (agent === 'claude' ? crypto.randomUUID() : undefined)
      const elsewhere = goesOn && cwd.toLowerCase() !== owner.path.toLowerCase() ? goesOn : undefined
      let command: string | null = elsewhere ? null : agentCommand(agent, sessionId, Boolean(goesOn), goesOn && old ? old : choice)
      const session = await terminal.create(place, { cols: 80, rows: 24 })
      if (elsewhere) command = resumeCommand({ agent: agent as 'claude' | 'codex', id: elsewhere, cwd } as AgentSession, session.profile)
      await terminal.rename(session.id, `${AGENT_CLI_LABELS[agent]} ${/\d+$/.exec(session.title)?.[0] ?? ''}`.trim()).catch(() => undefined)
      saveAgentPane({ key: crypto.randomUUID(), projectId: id, worktreeId: place.worktreeId ?? undefined,
        agent, terminal: session.id, started: Date.now(), sessionId, cwd, model: model ?? old?.model, effort: effort ?? old?.effort, from: after })
      // A conversation lives in one pane only.
      if (old) saveAgentPane({ ...old, sessionId: undefined, moved: true })
      setSessions(current => current.some(item => item.id === session.id) ? current : [...current, session])
      setLayouts(current => restoreLayouts(JSON.stringify(current), withWaiting([...sessionsNow.current.filter(item => item.id !== session.id), session])))
      if (!command) return { error: 'The folder of this conversation cannot be typed safely into this shell. Resume it from the Sessions tab.' }
      void runInNewTerminal(session.id, command)
      if (untrusted) {
        const event = new Event(projectsChanged)
        window.dispatchEvent(event)
        await refreshProjects(bridge, event).catch(() => undefined)
      }
      return { id: session.id }
    } catch (error) {
      window.dispatchEvent(new Event(projectsChanged))
      const why = failureText(error)
      return { error: why, reason: why.includes('Reconnect it') ? 'folder' : undefined }
    }
  }
  // The pane goes at once: stopping the process tree takes a moment, and must not lock the other buttons meanwhile.
  function closePane(id: string, asked = false) {
    if (!terminal) return
    const title = sessions.find(item => item.id === id && item.state === 'live')?.title
    if (title && !asked && (busyPanes.has(id) || isAgentPane(id) || looksRunning(readTerminalOutput(id, 5))) && !window.confirm(`${terminalName(title, titles.get(id))} is still running. Close it anyway?`)) return
    setLayouts(current => current.map(item => ({ ...item, tree: retain(item.tree, pane => pane !== id) })))
    setMaximize(value => value === id ? undefined : value)
    forgetAgentPane(id)
    const stop = async () => {
      await terminal.close(id)
      const left = await terminal.sessions()
      if (left.some(session => session.id === id)) throw new Error('Terminal did not stop')
    }
    void stop().catch(async () => {
      setMessage('Could not confirm that the terminal stopped.')
      const left = (await terminal.sessions().catch(() => [])).filter(session => !session.chat)
      setLayouts(current => restoreLayouts(JSON.stringify(current), withWaiting(left)))
    })
  }
  /** The system's process list decides, not how the screen looks; then the person sees which ones go. */
  async function closeIdle() {
    const quiet = await terminal?.idle?.().catch(() => null)
    const ids = quiet ? idlePanes(sessions, id => !quiet.includes(id) || busyPanes.has(id) || isAgentPane(id)) : idleNow
    if (!ids.length) { announce('No terminal is idle: each one has something running in it.'); return }
    const names = sessions.filter(item => ids.includes(item.id)).map(item => item.title).join('\n')
    if (!window.confirm(`Close ${ids.length === 1 ? 'this idle terminal' : `these ${ids.length} idle terminals`}?\n\n${names}`)) return
    ids.forEach(id => closePane(id, true))
    announce(`Closed ${ids.length} idle ${ids.length === 1 ? 'terminal' : 'terminals'}.`)
  }
  // Agent panes that were open when the app closed come back, in every worktree, one at a time.
  const [stuck, setStuck] = useState<Record<string, string>>({})
  const [focused, setFocused] = useState(0)
  const attempts = useRef(new Map<string, number>())
  const sessionsNow = useRef(sessions)
  sessionsNow.current = sessions
  const waiting = fixture || !restored ? [] : panesToReopen(readAgentPanes(), sessions).filter(pane => projects?.some(item => item.projectId === pane.projectId))
  useEffect(() => {
    const seen = () => setFocused(value => value + 1)
    window.addEventListener('focus', seen)
    return () => window.removeEventListener('focus', seen)
  }, [])
  // An agent typed by hand, or switched with /resume, is recorded too.
  useEffect(() => {
    if (fixture || !terminal?.agents || !restored) return
    const seen = new Map<string, AgentCli | undefined>()
    const timer = setInterval(() => {
      void terminal.agents!().then(running => { if (noteRunningAgents(running, sessionsNow.current, agentNow)) setFocused(value => value + 1) }).catch(() => undefined)
      // A pane named after the agent that was there before gets the name of the one that is there now, once it was seen twice.
      for (const { id, title, state } of sessionsNow.current) {
        const agent = state === 'live' ? agentNow(id) : undefined
        const name = seen.get(id) === agent && takenOverName(title, agent, sessionsNow.current.map(item => item.title))
        seen.set(id, agent)
        if (name) void terminal.rename(id, name).catch(() => undefined)
      }
    }, 5000)
    return () => clearInterval(timer)
  }, [fixture, terminal, restored])
  function reopenPane(pane: AgentPane, fresh = false) {
    if (!terminal) return
    void run(async () => {
      const fail = (reason: string) => setStuck(current => ({ ...current, [pane.key]: reason }))
      setStuck(({ [pane.key]: _, ...rest }) => rest)
      try {
        const owner = projects?.find(item => item.projectId === pane.projectId)
        if (owner?.availability !== 'available') return fail('Its folder is not available in Ghost Terminal.')
        // Without the list nothing is known: the saved id is used, and without one the pane says it was not found.
        const list = bridge.listAgentSessions
        const sessions = pane.agent === 'codex' && list ? await retryInspection(() => list(pane.projectId), new AbortController().signal) : undefined
        const { sessionId, unused } = sessions ? codexToReopen(pane, sessions, readAgentPanes()) : { sessionId: pane.sessionId, unused: false }
        if (unused) fresh = true
        if (!fresh) {
          if (pane.agent === 'antigravity') return fail('Ghost Bot cannot reopen an Antigravity conversation.')
          if (!sessionId) return fail('Its conversation could not be found.')
          if (pane.agent === 'claude' && terminal.saved && !await terminal.saved(sessionId)) return fail('Nothing was saved for this conversation on this computer.')
        }
        // The folder as it is now, not as saved: a git init since then, or a .git taken away, changes its worktree.
        const now = await retryInspection(() => bridge.listProjectWorktrees(pane.projectId), new AbortController().signal)
        if (now.kind === 'unsupported') return fail('Ghost Terminal cannot read this folder’s Git data.')
        const place = { projectId: pane.projectId, worktreeId: now.worktreeId }
        const untrusted = owner.trust !== 'remembered' && owner.trust !== 'session'
        if (untrusted && !await bridge.authorizeProjectShell(place)) return fail('A shell was not allowed in this folder.')
        const session = await terminal.create(place, { cols: 80, rows: 24 })
        const nextId = fresh ? (pane.agent === 'claude' ? crypto.randomUUID() : undefined) : sessionId
        const elsewhere = !fresh && pane.cwd && pane.cwd.toLowerCase() !== owner.path.toLowerCase()
        const command = elsewhere ? resumeCommand({ agent: pane.agent as 'claude' | 'codex', id: nextId!, cwd: pane.cwd! } as AgentSession, session.profile)
          : agentCommand(pane.agent, nextId, !fresh, pane)
        await terminal.rename(session.id, `${AGENT_CLI_LABELS[pane.agent]} ${/\d+$/.exec(session.title)?.[0] ?? ''}`.trim()).catch(() => undefined)
        saveAgentPane({ ...pane, worktreeId: place.worktreeId ?? undefined, terminal: session.id, sessionId: nextId, cwd: fresh ? owner.path : pane.cwd })
        setSessions(current => current.some(item => item.id === session.id) ? current : [...current, session])
        // Same place in the layout; a pane that never had one is added to it.
        setLayouts(current => restoreLayouts(JSON.stringify(current).replaceAll(pane.terminal, session.id), withWaiting([...sessionsNow.current, session])))
        if (command) void runInNewTerminal(session.id, command).then(ok => { if (!ok) setMessage('Could not start the agent. Run it yourself: ' + command) })
        else setMessage('Its folder name cannot be typed safely into this shell. Resume it from the Sessions tab.')
        if (untrusted) {
          const event = new Event(projectsChanged)
          window.dispatchEvent(event)
          await refreshProjects(bridge, event).catch(() => undefined)
        }
      } catch (error) {
        // The app starts a shell only for the window in front, and looks into one or two projects at a time: at a start with
        // several panes both are a wait, not a failure.
        // Each busy round already waits a second and a half; on Windows five panes needed more than three of them.
        const tries = (attempts.current.get(pane.key) ?? 0) + 1
        attempts.current.set(pane.key, tries)
        const wait = !(error instanceof Error) ? 0 : error.message.includes('inspection is busy') ? 20 : error.message.includes('unauthorized') ? 3 : 0
        if (tries < wait) return
        fail(errorText(error, 'The terminal could not start.').slice(0, 200))
      }
    })
  }
  function retryPane(pane: AgentPane) { attempts.current.delete(pane.key); reopenPane(pane) }
  const elsewhere = waiting.find(pane => stuck[pane.key] && !panes(tree).some(item => item.id === pane.terminal))
  function showWaiting(pane: AgentPane) {
    void run(async () => {
      if (pane.projectId !== projectId) { await bridge.selectProject(pane.projectId); setProjectId(pane.projectId) }
      const next = restoreLayouts(JSON.stringify(layouts), withWaiting(sessions))
      setLayouts(next)
      setWorkspaceId(next.find(item => item.projectId === pane.projectId && panes(item.tree).some(leaf => leaf.id === pane.terminal))?.id ?? defaultWorkspace)
      setCenterTab('Terminal')
      setMaximize(undefined)
    })
  }
  function dropPane(pane: AgentPane) {
    forgetAgentPane(pane.terminal)
    setLayouts(current => current.map(item => ({ ...item, tree: retain(item.tree, id => id !== pane.terminal) })))
  }
  useEffect(() => {
    if (!terminal || busy || full || !projects || !document.hasFocus()) return
    const next = waiting.find(pane => !stuck[pane.key])
    if (next) reopenPane(next)
  }, [busy, full, projects, restored, sessions, stuck, focused])
  const [shellAllowed, setShellAllowed] = useState(false)
  useEffect(() => { void bridge.getPermissions?.().then(value => setShellAllowed(Boolean(value.value?.terminal))) }, [bridge, projectId, visible])
  const shellOpened = useRef(new Set<string>())
  useEffect(() => {
    if (fixture || !terminal || !target || !restored || busy || project?.availability !== 'available') return
    // Each workspace opens its own shell once; closing it by hand does not bring it back.
    const key = workspaceId + ':' + target.projectId + ':' + (target.worktreeId ?? '')
    const open = (tree !== null && sessions.some(session => session.target.projectId === target.projectId)) ||
      waiting.some(pane => pane.projectId === target.projectId)
    if (open) shellOpened.current.add(key)
    // Beside a chat nothing opens by itself: going through the chats would leave a shell in every project.
    if (visible && !follow && (shellAllowed || trusted) && !open && !shellOpened.current.has(key)) {
      shellOpened.current.add(key)
      create(target)
    }
  })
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
    const titles = new Set(projectLayouts.map(item => item.title))
    let suffix = 2
    while (titles.has('Workspace ' + suffix)) suffix++
    setLayouts(current => [...current, { id, projectId, title: 'Workspace ' + suffix, tree: null }])
    setWorkspaceId(id)
    setCenterTab('Terminal')
    setMaximize(undefined)
  }

  function closeWorkspace(item: WorkspaceLayout) {
    if (item.id === defaultWorkspace || item.projectId !== projectId) return
    void run(async () => {
      const ids = new Set(panes(item.tree).map(pane => pane.id))
      if (terminal && ids.size) {
        const current = await terminal.sessions()
        for (const session of current) {
          if (ids.has(session.id) && session.target.projectId === item.projectId) { await terminal.close(session.id); forgetAgentPane(session.id) }
        }
        // Panes still waiting to be reopened go with the workspace.
        for (const id of ids) forgetAgentPane(id)
        if ((await terminal.sessions()).some(session => ids.has(session.id))) {
          setMessage('Could not confirm that all terminals stopped. The workspace tab was kept.')
          return
        }
      }
      setLayouts(current => current.filter(layout => layout.id !== item.id || layout.projectId !== item.projectId))
      setWorkspaceId(current => current === item.id ? defaultWorkspace : current)
      setMaximize(undefined)
    })
  }

  const removeProject = (target = project?.projectId, remove = bridge.removeProject, done = 'Project removed. Files and chats kept.') => {
    if (!target) return
    void run(async () => {
      if (!await remove(target)) return
      setProjects(current => current?.filter(item => item.projectId !== target))
      if (target === projectId) {
        setOwn(projects?.find(item => item.projectId !== target)?.projectId ?? null)
        setVisit(undefined)
        setInventory(undefined)
        setWorkspaceId(defaultWorkspace)
        setMaximize(undefined)
        setCenterTab('Terminal')
      }
      announce(done)
      window.dispatchEvent(new Event(projectsChanged))
    })
  }

  const available = project?.availability === 'available'
  const canStart = Boolean(terminal && target && available && restored && !full && !busy)
  const canSplit = canStart && trusted
  // Beside a chat a new terminal is always the chat's, also while another project's terminals are being looked at.
  // Another worktree of the same repository is no other project: opened from the chat's list, it gets its own.
  const home = projects?.find(item => item.projectId === homeId)
  const foreign = Boolean(visiting && home && (parents[visiting] ?? visiting) !== (parents[home.projectId] ?? home.projectId))
  // While it is read, a press waits for it (pendingCreate).
  const reading = Boolean(project && available && inventory?.projectId !== projectId)
  const canOpen = foreign || reading ? Boolean(terminal && (foreign ? home : project)?.availability === 'available' && restored && !full && !busy) : canStart
  const openIn = foreign ? home : project
  const newIn = (what: string) => openIn ? `${what} in ${openIn.name}` : what
  function goHome() { setVisit(undefined); setMaximize(undefined); setCenterTab('Terminal'); pickCell(null) }
  /** Split and Relaunch in a pane's menu: next to that pane, so in its project, whatever the chat's is. */
  function openBeside({ id: from, target: { projectId: id } }: TerminalSession, edge: Edge, agent?: AgentCli) {
    if (id === target?.projectId && !busy) return create(target, { from, edge, agent })
    if (id !== projectId) setProjectId(id)
    setPendingCreate({ projectId: id, from, edge, agent })
  }
  function openNew(options: { agent?: AgentCli; shell?: ShellProfile } = {}, asked?: string) {
    const id = asked ?? openIn?.projectId
    if (!id) return
    if (full) { announce(limitNote); return }
    if (id === homeId && foreign) goHome()
    if (id === target?.projectId && !busy) create(target, options)
    else setPendingCreate({ projectId: id, ...options })
  }
  // Changed: the same folder is checked again. Missing: it was moved or renamed, and the person points at where it went.
  const canRepair = Boolean((project?.availability === 'changed' || project?.availability === 'missing') && bridge.repairProject && !fixture)
  const branch = projectInventory?.kind === 'git'
    ? projectInventory.worktrees.find(entry => entry.worktreeId === projectInventory.worktreeId)
    : undefined
  const [diffHost, setDiffHost] = useState<HTMLDivElement | null>(null)
  const [diffName, setDiffName] = useState<string>()
  const [openDiff, setOpenDiff] = useState<{ worktree: string; target: DiffTarget }>()
  const worktreeKey = target?.worktreeId ? target.projectId + ':' + target.worktreeId : ''
  const inTaskChat = useSyncExternalStore(watchChat, taskChatOpen)
  const diffTarget = !inTaskChat && openDiff?.worktree === worktreeKey ? openDiff.target : undefined
  // Files with uncommitted changes, as last reported by the Git panel.
  const [changed, setChanged] = useState<{ projectId?: string; paths: ReadonlySet<string> }>({ paths: new Set() })
  const recordChanged = useCallback((paths: string[]) => setChanged({ projectId: project?.projectId, paths: new Set(paths) }), [project?.projectId])
  const openFile = (path: string) => {
    if (!projectId) return
    needCentre()
    setOpenFiles(all => {
      const open = all[projectId]?.open ?? []
      return { ...all, [projectId]: { open: open.includes(path) ? open : [...open, path], active: path } }
    })
    setCenterTab('Editor')
    setOutputFront(false)
    setOpenDiff(undefined)
  }
  // A file named in a chat reply opens here, at its line.
  const [lineTarget, setLineTarget] = useState<{ path: string; line: number; seq: number }>()
  const [look, setLook] = useState<{ path: string; seq: number }>()
  const openRef = useRef<(ref: FileRef) => void>(() => undefined)
  openRef.current = ref => {
    const path = project ? projectRelative(project.path, ref.path) : null
    if (!path) { setMessage(project ? `${ref.path} is outside this project.` : 'Open a project to see this file.'); return }
    setInspectorTab('Files')
    openFile(path)
    if (ref.look) setLook({ path, seq: Date.now() })
    if (ref.line) setLineTarget({ path, line: ref.line, seq: Date.now() })
  }
  // A file named in a chat is a link only when its folder lists it (SafeMarkdown).
  const seenFiles = useRef(new Map<string, Promise<boolean>>())
  useEffect(() => {
    const list = bridge.listProjectFiles
    if (!project || !list) { setFileCheck(async () => false); return }
    setFileCheck(ref => {
      const path = projectRelative(project.path, ref.path)
      if (!path) return Promise.resolve(false)
      const key = project.projectId + ':' + path
      let known = seenFiles.current.get(key)
      if (!known) {
        known = list({ projectId: project.projectId, relativePath: path.split('/').slice(0, -1).join('/') })
          .then(listing => listing.entries.some(entry => entry.kind !== 'directory' && entry.relativePath === path), () => false)
        seenFiles.current.set(key, known)
      }
      return known
    })
  }, [bridge, project])
  useEffect(() => {
    const listen = (event: Event) => openRef.current((event as CustomEvent<FileRef>).detail)
    window.addEventListener(openFileRefEvent, listen)
    return () => window.removeEventListener(openFileRefEvent, listen)
  }, [])
  // Closing a tab keeps any unsaved draft; the file tree still marks it.
  const closeFile = (path: string) => {
    if (drafts.has(JSON.stringify([projectId, path])) &&
      !window.confirm(`${path} has unsaved changes. Close the tab? The draft stays until Ghost Bot is closed.`)) return
    if (!projectId) return
    const open = files.open.filter(item => item !== path)
    const active = files.active === path ? open[Math.min(files.open.indexOf(path), open.length - 1)] : files.active
    setOpenFiles(all => ({ ...all, [projectId]: { open, active } }))
  }
  const openProjectSettings = () => openSettings('security')
  const openWorktree = (primary: string, worktreeId: string) => void run(async () => {
    const result = await bridge.openWorktree?.({ projectId: primary, worktreeId })
    if (!result) { setMessage('That worktree could not be opened.'); return }
    window.dispatchEvent(new Event(projectsChanged))
    await bridge.selectProject(result.projectId); setProjectId(result.projectId); setWorkspaceId(defaultWorkspace); setMaximize(undefined)
  })
  const registerProject = (near?: string) => void run(async () => {
    const registration = await bridge.addProject(near)
    if (!registration) return
    if (near && registration.projectId === near) { announce('That folder is this project already. Choose the folder inside it that has .git.'); return }
    await bridge.selectProject(registration.projectId)
    setProjectId(registration.projectId)
    setWorkspaceId(defaultWorkspace)
    setMaximize(undefined)
    setCenterTab('Terminal')
    window.dispatchEvent(new Event(projectsChanged))
  })
  const repairProject = () => {
    if (!project || !canRepair) return
    void run(async () => {
      if (!await bridge.repairProject?.(project.projectId)) return
      setInventory({ projectId: project.projectId })
      forgetWorktrees(project.projectId)
      window.dispatchEvent(new Event(projectsChanged))
      announce('Folder reconnected. Review embedded terminal trust before use.')
    })
  }
  const agentOfTitle = (title: string, agents: AgentCli[]) => agents.find(agent => title.startsWith(AGENT_CLI_LABELS[agent]))
  // Its name stays after the agent has left: at a shell prompt nothing runs there.
  const isAgentPane = (id: string) => shownAgent(id, agentOfTitle(sessions.find(item => item.id === id)?.title ?? '', agentClis)) !== undefined
  // Read at render, while the limit note shows: a pane is running when busy, an agent, or its last lines look like a command at work.
  const idleNow = full ? idlePanes(sessions, id => busyPanes.has(id) || isAgentPane(id) || commandRunning(id)
    || looksRunning(readTerminalOutput(id, 5))) : []
  const shellButtons = (className: string) => windowsShells.map(([id, label]) => <button key={id} className={className} disabled={!canOpen}
    onClick={() => openNew({ shell: id })}><TerminalSquare size={15} aria-hidden="true" /> {label}</button>)
  const missing = missingAgents(setup.agents).map(item => item.agent)
  const noAgents = setup.agents.length > 0 && missing.length === setup.agents.length
  const missingButton = (agent: AgentCli, className: string, withLabel: boolean) => <button key={agent} type="button" className={className + ' wt-agent-missing'}
    aria-haspopup="dialog" aria-label={`${AGENT_CLI_LABELS[agent]} (not installed)`} title={`${AGENT_CLI_LABELS[agent]} is not installed. Press to set it up.`} onClick={openAgentSetup}>
    <img alt="" className="wt-agent-mark" data-agent={agent} src={agentMarks[agent]} />{withLabel && <> {AGENT_CLI_LABELS[agent]}</>}</button>
  const agentButtons = terminal && available && !fixture && agentClis.length > 0
    ? <div className="wt-agent-clis" role="group" aria-label="Coding agents">
      {agentClis.map(agent => <button key={agent} className={tree ? 'wt-action' : 'gb-btn gb-btn-outline'} title={newIn(AGENT_CLI_LABELS[agent])}
        disabled={!canOpen} onClick={() => openNew({ agent })}>
        <img alt="" className="wt-agent-mark" data-agent={agent} src={agentMarks[agent]} /> {AGENT_CLI_LABELS[agent]}</button>)}
      {missing.map(agent => missingButton(agent, tree ? 'wt-action' : 'gb-btn gb-btn-outline', true))}
    </div> : undefined
  const openPreview = () => void run(async () => {
    const result = await bridge.openTerminalPreview?.()
    if (result === 'started') announce('Opening the disposable terminal preview…')
    if (result === 'already-open') announce('The disposable terminal preview is already open.')
  })
  const surfaceState = terminalSurfaceState({
    registryError, projectsLoaded: Boolean(projects), availability: project?.availability,
    hasTerminal: Boolean(terminal), hasTarget: Boolean(target), trusted, canRepair,
    reading, hasAgents: agentClis.length > 0, noAgents, ...(follow && project ? { name: project.name } : {}) })
  const stateAction = (id: WorkspaceActionId | undefined, retry: () => void) => {
    switch (id) {
      case 'retry': return <button className="gb-btn gb-btn-primary" disabled={busy} onClick={retry}>Retry loading projects</button>
      case 'reconnect': return <button className="gb-btn gb-btn-primary" disabled={busy} onClick={repairProject}>Reconnect this folder</button>
      case 'register': return <button className="gb-btn gb-btn-primary" disabled={busy || !projects} onClick={() => registerProject()}>Add project</button>
      case 'start-shell': return full ? <p role="status">{limitNote} {idleNow.length > 0 && <button type="button" className="gb-btn gb-btn-outline"
        onClick={() => void closeIdle()}>Close idle…</button>}</p> : onWindows && !fixture ? <>{shellButtons('gb-btn gb-btn-outline')}</> : <button className={agentButtons || noAgents ? 'gb-btn gb-btn-outline' : 'gb-btn gb-btn-primary'} disabled={!canOpen} onClick={() => openNew()}><TerminalSquare size={15} aria-hidden="true" /> {agentButtons || noAgents ? 'Shell' : 'Start embedded shell'}</button>
      default: return undefined
    }
  }
  const reloadProjects = () => window.dispatchEvent(new Event(projectsChanged))
  // A folder renamed outside the app is noticed on the way back to it.
  useEffect(() => {
    window.addEventListener('focus', reloadProjects)
    return () => window.removeEventListener('focus', reloadProjects)
  }, [])
  const listState = projectListState({ projectsLoaded: Boolean(projects), count: projects?.length ?? 0, registryError })
  const tabStrip = useRef<HTMLElement>(null)
  useEffect(() => {
    const strip = tabStrip.current
    if (!strip) return
    const reveal = () => strip.querySelector('[aria-selected="true"], [aria-current="page"]')?.closest('span')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [tabKey, diffName, visible])
  const toolbar = <header className="wt-project-bar wt-workbar">
        <div className="wt-sr-only">
          <h1>{project?.name ?? 'Local workspace'}</h1>
        </div>
        <nav ref={tabStrip} className="wt-tab-list wt-center-tabs" aria-label="Work area">
          {diffName && <span className="wt-diff-tab" aria-current="page">
            <FileText size={15} aria-hidden="true" /> Diff: {diffName}
            <button className="wt-center-tab-close" aria-label="Close diff tab" onClick={() => setOpenDiff(undefined)}><X size={13} aria-hidden="true" /></button>
          </span>}
        </nav>
        <div className="wt-project-spacer" />
        {project && <MenuButton label={`Workspaces: ${workspace?.title ?? 'Workspace'}`} title="Terminal layouts" className="wt-action" width={260} alignRight
          onOpen={() => setRenamingWorkspace(undefined)} icon={<LayoutGrid size={15} aria-hidden="true" />}>{close => <>
          {[{ id: defaultWorkspace, title: 'Workspace' }, ...projectLayouts.filter(item => item.id !== defaultWorkspace)].map(item => renamingWorkspace?.id === item.id
            ? <input key={item.id} className="wt-workspace-rename" aria-label={'Rename ' + item.title} autoFocus maxLength={40} value={renamingWorkspace.title}
              onChange={event => setRenamingWorkspace({ id: item.id, title: event.currentTarget.value })} onBlur={() => saveWorkspaceName()}
              onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); saveWorkspaceName() }
                if (event.key === 'Escape') { event.preventDefault(); setRenamingWorkspace(undefined) }
              }} />
            : <div key={item.id} className="wt-workspace-row">
              <button type="button" role="menuitemradio" aria-checked={activeWorkspaceId === item.id} className="gb-list-row" title={item.title}
                onClick={() => { close(); setWorkspaceId(item.id); setMaximize(undefined) }}>
                <LayoutGrid size={16} aria-hidden="true" /><span className="gb-grow">{item.title}</span>{activeWorkspaceId === item.id && <Check size={16} aria-hidden="true" />}</button>
              {'tree' in item && <>
                <button type="button" className="gb-icon-btn" aria-label={'Rename ' + item.title} title="Rename" onClick={() => setRenamingWorkspace({ id: item.id, title: item.title })}><Pencil size={16} aria-hidden="true" /></button>
                <button type="button" className="gb-icon-btn" disabled={busy || !restored} aria-label={'Remove ' + item.title} title="Remove"
                  onClick={() => { close(); if (panes(item.tree).length) setWorkspaceToClose(item); else closeWorkspace(item) }}><X size={16} aria-hidden="true" /></button>
              </>}
            </div>)}
          <hr />
          <MenuItem icon={Plus} label="Add workspace" disabled={busy || !restored} onSelect={() => { close(); addWorkspace() }} />
        </>}</MenuButton>}
        <div className="wt-project-actions">
          {canRepair && <button className="wt-action wt-action-primary" disabled={busy} onClick={repairProject}>Reconnect folder</button>}
          {terminal && project && available && <>
            {onWindows && !fixture ? <MenuButton label={follow ? newIn('New terminal') : 'New terminal'} title={full ? limitNote : newIn('New terminal')} className="wt-action" alignRight
              disabled={!canOpen} icon={<Plus size={15} aria-hidden="true" />}>{close =>
                windowsShells.map(([id, label]) => <MenuItem key={id} icon={TerminalSquare} label={label} onSelect={() => { close(); openNew({ shell: id }) }} />)}</MenuButton> : <button className="wt-action" title={full ? limitNote : newIn('New terminal')} aria-label={follow ? newIn('New terminal') : 'New terminal'} disabled={!canOpen} onClick={() => openNew()}>
            <Plus size={15} aria-hidden="true" />
            </button>}
            {!fixture && agentClis.map(agent => <button key={agent} className="wt-action" disabled={!canOpen}
              aria-label={AGENT_CLI_LABELS[agent]} title={newIn('Open ' + AGENT_CLI_LABELS[agent])} onClick={() => openNew({ agent })}>
              <img alt="" className="wt-agent-mark" data-agent={agent} src={agentMarks[agent]} /></button>)}
            {!fixture && missing.map(agent => missingButton(agent, 'wt-action', false))}</>}
        </div>
        {!sharedPanel && <button type="button" className="wt-icon wt-inspector-toggle" aria-label="Toggle worktree inspector"
          title="Toggle worktree inspector" aria-expanded={inspectorOpen} aria-controls="wt-inspector"
          onClick={() => setInspectorOpen(value => !value)}><PanelRight size={16} aria-hidden="true" /></button>}
      </header>
  // Chat asks for a tab or a worktree (workspaceEvents.ts); the latest handlers answer it.
  const answer = useRef<(request: WorkspaceRequest) => void>(() => undefined)
  answer.current = request => {
    if (request.kind === 'draft') return // for the chat (App.tsx); the shell switches to Split
    if (request.kind === 'embed') {
      setEmbedSlot(request.slot)
      if (request.tab) setInspectorTab(request.tab)
      setFocusPath(request.focusPath)
      if (request.slot && !visible && request.projectId && request.projectId !== projectId && projects?.some(item => item.projectId === request.projectId)) select(request.projectId)
      return
    }
    if (request.kind === 'dock') { setDock(request.slot && request.id ? { slot: request.slot, id: request.id } : undefined); return }
    if (request.kind === 'create') {
      // The panel's + is the chat's; with no chat project, the one on screen.
      if (request.projectId && request.projectId !== projectId && request.projectId !== homeId) setProjectId(request.projectId)
      openNew({}, request.projectId ?? undefined)
      return
    }
    if (request.kind === 'home') { goHome(); return }
    if (request.kind === 'agent') { void openAgent(request.projectId, request.agent, request.after).then(request.done); return }
    if (request.kind === 'terminal') {
      const session = sessions.find(item => item.id === request.id)
      if (session) reveal(session)
      return
    }
    if (request.kind === 'output') { setOutput({ name: request.name, text: request.text }); setOutputFront(true); return }
    if (request.kind === 'inspector') { setInspectorTab(request.tab); setInspectorOpen(true); return }
    if (request.projectId) select(request.projectId)
    else if (bridge.openWorktree) openWorktree(request.owner, request.worktreeId)
    else select(request.owner)
  }
  useEffect(() => {
    if (!pendingCreate) return
    if (projectId !== pendingCreate.projectId) { setPendingCreate(undefined); return }
    if (target?.projectId !== projectId || busy || !restored) return
    const { projectId: _, ...options } = pendingCreate
    setPendingCreate(undefined)
    create(target, options)
  }, [pendingCreate, projectId, target?.projectId, busy, restored])
  useEffect(() => {
    const listen = (event: Event) => answer.current((event as CustomEvent<WorkspaceRequest>).detail)
    window.addEventListener(workspaceRequest, listen)
    return () => window.removeEventListener(workspaceRequest, listen)
  }, [])
  const statusbar = project && <div className="wt-statusbar">
    {branch && <span className="wt-branch" title={branch.detached ? 'Detached HEAD' : branch.branch ?? 'Git worktree'}>
      <GitBranch size={12} aria-hidden="true" /> {branch.detached ? 'Detached HEAD' : branch.branch ?? 'Git worktree'}
    </span>}
    <button className="wt-trust" onClick={openProjectSettings} title={`Manage manual terminal trust: ${trustLabel[project.trust]}`}>
      <ShieldCheck size={12} aria-hidden="true" /> <span className="wt-trust-text">{project.availability === 'changed' ? directoryLabel.changed : trustLabel[project.trust]}</span>
    </button>
    {full && <span className="wt-statusbar-end"><span className="wt-limit-note" title={limitNote}>{limitNote}</span>
      {idleNow.length > 0 && <button type="button" className="wt-action" title="Closes shells with no command running; agents and running commands stay"
        onClick={() => void closeIdle()}>
        Close idle…</button>}</span>}
  </div>
  return <div className="wt-workspace" data-sidebar-collapsed={sidebarCollapsed} hidden={!visible}>
    <aside id="wt-projects-sidebar" className="wt-sidebar" aria-label="Projects">
      <ProjectPanel projects={projects} parents={parents} activeGroup={groupId} inventory={projectInventory} seen={seen}
        sessions={sessions} busyPanes={busyPanes} titles={titles} focus={focus} closed={closed}
        toggle={(id, shut) => setClosed(current => { const next = new Set(current); if (shut) next.add(id); else next.delete(id); store('ghost-project-panel-closed', JSON.stringify([...next]), false); return next })}
        collapsed={sidebarCollapsed} onToggle={toggleSidebar} busy={busy} fixture={Boolean(fixture)} directoryLabel={directoryLabel}
        agentOf={title => agentOfTitle(title, agentClis)} agentMarks={agentMarks} select={select} reveal={reveal} close={terminal ? id => closePane(id) : undefined}
        openWorktree={bridge.openWorktree ? openWorktree : undefined}
        register={() => { if (fixture || !bridge.createProject) registerProject(); else setAdding({ kind: 'open', projectId: groupId }) }}
        newWorktree={!fixture && bridge.createProject ? id => setAdding({ kind: 'worktree', projectId: id }) : undefined}
        removeProject={id => removeProject(id)}
        removeWorktree={bridge.removeWorktree && !fixture ? id => removeProject(id, bridge.removeWorktree!, 'Worktree removed. The branch is kept.') : undefined}
        empty={listState && <WorkspaceState compact kind={listState.kind} title={listState.title} description={listState.description}
          action={stateAction(listState.action, reloadProjects)} />}
        openSettings={() => openSettings('terminal')}
        notes={<>{fixture && <p>Developer fixture</p>}{window.workspaceTerminalReview && <p>Native terminal review · offline profile</p>}{!terminal && terminalPreviewAvailable && bridge.openTerminalPreview && <details className="wt-developer-tools">
          <summary>Developer tools</summary>
          <p>Opens a separate test window, not this project.</p>
          <button className="wt-action" disabled={busy} onClick={openPreview}>Open disposable terminal preview</button>
        </details>}</>} />
      {window.ghostActivityDemo && <Suspense fallback={null}>
        <ActivityDemoPanel report={setDemoProjection} visible={visible && documentVisible} />
      </Suspense>}
      {window.ghostActivityDemo && <ActivityMascot activity={activity} provenance={provenance} visible={visible && documentVisible} motion={visible && documentVisible} />}
    </aside>
    <main className="wt-main">
      {adding && <NewDialog initial={adding} close={() => setAdding(undefined)} openFolder={() => registerProject()}
        projects={(projects ?? []).filter(item => item.availability === 'available' && !parents[item.projectId])}
        created={id => { window.dispatchEvent(new Event(projectsChanged)); select(id) }} />}
      {workspaceToClose && <AskDialog title={`Remove ${workspaceToClose.title}?`} text="Its embedded terminals will stop." note="Project files and chat history are kept."
        confirm="Remove workspace" busyLabel="Removing…" failed="The workspace could not be removed" onConfirm={() => closeWorkspace(workspaceToClose)} onClose={() => setWorkspaceToClose(undefined)} />}
      {visible && (titleSlot ? createPortal(toolbar, titleSlot) : toolbar)}
      <div className="wt-content wt-content--split">
        <div className="wt-content-primary wt-center" data-files={filesShown || undefined}>
          <div className="wt-diff-host" ref={setDiffHost} />
          <section className="wt-center-surface" id="wt-center-panel-Terminal" aria-label="Terminals" hidden={!tree && filesShown}
            style={splitFiles ? { flex: `${1 - fileShare} 1 0` } : undefined}
            data-notice={waiting.some(pane => stuck[pane.key]) || undefined} data-visit={Boolean(visiting) || undefined}>
          {visiting && <p className="wt-visit" role="status">
            <span>{foreign ? <><strong>{project?.name}</strong> terminals, not this chat’s</>
              : <>Worktree <strong>{branch?.branch ?? project?.name}</strong> of {home?.name}</>}</span>
            <button type="button" className="gb-btn gb-btn-sm" onClick={goHome}>Back to {home?.name}</button>
          </p>}
          {waiting.some(pane => stuck[pane.key]) && <p role="alert" className="wt-reopen-notice">
            Agent terminals not reopened: {waiting.filter(pane => stuck[pane.key]).length}{' '}
            <button type="button" className="gb-btn" disabled={busy} onClick={() => { attempts.current.clear(); setStuck({}) }}>Try all again</button>
            {/* Its buttons stand in its own place, which can be in another project or workspace. */}
            {elsewhere && <button type="button" className="gb-btn" disabled={busy} onClick={() => showWaiting(elsewhere)}>
              Show the one in {projects?.find(item => item.projectId === elsewhere.projectId)?.name}</button>}
          </p>}
          <div className="wt-viewport" ref={area}>
          {!tree && <div className="wt-empty" data-embedded-unavailable={Boolean(project && available && !terminal)}>
            <WorkspaceState kind={surfaceState.kind} title={surfaceState.title} description={surfaceState.description}
              action={<>{agentButtons}{noAgents && surfaceState.action === 'start-shell' && <AgentSetupList />}{stateAction(surfaceState.action, reloadProjects)}</>} />
          </div>}
          {terminal && <div className="wt-surface" style={{ width: layout.width, height: layout.height }}>
            {[...layout.leaves].map(([id, rect]) => {
              const pane = waiting.find(item => item.terminal === id)
              if (!pane) return null
              const reason = stuck[pane.key]
              return <div key={id} data-waiting-pane={id} style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height, overflow: 'auto', display: 'grid', placeContent: 'center', pointerEvents: 'auto' }}>
                <WorkspaceState compact kind={reason ? 'error' : 'loading'}
                  title={reason ? AGENT_CLI_LABELS[pane.agent] + ' was not reopened' : 'Waiting to reopen ' + AGENT_CLI_LABELS[pane.agent]}
                  description={reason ?? (full ? 'Close a terminal to make room.' : 'It reopens while this window is in front.')}
                  action={<>
                    {/* Antigravity cannot pick a session back up, so only a new one can start. */}
                    {reason && pane.agent !== 'antigravity' && <button type="button" className="gb-btn" disabled={busy} onClick={() => retryPane(pane)}>Try again</button>}
                    {reason && <button type="button" className="gb-btn" disabled={busy} onClick={() => reopenPane(pane, true)}>Start a new one</button>}
                    <button type="button" className="gb-btn" onClick={() => dropPane(pane)}>Remove</button>
                  </>} />
              </div>
            })}
            <Suspense fallback={<span className="wt-render-loading" role="status">Loading terminals…</span>}>{sessions.map(session => <TerminalPane key={session.id} bridge={terminal} session={session} task={titles.get(session.id)}
              rect={showing ? layout.leaves.get(session.id) : undefined} dock={!visible && dock?.id === session.id ? dock.slot : undefined} relaunch={agentOfTitle(session.title, agentClis) && { label: `Relaunch ${AGENT_CLI_LABELS[agentOfTitle(session.title, agentClis)!]}`, run: () => openBeside(session, 'right', agentOfTitle(session.title, agentClis)) }} active={focus === session.id} maximized={maximized === session.id}
              prefs={prefs} dark={dark} pending={busy} canSplit={canSplit} focus={() => setFocus(session.id)}
              split={edge => openBeside(session, edge)} close={() => closePane(session.id)}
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
          </section>
          {splitFiles && <div className="wt-inspector-resizer wt-file-resizer" role="separator" aria-orientation="vertical"
            aria-label="Resize terminals and open files" tabIndex={0}
            onDoubleClick={() => setFileShare(0.5)}
            onPointerDown={event => {
              event.preventDefault()
              if (event.button !== 0) return
              const box = event.currentTarget.parentElement?.getBoundingClientRect()
              if (!box || box.width <= 0) return
              const handle = event.currentTarget
              const move = (next: globalThis.PointerEvent) => setFileShare(Math.min(0.8, Math.max(0.2, 1 - (next.clientX - box.left) / box.width)))
              const stop = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('lostpointercapture', stop) }
              handle.setPointerCapture(event.pointerId)
              handle.addEventListener('pointermove', move)
              handle.addEventListener('lostpointercapture', stop)
            }}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              setFileShare(share => Math.min(0.8, Math.max(0.2, Number((share + (event.key === 'ArrowLeft' ? 0.02 : -0.02)).toFixed(3)))))
            }} />}
          <section className="wt-center-surface wt-center-editor" id="wt-center-panel-Editor" aria-label="Files" hidden={!filesShown}
            style={splitFiles ? { flex: `${fileShare} 1 0` } : undefined}>
            <div className="wt-file-tabs" role="tablist" aria-label="Open files"
              onKeyDown={event => files.active && moveTab(event, files.open, files.active, 'wt-file-tab-', openFile)}>{files.open.map(path => {
              const name = path.split('/').at(-1) ?? path
              const unsaved = drafts.has(JSON.stringify([projectId, path]))
              return <span key={path} className="wt-file-tab" data-active={(path === files.active && !outputShown) || undefined} data-unsaved={unsaved || undefined}
                onAuxClick={event => { if (event.button === 1) { event.preventDefault(); closeFile(path) } }}>
                <button id={'wt-file-tab-' + path} type="button" role="tab" aria-selected={path === files.active && !outputShown} aria-controls="wt-center-panel-Editor"
                  tabIndex={path === files.active && !outputShown ? 0 : -1} title={path} onClick={() => openFile(path)}><FileText size={14} aria-hidden="true" />{name}</button>
                <button type="button" className="wt-file-tab-close" aria-label={(unsaved ? 'Unsaved. Close ' : 'Close ') + name} title={unsaved ? 'Unsaved changes' : 'Close ' + name}
                  onClick={() => closeFile(path)}><span className="wt-file-tab-dot" aria-hidden="true" /><X size={13} aria-hidden="true" /></button>
              </span>
            })}{output && <span className="wt-file-tab" data-active={outputShown || undefined}>
              <button type="button" role="tab" aria-selected={outputShown} aria-controls="wt-center-panel-Editor" title={output.name}
                onClick={() => setOutputFront(true)}><TerminalSquare size={14} aria-hidden="true" />{output.name}</button>
              <button type="button" className="wt-file-tab-close" aria-label={'Close ' + output.name} title={'Close ' + output.name}
                onClick={() => setOutput(undefined)}><X size={13} aria-hidden="true" /></button>
            </span>}</div>
            {output && outputShown && <TerminalScreen whole text={output.text} label={output.name} />}
            <ProjectFilesPanel changed={target?.worktreeId && changed.projectId === project?.projectId ? changed.paths : undefined} bridge={bridge} project={project} visible={visible || embedded} explorerHost={explorerHost}
              explorerVisible={inspecting && inspectorTab === 'Files'} editorVisible={filesShown && !outputShown}
              file={files.active} line={lineTarget?.path === files.active ? lineTarget : undefined} look={look?.path === files.active ? look : undefined} onOpenFile={openFile} onCloseFile={closeFile} onDrafts={setDrafts} reconnect={canRepair ? repairProject : undefined} busy={busy} />
          </section>
        </div>
        {inspectorOpen && !sharedPanel && <div className="wt-inspector-resizer" role="separator" aria-orientation="vertical"
          aria-label="Resize worktree inspector" tabIndex={0}
          onPointerDown={event => {
            event.preventDefault()
            if (event.button !== 0) return
            const startingX = event.clientX
            const startingWidth = event.currentTarget.nextElementSibling?.getBoundingClientRect().width ?? inspectorWidth
            const handle = event.currentTarget
            const move = (next: globalThis.PointerEvent) => setInspectorWidth(Math.min(580, Math.max(248, startingWidth + startingX - next.clientX)))
            const stop = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('lostpointercapture', stop) }
            handle.setPointerCapture(event.pointerId)
            handle.addEventListener('pointermove', move)
            handle.addEventListener('lostpointercapture', stop)
          }}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            setInspectorWidth(width => Math.min(580, Math.max(248, width + (event.key === 'ArrowLeft' ? 16 : -16))))
          }} />}
        <aside className="wt-inspector" id="wt-inspector" style={{ width: inspectorWidth }} hidden={!inspectorOpen || sharedPanel} aria-label="Worktree inspector">
          <nav className="wt-tab-list wt-inspector-tabs" role="tablist" aria-label="Worktree tools"
            onKeyDown={event => moveTab(event, inspectorTabs, inspectorTab, 'wt-inspector-tab-', setInspectorTab)}>
            {inspectorTabs.map(item => <button key={item} id={'wt-inspector-tab-' + item} role="tab"
              aria-selected={item === inspectorTab} aria-controls="wt-inspector-panel"
              tabIndex={item === inspectorTab ? 0 : -1} onClick={() => setInspectorTab(item)}>{item === 'Changes' ? 'Git' : item}</button>)}
          </nav>
          {(() => { const body = <section className="wt-panel wt-inspector-body" id="wt-inspector-panel" role="tabpanel"
            aria-labelledby={'wt-inspector-tab-' + inspectorTab}>
          <div ref={setExplorerHost} className="wt-explorer-host" hidden={inspectorTab !== 'Files'} />
          {inspectorTab === 'Sessions' && (project && terminal ? <SessionsPanel bridge={bridge} projectId={project.projectId}
            workspacePath={branch?.path ?? project.path}
            disabled={busy || !available || !target} resume={past => { needCentre(); create(target, { past }) }}
            open={new Map(readAgentPanes().flatMap(pane => pane.sessionId && sessions.some(value => value.id === pane.terminal) ? [[pane.sessionId, pane.terminal] as const] : []))}
            show={id => { needCentre(); setCenterTab('Terminal'); setFocus(id) }} />
            : <p>{project ? 'Past sessions need the embedded terminal, which this build does not have.' : 'Select a registered project.'}</p>)}
          {inspectorTab === 'Browser' && inspectorOpen && !sharedPanel && <WorkspaceBrowserTab visible={visible} isMockMode={false} />}
          {/* An open diff belongs to this panel, so it stays mounted behind another tab or a folded panel. */}
          {(inspecting && inspectorTab === 'Changes' || Boolean(diffTarget)) && <div className="wt-git-host" hidden={inspectorTab !== 'Changes'}>{
            available && target?.worktreeId ? <ProjectGitPanel key={worktreeKey}
              bridge={bridge} projectId={target.projectId} worktreeId={target.worktreeId} projectName={project.name}
              linkedChanges={linkedBot ? <WorkspaceGitChanges botId={linkedBot.id} /> : undefined}
              busy={busy}
              onChangedPaths={recordChanged}
              focusPath={focusPath}
              onUnreadable={reloadProjects}
              onFocused={() => setFocusPath(undefined)}
              diffTarget={diffTarget} setDiffTarget={next => setOpenDiff(next && { worktree: worktreeKey, target: next })} onOpenDiff={() => { needCentre(); makeRoom?.() }}
              diffHost={diffHost} onDiffChange={setDiffName} />
            : <WorkspaceState compact kind={project?.availability === 'changed' || project?.availability === 'missing' ? 'error' : project?.availability === 'denied' ? 'denied' : 'empty'}
                title={project?.availability === 'changed' ? 'Reconnect this folder before inspecting Git.'
                  : project?.availability === 'missing' ? 'Folder not found. If it was moved or renamed, reconnect it to see its changes.'
                  : project?.availability === 'denied' ? 'Permission denied'
                  : projectInventory?.kind === 'non-git' ? 'This folder is not a Git repository. Add the repository folder inside it (the one with .git) to use Git.'
                  : projectInventory?.kind === 'unsupported' ? 'Ghost Terminal cannot read this folder’s Git data. Check that the folder still exists and was not renamed.'
                  : 'Select an available Git worktree.'}
                action={canRepair ? stateAction('reconnect', reloadProjects)
                  : projectInventory?.kind === 'non-git' ? <button className="gb-btn gb-btn-primary" disabled={busy} onClick={() => registerProject(project?.projectId)}>Add repository folder</button>
                  : undefined} />
          }</div>}
          </section>
          return embedded && embedSlot ? createPortal(body, embedSlot) : body })()}
        </aside>
      </div>
      {message && <div className="wt-notice">
        <span role="status">{message}</span>
        <button type="button" className="wt-icon" aria-label="Dismiss workspace notice" title="Dismiss workspace notice"
          onClick={() => { setMessage(''); setTransient(undefined) }}><X size={13} aria-hidden="true" /></button>
      </div>}
      {visible && statusbar && (statusSlot ? createPortal(statusbar, statusSlot) : statusbar)}
    </main>
  </div>
}
