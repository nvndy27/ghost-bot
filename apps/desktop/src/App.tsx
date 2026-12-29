import { agentsChanged } from './state/agentSetup.ts'
import { statusSince } from './state/avatarMotion.ts'
import { GroupRunIntent,resolveGroupRunSelection,type GroupRunIntentToken } from './state/groupRunSelection.ts'
import { NavigationIntent } from './state/navigationIntent.ts'
import { DailySummaryCard } from './components/DailySummaryCard.tsx'
import { useDailySummary } from './hooks/useDailySummary.ts'
import { prepareDiscussionOpen } from './state/keptText.ts'
import { continuationDraft } from './state/dailySummary.ts'
import type { DailySummaryRow } from '@ghost-bot/shared-types/ipc'

import { HandoffDialog } from './components/HandoffDialog.tsx'
import { acceptHandoffDraft, addHandoffLink, readHandoffLinks, type HandoffLink, type Handoff } from './state/handoff.ts'
import { addRunEvents, endActivity, loadSessionStats, saveSessionStats } from './state/sessionStats.ts'
import { DAEMON_SILENT, pollRetryDelay, reconnectNotice } from './state/reconnectNotice.ts'
import { setProjectsPanel, shortcutRequested, newDiscussionShortcut, shortcutFor, type Shortcut } from './state/shortcuts.ts'
import { moveInMenu } from './state/menuKeys.ts'
import { forgetSession, recordVisit, type NavEntry, type NavHistory } from './state/navHistory.ts'
import { buildTeamPlan, type TeamPlan } from './state/teamPlan.ts'
import { createPortal } from 'react-dom'
import { TerminalChat } from './components/TerminalPromptCard.tsx'
import { ChatProject } from './components/LinkedFile.tsx'
import { TerminalQuestions } from './components/TerminalQuestionCard.tsx'
import { attachFilesEvent, readChatFiles, type AttachRequest, type ChatFile } from './components/Attachments.tsx'
import { armAuto, notifyFinished } from './workspace/terminalAgent.ts'
import { TERMINAL_MARK, chatSeesTerminal, terminalContext, terminalReport } from './workspace/terminalLink.ts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { appendDraft, draftKeyFor, migrateBotDraftToSession } from './state/chatDrafts.ts'
import { DRAFT_LIMIT } from './state/diffNotes.ts'
import { keepStreamed } from './state/chatStream.ts'
import { friendlyError, slashCommand, errorText } from './state/userText.ts'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react'
import { panelTerminalEvent, publishChat, publishPlace, rightPanel, rightPanelToggle, requestWorkspace, workspaceRequest, type WorkspaceRequest } from './workspace/workspaceEvents.ts'
import { leaveCell, pickCell, usePicked } from './workspace/panelCell.ts'
import { sanitizeCustomSvg } from '@ghost-bot/avatar/svg-sanitizer'
import { AppSettingsSchema } from '@ghost-bot/shared-types/ipc'
import type {
  AppInfoResponse,
  AppSettings,
  AppSettingsPatch,
  BotRecord,
  CreateBotInput,
  CreateTeamIpcInput,
  DaemonHealthResponse,
  GhostBotBridge,
  PersistedMessage,
  PrivateTaskChatRecord,
  ProviderSummary,
  RunRecord,
  RuntimeSnapshot,
  SessionInspectionResponse,
  SessionRecord,
  SidebarOrganization,
  TeamRecordDto,
  UpdateBotInput,
  UpdateTeamIpcInput,
  WorkspaceOutputEntry,
} from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import { TOOL_DETAIL_MAX, toolEdits, toolResult } from '@ghost-bot/shared-types/tool-result'
import { PanelRight, X } from 'lucide-react'
import { BotEditorModal } from './components/BotEditorModal.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './components/IconButton.tsx'
import { ChatComposer } from './components/ChatComposer.tsx'
import { SearchControls, useChatSearch, useSearchHighlight } from './components/ChatSearch.tsx'
import { isMessageHit } from './state/chatSearch.ts'
import { ArchivedSearchTranscript, type HistoryRow } from './components/ArchivedSearchTranscript.tsx'
import { ChatHeader } from './components/ChatHeader.tsx'
import { BotBrowserStatus } from './components/workspace/BotBrowserStatus.tsx'
import { ComputerStatus } from './components/computer/ComputerStatus.tsx'
import { CallButton, CallStrip, useCalls } from './components/call/ChatCall.tsx'
import { showPanelSection } from './components/PanelShell.tsx'
import { setBrowserView } from './state/botBrowsers.ts'
import { useFileConflicts } from './hooks/useFileConflicts.ts'
import { FileConflictCard, FileConflictDiff, FilesInUse } from './components/FileConflicts.tsx'
import { DiffPreviewModal } from './components/DiffPreviewModal.tsx'
import { LeftRail, LeftSidebar } from './components/LeftSidebar.tsx'
import type { ArchivedDelete, ArchivedSource } from './components/ArchivedPanel.tsx'
import { lastUsedBot, orderSidebarItems } from './state/sidebarOrder.ts'
import { PrivateTaskChatView } from './components/PrivateTaskChatView.tsx'
import { MessageList } from './components/MessageList.tsx'
import { RightPanel } from './components/RightPanel.tsx'
import { SettingsModal } from './components/SettingsModal.tsx'
import { TeamEditorModal } from './components/TeamEditorModal.tsx'
import { TeamRightPanel } from './components/TeamRightPanel.tsx'
import { Inbox } from './components/HeaderTools.tsx'
import { TeamWorkspaceView } from './components/TeamWorkspaceView.tsx'
import { projectsChanged, refreshProjects, retryInspection, TerminalProjectSelectedEvent } from './workspace/projectRegistryEvents.ts'
import type { ChatOrigin, ChatRestoreRequest } from './state/chatOrigin.ts'
import {
  INITIAL_MOCK_BOTS,
  INITIAL_MOCK_MESSAGES,
  INITIAL_MOCK_PROJECTS,
  INITIAL_MOCK_TEAMS,
} from './data/mockWorkspace.ts'
import {
  EMPTY_PROVIDER_CATALOG,
  fetchLiveProviderCatalog,
  matchProviderModel,
  resolveProviderEntry,
  type LiveProviderCatalog,
} from './state/providerCatalog.ts'
import {
  collectBackgroundActivity,
  dequeueNextPromptItem,
  enqueuePromptItem,
  getPromptQueueKey,
  removeQueuedPromptItem,
  updateQueuedPromptItem,
  type BackgroundActivityItem,
  type BackgroundTerminalSummary,
  type QueuedPromptItem,
} from './state/promptQueue.ts'
import {
  loadUiPreferences,
  resolveEffectiveTheme,
  saveUiPreferences,
} from './state/preferences.ts'
import type {
  ChatMessage,
  PendingApproval,
  ToolStep,
  UiPreferences,
  WorkspaceBot,
} from './types/workspace.ts'

declare global {
  interface Window {
    ghostBot?: GhostBotBridge
  }
}

const DEFAULT_APP_SETTINGS: AppSettings = AppSettingsSchema.parse({})

async function listBotConversations(bridge: GhostBotBridge, agentId: string, archived = false) {
  const limit = 100
  const first = await bridge.listSessions({ agentId, limit, archived })
  const sessions = new Map(first.sessions.map((session) => [session.id, session]))
  for (let offset = limit; offset < first.total; offset += limit) {
    const page = await bridge.listSessions({ agentId, limit, offset, archived })
    for (const session of page.sessions) sessions.set(session.id, session)
  }
  return { ...first, sessions: [...sessions.values()] }
}

function recordToWorkspaceBot(rec: BotRecord): WorkspaceBot {
  return {
    id: rec.id,
    name: rec.name,
    description: rec.description,
    runtimeId: rec.runtimeId,
    updatedAt: rec.updatedAt,
    statusLabel: 'Ready',
    avatarStatus: 'idle',
    avatar: rec.avatar,
    instructions: rec.instructions,
    workspacePath: rec.workspacePath,
    projectId: rec.projectId ?? null,
    modelId: rec.modelId,
    effort: rec.effort,
    permission: rec.permission,
  }
}

const TERMINAL_RUN_STATUSES = new Set([
  'completed',
  'cancelled',
  'failed',
  'interrupted',
])

const COMPACT_PROMPT = 'Summarize this conversation so it can continue in a new one: the goal, what was decided, ' +
  'what was done (with file names and commands), and what is still open. At most 500 words, in the language of ' +
  'this conversation. Do not use tools. Reply with the summary only.'

function formatMessageTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Just now'
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** A decided approval the daemon keeps with the reply, so its command stays after Approve or Deny. */
function decidedApproval(raw: unknown): PendingApproval | undefined {
  const value = raw as { id?: unknown; title?: unknown; command?: unknown; isMock?: unknown; decision?: unknown } | undefined
  const decisions = ['approved', 'denied', 'expired', 'revoked', 'resolution_failed'] as const
  const decision = decisions.find((item) => item === value?.decision)
  if (!value || typeof value.id !== 'string' || !decision) return undefined
  const command = typeof value.command === 'string' ? value.command : ''
  const isMock = value.isMock !== false
  return { id: value.id, title: typeof value.title === 'string' ? value.title : 'Approval', description: command, diffText: command,
    diffTitle: isMock ? 'Simulated action preview' : 'Live action preview', isMock, decision }
}

function persistedToChatMessage(msg: PersistedMessage, activeRun?: RunRecord | null): ChatMessage {
  const timestamp = formatMessageTime(msg.createdAt)
  if (msg.role === 'user') {
    return {
      id: msg.id,
      role: 'user',
      files: msg.meta?.attachments as Extract<ChatMessage, { role: 'user' }>['files'],
      steered: msg.meta?.steered === true,
      spoken: msg.meta?.spoken === true,
      call: typeof msg.meta?.call === 'string' ? msg.meta.call : undefined,
      callMs: typeof msg.meta?.callMs === 'number' ? msg.meta.callMs : undefined,
      text: msg.text,
      timestamp,
      createdAt: msg.createdAt,
    }
  }
  const isThisRun = Boolean(activeRun && msg.runId === activeRun.id)
  const pendingApproval = isThisRun ? activeRun?.pendingApproval : null
  const displayText =
    msg.status === 'interrupted' && !msg.meta?.ended && !/\[(Interrupted|Stopped|Cancellation)/.test(msg.text)
      ? `${msg.text}${msg.text ? '\n\n' : ''}[Interrupted — daemon restarted]`
      : msg.text

  return {
    id: msg.id,
    role: 'assistant',
    text: displayText,
    streaming: msg.status === 'streaming',
    timestamp,
    createdAt: msg.createdAt,
    tools: Array.isArray(msg.meta?.tools) ? msg.meta.tools as ToolStep[] : undefined,
    endedAt: typeof msg.meta?.endedAt === 'string' ? msg.meta.endedAt : undefined,
    ended: msg.meta?.ended as Extract<ChatMessage, { role: 'assistant' }>['ended'],
    error: typeof msg.meta?.error === 'string' ? friendlyError(msg.meta.error) : undefined,
    references: msg.meta?.references as Extract<ChatMessage, { role: 'assistant' }>['references'],
    approval: pendingApproval
      ? {
          id: pendingApproval.approvalId,
          title: pendingApproval.title,
          description: pendingApproval.command,
          diffTitle: pendingApproval.isMock === false ? 'Live action preview' : 'Simulated action preview',
          isMock: pendingApproval.isMock !== false,
          diffText: pendingApproval.command,
          decision: 'pending',
        }
      : decidedApproval(msg.meta?.approval),
  }
}


export type WorkspaceSettingsSection = 'appearance' | 'security' | 'terminal'
export type WorkspaceChatPanel = 'files' | 'browser' | 'output'

/** Banners that report a choice, not a failure; they hide after a few seconds. */
const NOTE_BANNER = /not changed\.$|^Nothing to compact/

export function App({
  settingsRequest,
  panelRequest,
  chatVisible = true,
  backgroundTerminals = [],
  onOpenTerminal,
  restoreRequest,
  panelHost,
  tight = false,
}: {
  settingsRequest?: { section: WorkspaceSettingsSection; nonce?: number }
  panelRequest?: { tab: WorkspaceChatPanel }
  chatVisible?: boolean
  backgroundTerminals?: BackgroundTerminalSummary[]
  onOpenTerminal?: (origin?: ChatOrigin) => void
  /** Ghost Terminal asked to return to the chat it was opened from. */
  restoreRequest?: ChatRestoreRequest
  /** In Split and Terminal the right panel is drawn here instead, so all modes share it. */
  panelHost?: HTMLElement | null
  /** Split in a small window: the conversation list waits behind its button and opens over the chat. */
  tight?: boolean
} = {}) {
  const dock = (node: ReactNode) => panelHost ? createPortal(node, panelHost) : node
  // Inside the desktop shell the title bar holds the only right-panel button.
  // Folded, the bot and group panels leave their icon column; a private task's has nothing to show there.
  const rightPanelFrame = () => ({
    mode: panelHost ? chatVisible ? 'split' as const : 'terminal' as const : 'chat' as const,
    collapsed: prefs.rightCollapsed, onToggle: () => toggleRight.current(),
  })
  const hasBridge = typeof window !== 'undefined' && Boolean(window.ghostBot)

  const [settings, setSettings] = useState<AppSettings>(() => {
    if (hasBridge) return DEFAULT_APP_SETTINGS
    return {
      ...DEFAULT_APP_SETTINGS,
      appearance: loadUiPreferences(),
    }
  })
  const settingsWrites = useRef(Promise.resolve())
  const freshStartRef = useRef<{bot:string;ticket:number}|null>(null)
  const [bots, setBots] = useState<WorkspaceBot[]>(() => (hasBridge ? [] : INITIAL_MOCK_BOTS))
  const [activeBotId, setActiveBotId] = useState<string | null>(() =>
    hasBridge ? null : 'chief',
  )
  const [botsLoaded, setBotsLoaded] = useState<boolean>(() => !hasBridge)
  const [searchQuery, setSearchQuery] = useState<string>('')
  const navigationIntent = useRef(new NavigationIntent()).current
  const chatSearch = useChatSearch(searchQuery, () => { navigationIntent.begin(); setSearchQuery('') }, () => navigationIntent.begin())
  const beginNavigation = () => { chatSearch.unselect(); return navigationIntent.begin() }
  const picked = chatSearch.selected
  const hit = picked && isMessageHit(picked.row) ? picked.row : undefined
  const [searchWindow,setSearchWindow] = useState<{ticket:number;messages?:ChatMessage[];archive?:HistoryRow[]}>()
  const windowForPick = searchWindow?.ticket===picked?.ticket ? searchWindow : undefined
  useSearchHighlight(windowForPick ? hit : undefined,chatSearch.text,picked?.ticket)
  const [navHistory, setNavHistory] = useState<NavHistory>(() => ({
    items: hasBridge ? [] : [{ kind: 'bot', id: 'chief' }],
    index: hasBridge ? -1 : 0,
  }))
  const [messagesByBot, setMessagesByBot] = useState<Record<string, ChatMessage[]>>(
    () => (hasBridge ? {} : INITIAL_MOCK_MESSAGES),
  )
  const [sessionsByBot, setSessionsByBot] = useState<Record<string, SessionRecord[]>>({})
  const [activeSessionByBot, setActiveSessionByBot] = useState<Record<string, string | null>>({})
  const [messagesBySession, setMessagesBySession] = useState<Record<string, ChatMessage[]>>({})
  const [activeRunBySession, setActiveRunBySession] = useState<Record<string, RunRecord | null>>({})
  /** Conversations (or `pending:<bot>` before one exists) whose message is on its way to the daemon. */
  const [sendingKeys, setSendingKeys] = useState<ReadonlySet<string>>(() => new Set())
  const sendingKeysRef = useRef<ReadonlySet<string>>(sendingKeys)
  const markSending = (key: string, on: boolean) => {
    const next = new Set(sendingKeysRef.current)
    if (on) next.add(key)
    else next.delete(key)
    sendingKeysRef.current = next
    setSendingKeys(next)
  }
  const [inspectionBySession, setInspectionBySession] = useState<
    Record<string, SessionInspectionResponse | null>
  >({})
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('ghost-chat-drafts') ?? '{}') as Record<string, string> } catch { return {} }
  })
  useEffect(() => {
    try { localStorage.setItem('ghost-chat-drafts', JSON.stringify(Object.fromEntries(Object.entries(drafts).filter(([, text]) => text)))) } catch { /* storage full: the draft stays in memory */ }
  }, [drafts])
  const [handoffLinks,setHandoffLinks]=useState<HandoffLink[]>(()=>{
    try{return readHandoffLinks(JSON.parse(localStorage.getItem('ghost-handoff-links')??'[]'))}catch{return []}
  })
  useEffect(()=>{try{localStorage.setItem('ghost-handoff-links',JSON.stringify(handoffLinks))}catch{/* local-only links remain in memory */}},[handoffLinks])
  const [queuedPromptsByKey, setQueuedPromptsByKey] = useState<Record<string, QueuedPromptItem[]>>({})
  const [runningOutputs, setRunningOutputs] = useState<WorkspaceOutputEntry[]>([])
  const [streamingBotId, setStreamingBotId] = useState<string | null>(null)
  const [diffApproval, setDiffApproval] = useState<PendingApproval | null>(null)
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false)
  const [settingsInitialSection, setSettingsInitialSection] = useState<
    WorkspaceSettingsSection | 'routines' | 'memory' | 'knowledge' | 'accounts'
  >('appearance')
  const [botEditor, setBotEditor] = useState<{
    open: boolean
    mode: 'create' | 'edit'
    botId?: string | null
    initialProjectId?: string | null
    focus?: 'project'
  }>({
    open: false,
    mode: 'create',
    botId: null,
    initialProjectId: null,
  })
  const [projects, setProjects] = useState<ProjectEntry[]>(() =>
    hasBridge ? [] : INITIAL_MOCK_PROJECTS,
  )
  const [bannerError, setRawBannerError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const retryingRef = useRef(false)
  const setBannerError = useCallback((message: string | null) => {
    const text = message && friendlyError(message)
    setRawBannerError(text)
    // A note about something the person chose not to do clears itself; real errors stay until dismissed.
    if (text && NOTE_BANNER.test(text)) window.setTimeout(() => setRawBannerError((current) => current === text ? null : current), 5000)
  }, [])
  const [health, setHealth] = useState<DaemonHealthResponse | null>(null)
  const [providers, setProviders] = useState<ProviderSummary[]>([])
  const [runtimeSnapshot, setRuntimeSnapshot] = useState<RuntimeSnapshot | null>(null)
  const [providerCatalog, setProviderCatalog] = useState<LiveProviderCatalog>(EMPTY_PROVIDER_CATALOG)
  const [appInfo, setAppInfo] = useState<AppInfoResponse | null>(null)
  const [fastModeByBot, setFastModeByBot] = useState<Record<string, boolean>>({})

  const streamTimerRef = useRef<number | null>(null)
  const runPollTimersRef = useRef<Map<string, number>>(new Map())
  const [sessionStats, setSessionStats] = useState(loadSessionStats)
  const runSeqCursorRef = useRef<Map<string, number>>(new Map())

  const prefs: UiPreferences = settings.appearance
  const isMockMode = health === null || health.runtimeMode === 'mock'
  const activeBot = bots.find((b) => b.id === activeBotId) ?? bots[0] ?? null
  const [teams, setTeams] = useState<TeamRecordDto[]>(() =>
    hasBridge ? [] : INITIAL_MOCK_TEAMS,
  )
  const [teamsLoaded, setTeamsLoaded] = useState(false)
  const [teamsError, setTeamsError] = useState<string | null>(null)
  const [activeTeamId, setActiveTeamId] = useState<string | null>(null)
  const [teamEditor, setTeamEditor] = useState<{
    open: boolean
    mode: 'create' | 'edit'
    teamId?: string | null
    initialProjectId?: string | null
  }>({
    open: false,
    mode: 'create',
    teamId: null,
    initialProjectId: null,
  })
  const [teamRuns, setTeamRuns] = useState<Array<Record<string, unknown>>>([])
  const [activeTeamRunId, setActiveTeamRunId] = useState<string | null>(null)
  const [summaryTeamOpen,setSummaryTeamOpen]=useState<{teamId:string;ticket:number;advanced:boolean}|null>(null)
  const [activeTeamRun, setActiveTeamRun] = useState<Record<string, unknown> | null>(null)
  const [teamTasks, setTeamTasks] = useState<Array<Record<string, unknown>>>([])
  const [teamApprovals, setTeamApprovals] = useState<Array<Record<string, unknown>>>([])
  const [teamMessages, setTeamMessages] = useState<Array<Record<string, unknown>>>([])
  const [teamDiagnostics, setTeamDiagnostics] = useState<Record<string, unknown> | null>(null)
  const [teamAggregateUsage, setTeamAggregateUsage] = useState<Record<string, unknown> | null>(null)
  const [teamPlanPreview, setTeamPlanPreview] = useState<Record<string, unknown> | null>(null)
  const [teamPlanPreviewError, setTeamPlanPreviewError] = useState<string | null>(null)
  /** The plan shown in Preview plan, as the person edited it; Start uses it for the same goal. */
  const [teamPlanDraft, setTeamPlanDraft] = useState<{ goal: string; plan: TeamPlan } | null>(null)
  const [teamRunError, setTeamRunError] = useState<string | null>(null)
  const [startingTeamRun, setStartingTeamRun] = useState(false)
  const [cancellingTeamRun, setCancellingTeamRun] = useState(false)
  const [privateTasks, setPrivateTasks] = useState<PrivateTaskChatRecord[]>([])
  const [activePrivateTaskId, setActivePrivateTaskId] = useState<string | null>(null)
  const [sidebarOrg, setSidebarOrg] = useState<SidebarOrganization>({
    pinnedBotIds: [],
    botOrder: [],
    pinnedTeamIds: [],
    teamOrder: [],
  })
  const teamRequestSeqRef = useRef(0)
  const teamRunIntent=useRef(new GroupRunIntent()).current
  const renderedTeamIntent=teamRunIntent.capture()
  useEffect(() => notifyFinished(), [])
  const activeTeam = teams.find((t) => t.id === activeTeamId) ?? null
  // The list was read before the latest replies: what is running now comes from the runs this window follows.
  const activeBotSessions = (activeBot ? sessionsByBot[activeBot.id] ?? [] : []).map((session) => {
    const run = activeRunBySession[session.id]
    const activeRunId = run === undefined || run === null ? session.activeRunId : TERMINAL_RUN_STATUSES.has(run.status) ? null : run.id
    return activeRunId === session.activeRunId ? session : { ...session, activeRunId }
  })
  const activeSessionId = activeBot ? (activeSessionByBot[activeBot.id] ?? null) : null
  const draftKey = draftKeyFor(activeBotId, activeSessionId)
  useEffect(() => { setRawBannerError(null) }, [activeBotId, activeSessionId])
  const draft = drafts[draftKey] ?? ''
  // Picked files stay with their conversation and only in memory.
  const [filesByKey, setFilesByKey] = useState<Record<string, ChatFile[]>>({})
  const chatFiles = filesByKey[draftKey] ?? []
  const setChatFiles = (update: (files: ChatFile[]) => ChatFile[]) => setFilesByKey((previous) => ({ ...previous, [draftKey]: update(previous[draftKey] ?? []) }))
  const attachRef = useRef(setChatFiles)
  attachRef.current = setChatFiles
  useEffect(() => {
    const attach = (event: Event) => {
      const { files, done } = (event as CustomEvent<AttachRequest>).detail
      if (activeTeamIdRef.current || activePrivateTaskIdRef.current) return done('Open a bot chat to attach this.')
      const add = attachRef.current
      void readChatFiles(files).then((added) => { add((current) => [...current, ...added]); done() }, () => done('Could not attach the image.'))
    }
    window.addEventListener(attachFilesEvent, attach)
    return () => window.removeEventListener(attachFilesEvent, attach)
  }, [])
  const setDraft = (text: string) => setDrafts((previous) => ({ ...previous, [draftKey]: text }))
  useEffect(() => {
    if (activeBotId && activeSessionId) setDrafts((previous) => migrateBotDraftToSession(previous, activeBotId, activeSessionId))
  }, [activeBotId, activeSessionId])
  const activeBotIdRef = useRef<string | null>(activeBotId)
  const activeSessionIdRef = useRef<string | null>(activeSessionId)
  const activeTeamIdRef = useRef<string | null>(activeTeamId)
  const activePrivateTaskIdRef = useRef<string | null>(activePrivateTaskId)
  const pendingBotUpdateRef = useRef<Promise<void> | null>(null)
  const queuedPromptsByKeyRef = useRef<Record<string, QueuedPromptItem[]>>({})
  const dispatchingQueueKeysRef = useRef<Set<string>>(new Set())
  const botsRef = useRef<WorkspaceBot[]>(bots)
  const sessionsByBotRef = useRef<Record<string, SessionRecord[]>>(sessionsByBot)
  const runtimeSnapshotRef = useRef<RuntimeSnapshot | null>(runtimeSnapshot)
  const providerCatalogRef = useRef<LiveProviderCatalog>(providerCatalog)
  const fastModeByBotRef = useRef<Record<string, boolean>>(fastModeByBot)
  const isMockModeRef = useRef<boolean>(isMockMode)
  const compactingRef = useRef(false)
  const dispatchBridgePromptRef = useRef<
    ((botId: string, preferredSessionId: string | null, text: string) => Promise<unknown>) | null
  >(null)
  /** Conversations stopped by "Stop and send": the waiting message goes out once the reply has ended. */
  const sendAfterStopRef = useRef(new Set<string>())
  const dispatchMockTurnRef = useRef<((botId: string, text: string) => void) | null>(null)
  activeBotIdRef.current = activeBotId
  activeSessionIdRef.current = activeSessionId
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  const [composerFocus, setComposerFocus] = useState(0)
  // Terminal's diff notes go to the bot chat on screen (workspaceEvents.ts); group and task chats take none.
  const chatOnScreen = activePrivateTaskId || activeTeamId || !activeBot ? null : activeBot
  useEffect(() => {
    publishChat(chatOnScreen ? { botId: chatOnScreen.id, name: chatOnScreen.name, projectId: chatOnScreen.projectId ?? null } : null, Boolean(activePrivateTaskId))
  }, [chatOnScreen?.id, chatOnScreen?.name, chatOnScreen?.projectId, activePrivateTaskId])
  useEffect(() => () => { publishChat(null); publishPlace(null) }, [])
  // Terminals follow the chat (Workspace.tsx), so nothing else has to say which project they are of.
  const chatTeam = activeTeamId ? teams.find(team => team.id === activeTeamId) : undefined
  const placeKey = chatTeam ? `team:${chatTeam.id}` : activeBot ? `bot:${activeBot.id}` : undefined
  const placeProject = chatTeam ? chatTeam.projectId ?? null : activeBot?.projectId ?? null
  const placePath = chatTeam ? undefined : activeBot?.workspacePath || undefined
  const splitRef = useRef(false)
  splitRef.current = Boolean(panelHost) && chatVisible
  const lastPlace = useRef<string>(undefined)
  useLayoutEffect(() => {
    publishPlace(placeKey ? { key: placeKey, projectId: placeProject, ...(placePath ? { path: placePath } : {}) } : null)
    if (lastPlace.current && lastPlace.current !== placeKey) leaveCell(placeProject, splitRef.current)
    lastPlace.current = placeKey
  }, [placeKey, placeProject, placePath])
  useEffect(() => {
    const take = (event: Event) => {
      const request = (event as CustomEvent<WorkspaceRequest>).detail
      if (request.kind !== 'draft') return
      const bot = botsRef.current.find((b) => b.id === activeBotIdRef.current) ?? botsRef.current[0]
      if (activeTeamIdRef.current || activePrivateTaskIdRef.current || !bot) return request.done('Open a bot chat to use these notes.')
      const key = draftKeyFor(activeBotIdRef.current, activeSessionIdRef.current)
      const current = draftsRef.current[key] ?? ''
      if (current.trimStart().startsWith('/')) return request.done('The message box holds a command. Send or delete it first.')
      if (appendDraft(current, request.text).length > DRAFT_LIMIT) return request.done('These notes are too long for one message. Shorten or delete some.')
      setDrafts((previous) => ({ ...previous, [key]: appendDraft(previous[key] ?? '', request.text) }))
      setComposerFocus((value) => value + 1)
      request.done()
    }
    window.addEventListener(workspaceRequest, take)
    return () => window.removeEventListener(workspaceRequest, take)
  }, [])
  activeTeamIdRef.current = activeTeamId
  activePrivateTaskIdRef.current = activePrivateTaskId
  botsRef.current = bots
  sessionsByBotRef.current = sessionsByBot
  runtimeSnapshotRef.current = runtimeSnapshot
  providerCatalogRef.current = providerCatalog
  fastModeByBotRef.current = fastModeByBot
  isMockModeRef.current = isMockMode
  const updateQueuedPrompts = (
    updater: (prev: Record<string, QueuedPromptItem[]>) => Record<string, QueuedPromptItem[]>,
  ) => {
    setQueuedPromptsByKey((prev) => {
      const next = updater(prev)
      queuedPromptsByKeyRef.current = next
      return next
    })
  }
  const activeSessionRun = activeSessionId ? (activeRunBySession[activeSessionId] ?? null) : null
  const activeSessionInspection = activeSessionId
    ? (inspectionBySession[activeSessionId] ?? null)
    : null
  const activeSessionSending = Boolean(activeBot && sendingKeys.has(activeSessionId ?? `pending:${activeBot.id}`))
  const activeSessionIsStreaming = activeSessionSending || Boolean(
    activeSessionRun && !TERMINAL_RUN_STATUSES.has(activeSessionRun.status),
  )
  const activeMessages = hasBridge
    ? (activeSessionId ? (messagesBySession[activeSessionId] ?? []) : [])
    : (activeBot ? (messagesByBot[activeBot.id] ?? []) : [])

  useEffect(() => {
    if (!settingsRequest) return
    setSettingsInitialSection(settingsRequest.section)
    setSettingsOpen(true)
  }, [settingsRequest])

  useEffect(() => {
    const apply = () => {
      document.documentElement.dataset.theme = resolveEffectiveTheme(prefs.theme)
      document.documentElement.dataset.reducedMotion = String(prefs.reducedMotion)
    }
    apply()
    void window.ghostBot?.setNativeTheme?.(prefs.theme === 'light' || prefs.theme === 'system' ? prefs.theme : 'dark').catch(() => {})
    const media = window.matchMedia?.('(prefers-color-scheme: light)')
    if (!media) return
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [prefs.theme, prefs.reducedMotion])

  useEffect(() => {
    const bridge = window.ghostBot
    if (!bridge) return

    const bootTicket=navigationIntent.capture()
    const legacy = loadUiPreferences()
    void Promise.all([
      bridge.getDaemonHealth(),
      bridge.listProviders(),
      bridge.listBots(),
      bridge.migrateLocalSettings(legacy),
      // A slow runtime must not drop the whole app into offline preview.
      bridge.getRuntimeSnapshot(false).catch(() => null),
      bridge.getSidebarOrganization().catch(() => ({
        pinnedBotIds: [],
        botOrder: [],
        pinnedTeamIds: [],
        teamOrder: [],
      })),
    ])
      .then(([daemonHealth, providerList, botsRes, loadedSettings, snap, org]) => {
        setHealth(daemonHealth)
        setProviders(providerList)
        setBots(botsRes.bots.map(recordToWorkspaceBot))
        setSettings(loadedSettings)
        setRuntimeSnapshot(snap)
        if (!snap) void bridge.getRuntimeSnapshot(true).then(setRuntimeSnapshot).catch(() => {})
        setSidebarOrg(org)
        const initialBotId =
          loadedSettings.general.launchBehavior === 'restore'
            ? (botsRes.activeBotId ?? botsRes.bots[0]?.id ?? null)
            : (botsRes.bots[0]?.id ?? null)
        if (navigationIntent.current(bootTicket)) {
          freshStartRef.current = loadedSettings.general.launchBehavior === 'new-session' && initialBotId ? {bot:initialBotId,ticket:bootTicket} : null
          setActiveBotId(initialBotId)
        } else {
          // Late boot settings must not arm a fresh chat for a later selection.
          setActiveBotId(prev=>prev??initialBotId)
        }
        if (initialBotId) {
          setNavHistory((prev) =>
            prev.items.length === 0
              ? { items: [{ kind: 'bot', id: initialBotId }], index: 0 }
              : prev,
          )
        }
        setBotsLoaded(true)
        for (const b of botsRes.bots) {
          void listBotConversations(bridge, b.id)
            .then((sessRes) => {
              setSessionsByBot((prev) => ({
                ...prev,
                [b.id]: prev[b.id] ?? sessRes.sessions,
              }))
              if (sessRes.activeSessionId) {
                setActiveSessionByBot((prev) => ({
                  ...prev,
                  [b.id]: prev[b.id] ?? sessRes.activeSessionId,
                }))
              }
            })
            .catch(() => {})
        }
        bridge
          .listTeams()
          .then((res) => {
            setTeams(res.teams)
            setTeamsError(null)
            setTeamsLoaded(true)
          })
          .catch((err: unknown) => {
            setTeamsError(errorText(err, 'Failed to load teams'))
            setTeamsLoaded(true)
          })
        bridge
          .listPrivateTaskChats({})
          .then((res) => {
            setPrivateTasks(res.tasks)
          })
          .catch(() => {})
      })
      .catch((err: unknown) => {
        setBannerError(errorText(err, 'Failed to load workspace state'))
        setBotsLoaded(true)
        setTeamsLoaded(true)
      })
    void fetchLiveProviderCatalog(bridge).then(setProviderCatalog).catch(() => {})
    void bridge.getAppInfo?.().then(setAppInfo).catch(() => {})
    void bridge
      .listProjects?.()
      .then((res) => {
        if (!res) return
        setProjects(res.projects)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const bridge = window.ghostBot
    if (!bridge?.listProjects) return
    const syncProjects = (event: Event) => {
      void refreshProjects(bridge, event)
        .then((res) => {
          setProjects(res.projects)
          // A reconnected project moved its bots to the new folder.
          return bridge.listBots().then(({ bots: records }) => {
            const folders = new Map(records.map((record) => [record.id, record.workspacePath]))
            setBots((prev) => prev.some((bot) => folders.has(bot.id) && folders.get(bot.id) !== bot.workspacePath)
              ? prev.map((bot) => folders.has(bot.id) ? { ...bot, workspacePath: folders.get(bot.id)! } : bot) : prev)
          })
        })
        .catch(() => {})
    }
    window.addEventListener(projectsChanged, syncProjects)
    return () => window.removeEventListener(projectsChanged, syncProjects)
  }, [])

  useEffect(() => {
    return () => {
      if (streamTimerRef.current !== null) {
        window.clearInterval(streamTimerRef.current)
      }
      for (const timer of runPollTimersRef.current.values()) {
        window.clearTimeout(timer)
      }
      runPollTimersRef.current.clear()
      runSeqCursorRef.current.clear()
    }
  }, [])

  // What is said in a call is a message here, and its answer is shown while it is written.
  const calls = useCalls()
  const saidInCall = async ({ botId, sessionId, runId }: { botId: string; sessionId: string; runId: string | null }) => {
    const bridge = window.ghostBot
    if (!bridge) return
    const run = runId ? await bridge.getRun(runId) : null
    if (!(sessionsByBotRef.current[botId] ?? []).some((session) => session.id === sessionId)) {
      const { sessions } = await listBotConversations(bridge, botId)
      setSessionsByBot((prev) => ({ ...prev, [botId]: sessions }))
    }
    if (!run) return refreshSessionMessages(sessionId)
    setActiveSessionByBot((prev) => (prev[botId] === sessionId ? prev : { ...prev, [botId]: sessionId }))
    setActiveRunBySession((prev) => ({ ...prev, [sessionId]: run }))
    await refreshSessionMessages(sessionId, run)
    startPollingRun(botId, sessionId, run)
  }
  useEffect(() => window.ghostBot?.call?.onSaid((at) => { void saidInCall(at).catch(() => {}) }))
  // Another model was chosen on the card of the call.
  useEffect(() => window.ghostBot?.call?.onBot((record) => {
    const old = bots.find((bot) => bot.id === record.id)
    // The chat's own menu goes back to this mode with that provider.
    if (old && old.runtimeId !== record.runtimeId) localStorage.setItem(`ghost-permission:${old.id}:${old.runtimeId}`, old.permission)
    setBots((prev) => prev.map((bot) => (bot.id === record.id ? { ...bot, ...recordToWorkspaceBot(record) } : bot)))
    reconcileBotSessionForRuntime(record.id, record.runtimeId)
  }))
  useEffect(() => window.ghostBot?.call?.onShowBot((botId) => { if (botId !== activeBotId || activeTeamId) handleSelectBot(botId) }))

  const stopPollingRun = (runId: string) => {
    const existing = runPollTimersRef.current.get(runId)
    if (existing !== undefined) {
      window.clearTimeout(existing)
      runPollTimersRef.current.delete(runId)
    }
    runSeqCursorRef.current.delete(`active:${runId}`)
  }

  const refreshSessionMessages = async (sessionId: string, runOverride?: RunRecord | null) => {
    const bridge = window.ghostBot
    if (!bridge) return
    const res = await bridge.listMessages({ sessionId, limit: 200 })
    const currentRun = runOverride ?? activeRunBySession[sessionId] ?? null
    setMessagesBySession((prev) => ({
      ...prev,
      [sessionId]: keepStreamed(prev[sessionId], res.messages.map((m) => persistedToChatMessage(m, currentRun))),
    }))
  }

  const startPollingRun = (
    botId: string,
    sessionId: string,
    run: RunRecord,
    assistantMessageId?: string,
  ) => {
    const bridge = window.ghostBot
    if (!bridge) return
    if (TERMINAL_RUN_STATUSES.has(run.status)) {
      stopPollingRun(run.id)
      return
    }
    const activeKey = `active:${run.id}`
    if (runSeqCursorRef.current.has(activeKey)) return
    runSeqCursorRef.current.set(activeKey, 1)

    const scheduleNext = (delayMs: number) => {
      if (!runSeqCursorRef.current.has(activeKey)) return
      const timer = window.setTimeout(() => {
        void pollOnce()
      }, delayMs)
      runPollTimersRef.current.set(run.id, timer)
    }

    let failures = 0
    // Thinking until the first word or tool, Working from then on.
    let wrote = false
    const markSilent = (silent: boolean) => setMessagesBySession((prev) => {
      const list = prev[sessionId]
      if (!list?.some((m) => m.role === 'assistant' && m.streaming && (silent ? m.reconnecting !== DAEMON_SILENT : m.reconnecting === DAEMON_SILENT))) return prev
      return { ...prev, [sessionId]: list.map((m) => m.role === 'assistant' && m.streaming
        ? { ...m, reconnecting: silent ? DAEMON_SILENT : m.reconnecting === DAEMON_SILENT ? undefined : m.reconnecting } : m) }
    })

    const pollOnce = async () => {
      if (!runSeqCursorRef.current.has(activeKey)) return
      try {
        const collectedEvents: Awaited<ReturnType<typeof bridge.getRunEvents>>['events'] = []
        const fromStart = !runSeqCursorRef.current.get(run.id)
        let afterSeq = runSeqCursorRef.current.get(run.id) ?? 0
        let hasMore = true
        let pages = 0
        while (hasMore && pages < 5) {
          const page = await bridge.getRunEvents({ runId: run.id, afterSeq, limit: 200 })
          if (page.events.length > 0) {
            collectedEvents.push(...page.events)
            afterSeq = page.lastSeq
          }
          hasMore = page.hasMore
          pages += 1
        }
        const latestRun = await bridge.getRun(run.id)
        if (!runSeqCursorRef.current.has(activeKey)) return
        if (failures > 0) {
          failures = 0
          markSilent(false)
        }

        wrote ||= collectedEvents.some((evt) => evt.type === 'message.delta' || evt.type === 'tool.started')
        const live = latestRun.liveOutput
        if (live) setMessagesBySession((prev) => {
          const list = prev[sessionId] ?? []
          const fresh = (tool: ToolStep) => tool.status === 'running' && live[tool.id] !== undefined && live[tool.id] !== tool.live
          const target = list.find((m) => m.role === 'assistant' && m.tools?.some(fresh))
          if (target?.role !== 'assistant') return prev
          return { ...prev, [sessionId]: list.map((m) => m === target ? { ...target, tools: target.tools!.map((tool) => fresh(tool) ? { ...tool, live: live[tool.id]! } : tool) } : m) }
        })
        if (collectedEvents.length > 0) {
          runSeqCursorRef.current.set(run.id, afterSeq)
          setSessionStats(prev => {
            const stats = addRunEvents(prev[sessionId], collectedEvents)
            if (!stats || stats === prev[sessionId]) return prev
            const all = { ...prev, [sessionId]: stats }
            saveSessionStats(all)
            return all
          })
          setMessagesBySession((prev) => {
            const list = prev[sessionId] ?? []
            const targetIdx = assistantMessageId
              ? list.findIndex((m) => m.id === assistantMessageId)
              : list.map((m) => m.role).lastIndexOf('assistant')
            if (targetIdx < 0) return prev
            const target = list[targetIdx]
            if (!target || target.role !== 'assistant') return prev

            let nextText = fromStart && collectedEvents.some((evt) => evt.type === 'message.delta') ? '' : target.text
            let nextTools = target.tools ? [...target.tools] : []
            let nextApproval = target.approval
            let nextReconnecting = target.reconnecting

            for (const evt of collectedEvents) {
              if (evt.type === 'message.delta' || evt.type === 'tool.started') nextReconnecting = undefined
              if (evt.type === 'run.reconnecting') {
                nextReconnecting = reconnectNotice(evt.payload)
              } else if (evt.type === 'message.delta' && typeof evt.payload.delta === 'string') {
                nextText += evt.payload.delta
              } else if (evt.type === 'tool.started') {
                const toolId = String(evt.payload.toolCallId ?? `tool-${evt.seq}`)
                const label = String(evt.payload.toolName ?? 'Simulated tool')
                const detail = typeof evt.payload.summary === 'string' && evt.payload.summary.trim() ? evt.payload.summary.trim().slice(0, TOOL_DETAIL_MAX) : undefined
                if (!nextTools.some((t) => t.id === toolId)) {
                  nextTools.push({ id: toolId, label, status: 'running', ...(detail ? { detail } : {}), at: nextText.length, startedAt: evt.timestamp })
                }
              } else if (evt.type === 'tool.completed') {
                const toolId = String(evt.payload.toolCallId ?? '')
                const { failed, output, exitCode, more } = toolResult(evt.payload)
                const edits = toolEdits(evt.payload.edits)
                nextTools = nextTools.map((t) =>
                  t.id === toolId ? { ...t, live: undefined, status: failed ? 'failed' as const : 'done' as const, ...(output ? { output } : {}), ...(exitCode !== undefined ? { exitCode } : {}), ...(more ? { more: { runId: run.id, seq: evt.seq, ...more } } : {}), ...(edits.length ? { edits } : {}), endedAt: evt.timestamp } : t,
                )
              } else if (evt.type === 'approval.requested') {
                const appId = String(evt.payload.approvalId ?? 'approval')
                const title = String(evt.payload.title ?? 'Approval required')
                const cmd = String(evt.payload.command ?? '')
                const blockedReadOnly = Boolean(evt.payload.blockedInReadOnly)
                const isMockApp = evt.payload.isMock !== false
                nextApproval = {
                  id: appId,
                  title,
                  description: cmd,
                  diffTitle: blockedReadOnly
                    ? 'Blocked in read-only mode'
                    : isMockApp
                      ? 'Simulated action preview'
                      : 'Live action preview',
                  diffText: cmd,
                  actionType:
                    typeof evt.payload.tool === 'string'
                      ? evt.payload.tool
                      : typeof evt.payload.actionType === 'string'
                        ? evt.payload.actionType
                        : undefined,
                  argsHash: typeof evt.payload.argsHash === 'string' ? evt.payload.argsHash : undefined,
                  permissionMode:
                    typeof evt.payload.permissionMode === 'string'
                      ? evt.payload.permissionMode
                      : undefined,
                  expiresAt:
                    typeof evt.payload.expiresAt === 'string' ? evt.payload.expiresAt : undefined,
                  isMock: isMockApp,
                  decision: blockedReadOnly ? 'denied' : 'pending',
                }
              } else if (evt.type === 'approval.denied' && nextApproval) {
                nextApproval = { ...nextApproval, decision: 'denied' }
              } else if (evt.type === 'approval.expired' && nextApproval) {
                nextApproval = { ...nextApproval, decision: 'expired' }
              } else if (evt.type === 'approval.revoked' && nextApproval) {
                nextApproval = { ...nextApproval, decision: 'revoked' }
              } else if (evt.type === 'approval.resolution_failed' && nextApproval) {
                nextApproval = { ...nextApproval, decision: 'resolution_failed' }
              } else if (evt.type === 'approval.resolved' && nextApproval) {
                const decision = evt.payload.decision === 'approved' ? 'approved' : 'denied'
                nextApproval = { ...nextApproval, decision }
              }
            }

            const updated = [...list]
            updated[targetIdx] = {
              ...target,
              text: nextText,
              tools: nextTools.length > 0 ? nextTools : undefined,
              approval: nextApproval,
              reconnecting: nextReconnecting,
              streaming: !TERMINAL_RUN_STATUSES.has(latestRun.status),
            }
            return { ...prev, [sessionId]: updated }
          })
        }

        setActiveRunBySession((prev) => ({ ...prev, [sessionId]: latestRun }))
        setBots((prev) =>
          prev.map((b) => {
            if (b.id !== botId) return b
            if (latestRun.status === 'awaiting_approval') {
              return { ...b, statusLabel: 'Approval needed', avatarStatus: 'approval' }
            }
            if (TERMINAL_RUN_STATUSES.has(latestRun.status)) {
              return {
                ...b,
                statusLabel: latestRun.status === 'failed' ? 'Error' : 'Ready',
                avatarStatus: latestRun.status === 'completed' ? 'completed' : latestRun.status === 'failed' ? 'error' : 'idle',
              }
            }
            return { ...b, statusLabel: latestRun.status === 'cancelling' ? 'Stopping…' : 'Thinking...', avatarStatus: wrote ? 'working' : 'thinking' }
          }),
        )

        if (TERMINAL_RUN_STATUSES.has(latestRun.status)) {
          stopPollingRun(run.id)
          setSessionStats(prev => {
            const stats = prev[sessionId]
            const ended = stats && endActivity(stats, run.id)
            if (!ended || ended === stats) return prev
            const all = { ...prev, [sessionId]: ended }
            saveSessionStats(all)
            return all
          })
          // The reply is over: what follows only refreshes the view and must never turn it into a failure.
          await refreshSessionMessages(sessionId, latestRun).catch(() => undefined)
          const isCurrentlyViewed =
            !activeTeamIdRef.current &&
            !activePrivateTaskIdRef.current &&
            activeBotIdRef.current === botId &&
            activeSessionIdRef.current === sessionId
          if (isCurrentlyViewed) {
            await bridge.markSessionRead(sessionId).catch(() => undefined)
          }
          const [sessRes, insp] = await Promise.all([
            listBotConversations(bridge, botId).catch(() => null),
            bridge.inspectSession(sessionId).catch(() => null),
          ])
          if (sessRes) setSessionsByBot((prev) => ({ ...prev, [botId]: sessRes.sessions }))
          if (insp) setInspectionBySession((prev) => ({ ...prev, [sessionId]: insp }))
          if (latestRun.runtimeId === 'codex') {
            void handleRefreshRuntime().catch(() => undefined)
          }
          const candidateKeys = [`session:${sessionId}`, `pending:${botId}`]
          const sendNow = sendAfterStopRef.current.delete(sessionId)
          if (latestRun.status !== 'completed' && !sendNow) {
            const waiting: string[] = []
            for (const qKey of candidateKeys) {
              for (;;) {
                const { nextItem, nextQueues } = dequeueNextPromptItem(queuedPromptsByKeyRef.current, qKey)
                if (!nextItem) break
                waiting.push(nextItem.text)
                queuedPromptsByKeyRef.current = nextQueues
              }
            }
            if (waiting.length) {
              setQueuedPromptsByKey(queuedPromptsByKeyRef.current)
              const key = draftKeyFor(botId, sessionId)
              setDrafts((previous) => ({ ...previous, [key]: [previous[key], ...waiting].filter(Boolean).join('\n\n') }))
            }
          } else {
            for (const qKey of candidateKeys) {
              if (dispatchingQueueKeysRef.current.has(qKey)) continue
              const { nextItem, nextQueues } = dequeueNextPromptItem(
                queuedPromptsByKeyRef.current,
                qKey,
              )
              if (!nextItem) continue
              queuedPromptsByKeyRef.current = nextQueues
              setQueuedPromptsByKey(nextQueues)
              dispatchingQueueKeysRef.current.add(qKey)
              const runner = dispatchBridgePromptRef.current
              if (runner) {
                void runner(botId, sessionId, nextItem.text).finally(() => {
                  dispatchingQueueKeysRef.current.delete(qKey)
                })
              } else {
                dispatchingQueueKeysRef.current.delete(qKey)
              }
              break
            }
          }
        } else {
          scheduleNext(120)
        }
      } catch {
        // Only the daemon says a run failed; until then a read that did not work is tried again.
        failures += 1
        if (failures === 2) markSilent(true)
        scheduleNext(pollRetryDelay(failures))
      }
    }

    void pollOnce()
  }

  useEffect(() => {
    const bridge = window.ghostBot
    if (!bridge || !activeBotId || !botsLoaded) return

    let cancelled = false
    const syncSessions = async () => {
      const ticket=navigationIntent.capture()
      const current=()=>!cancelled&&navigationIntent.current(ticket)
      await navigationIntent.settled()
      if (!current()) return
      const createEmpty=async()=>{
        let created:Awaited<ReturnType<typeof bridge.createSession>>|undefined
        const written=await navigationIntent.write(ticket,async()=>{
          if(current())created=await bridge.createSession({agentId:activeBotId,title:'New conversation',reuseEmpty:true})
        })
        return written&&current()?created:undefined
      }
      try {
        let listRes = await listBotConversations(bridge, activeBotId)
        if (!current()) return

        if (listRes.sessions.length === 0) {
          const created = await createEmpty()
          if (!created || !current()) return
          listRes = {
            sessions: [created],
            activeSessionId: created.id,
            total: 1,
          }
        }

        let chosenSessionId = listRes.activeSessionId ?? listRes.sessions[0]?.id ?? null
        const fresh=freshStartRef.current
        if (fresh && fresh.ticket!==ticket) freshStartRef.current=null
        if (fresh?.bot===activeBotId && fresh.ticket===ticket) {
          freshStartRef.current = null
          const unused = await createEmpty()
          if (!unused || !current()) return
          listRes = { ...listRes, sessions: [unused, ...listRes.sessions.filter((s) => s.id !== unused.id)] }
          chosenSessionId = unused.id
        }
        if (!current()) return
        setSessionsByBot((prev) => ({ ...prev, [activeBotId]: listRes.sessions }))
        setActiveSessionByBot((prev) => ({ ...prev, [activeBotId]: chosenSessionId }))

        if (chosenSessionId) {
          const chosenSession = listRes.sessions.find((s) => s.id === chosenSessionId)
          let activeRun: RunRecord | null = null
          if (chosenSession?.activeRunId) {
            activeRun = await bridge.getRun(chosenSession.activeRunId)
            if (!current()) return
            setActiveRunBySession((prev) => ({ ...prev, [chosenSessionId]: activeRun }))
          }

          const [msgRes, insp] = await Promise.all([
            bridge.listMessages({ sessionId: chosenSessionId, limit: 200 }),
            bridge.inspectSession(chosenSessionId),
          ])
          if (!current()) return
          setMessagesBySession((prev) => ({
            ...prev,
            [chosenSessionId]: keepStreamed(prev[chosenSessionId], msgRes.messages.map((m) => persistedToChatMessage(m, activeRun))),
          }))
          setInspectionBySession((prev) => ({ ...prev, [chosenSessionId]: insp }))

          if (activeRun && !TERMINAL_RUN_STATUSES.has(activeRun.status)) {
            startPollingRun(activeBotId, chosenSessionId, activeRun)
          }
        }
      } catch (err) {
        if (current()) setBannerError(errorText(err, 'Failed to load sessions'))
      }
    }

    void syncSessions()
    return () => {
      cancelled = true
    }
  }, [activeBotId, botsLoaded])

  /** Changes still being saved; an answer to an older one must not undo what a newer one already shows. */
  const settingsPending = useRef(0)
  const queueSettingsWrite = (write: () => Promise<AppSettings>): Promise<void> => {
    settingsPending.current += 1
    const written = settingsWrites.current.then(async () => {
      try {
        const saved = await write()
        if (settingsPending.current === 1) setSettings(saved)
      } catch (err) {
        // What was shown ahead of the save goes back to what is saved.
        if (settingsPending.current === 1) await window.ghostBot?.getSettings().then(setSettings).catch(() => {})
        throw err
      } finally {
        settingsPending.current -= 1
      }
    })
    settingsWrites.current = written.catch(() => undefined)
    return written
  }

  const handleUpdateSettings = async (patch: AppSettingsPatch): Promise<void> => {
    const bridge = window.ghostBot
    if (bridge) {
      await queueSettingsWrite(() => bridge.updateSettings(patch))
      return
    }
    setSettings((prev) => {
      const next = AppSettingsSchema.parse({
        general: { ...prev.general, ...(patch.general ?? {}) },
        appearance: { ...prev.appearance, ...(patch.appearance ?? {}) },
        personalization: { ...prev.personalization, ...(patch.personalization ?? {}) },
        permissions: { ...prev.permissions, ...(patch.permissions ?? {}) },
        privacy: { ...prev.privacy, ...(patch.privacy ?? {}) },
      })
      saveUiPreferences(next.appearance)
      return next
    })
  }

  const handleResetSettings = async (): Promise<void> => {
    const bridge = window.ghostBot
    if (bridge) {
      await queueSettingsWrite(() => bridge.resetSettings())
      return
    }
    saveUiPreferences(DEFAULT_APP_SETTINGS.appearance)
    setSettings(DEFAULT_APP_SETTINGS)
  }

  const handleRefreshRuntime = async (): Promise<void> => {
    const bridge = window.ghostBot
    if (!bridge) return
    const [snap, providerList, nextCatalog] = await Promise.all([
      bridge.getRuntimeSnapshot(true),
      bridge.listProviders(),
      fetchLiveProviderCatalog(bridge),
    ])
    setRuntimeSnapshot(snap)
    setProviders(providerList)
    setProviderCatalog(nextCatalog)
  }

  // Terminal's title-bar button folds the shared right panel; tell it the state back.
  const toggleRight = useRef(() => {})
  toggleRight.current = () => updateAppearance({ rightCollapsed: !prefs.rightCollapsed })
  useEffect(() => {
    const toggle = () => toggleRight.current()
    window.addEventListener(rightPanelToggle, toggle)
    return () => window.removeEventListener(rightPanelToggle, toggle)
  }, [])
  // In the same frame as the panel itself, so the button never says the opposite of what is on screen.
  useLayoutEffect(() => {
    rightPanel.open = !prefs.rightCollapsed
  }, [prefs.rightCollapsed])
  // A terminal shown in the chat's panel gets its own width (480 at first), kept apart from the other tabs'.
  const [terminalWidth, setTerminalWidth] = useState(() => Number(localStorage.getItem('ghost-right-terminal-width')) || 480)
  const showsTerminal = Boolean(usePicked()) && !panelHost
  const rightWidth = showsTerminal ? terminalWidth : prefs.rightWidth
  const setRightWidth = (width: number) => {
    const next = Math.min(800, Math.max(240, width))
    if (!showsTerminal) { updateAppearance({ rightWidth: next }); return }
    setTerminalWidth(next)
    localStorage.setItem('ghost-right-terminal-width', String(next))
  }
  const updateAppearance = (patch: Partial<UiPreferences>) => {
    // Shown at once: a held arrow key on a panel's edge counts from the width on screen.
    setSettings((prev) => ({ ...prev, appearance: { ...prev.appearance, ...patch } }))
    void handleUpdateSettings({ appearance: patch }).catch((err: unknown) => {
      setBannerError(errorText(err, 'Failed to save appearance preference'))
    })
  }
  const [listOver, setListOver] = useState(false)
  useEffect(() => {
    if (!listOver) return
    const down = (event: MouseEvent) => {
      const at = event.target as Element | null
      // Menus and dialogs opened from the list are part of it.
      if (at?.closest('.gb-center, .wt-workspace')) setListOver(false)
    }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) setListOver(false) }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [listOver])
  const leftCollapsed = tight ? !listOver : prefs.leftCollapsed
  const showLeft = (on: boolean) => tight ? setListOver(on) : updateAppearance({ leftCollapsed: !on })

  // A clicked link was opened in the in-app Browser: open the right panel on that tab.
  const [showBrowser, setShowBrowser] = useState(false)
  const browserShown = useCallback(() => setShowBrowser(false), [])
  useEffect(() => window.ghostBot?.onShowWorkspaceBrowser?.(() => { setBrowserView('yours'); setShowBrowser(true) }), [])
  useEffect(() => {
    if (showBrowser && prefs.rightCollapsed) updateAppearance({ rightCollapsed: false })
  }, [showBrowser])

  const startResize =
    (side: 'left' | 'right') => (e: ReactMouseEvent<HTMLDivElement>) => {
      e.preventDefault()
      const startX = e.clientX
      const startWidth = side === 'left' ? prefs.leftWidth : rightWidth

      const onMove = (ev: MouseEvent) => {
        const delta = ev.clientX - startX
        if (side === 'left') {
          updateAppearance({ leftWidth: Math.min(380, Math.max(180, startWidth + delta)) })
        } else {
          setRightWidth(startWidth - delta)
        }
      }
      const onUp = () => {
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    }

  const handleResizeKeyDown =
    (side: 'left' | 'right') => (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      const step = e.key === 'ArrowRight' ? 16 : -16
      if (side === 'left') {
        updateAppearance({ leftWidth: Math.min(380, Math.max(180, prefs.leftWidth + step)) })
      } else {
        setRightWidth(rightWidth - step)
      }
    }

  const refreshTeams = async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const res = await bridge.listTeams()
      setTeams(res.teams)
      setTeamsError(null)
    } catch (err) {
      setTeamsError(errorText(err, 'Failed to load teams'))
    }
  }

  const [archivedTeam, setArchivedTeam] = useState<{ id: string; name: string } | null>(null)
  const loadArchivedTeams = async () => {
    const bridge = window.ghostBot
    if (!bridge) return []
    return (await bridge.listTeams({ includeArchived: true, limit: 100 })).teams.filter((team) => team.archivedAt)
  }
  const handleRestoreTeam = async (teamId: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    await bridge.restoreTeam(teamId)
    setArchivedTeam((prev) => (prev?.id === teamId ? null : prev))
    await refreshTeams()
  }
  const handleDeleteTeam = async (teamId: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    await bridge.deleteTeam(teamId)
    setArchivedTeam((prev) => (prev?.id === teamId ? null : prev))
  }

  const loadTeamWorkspace = async (teamId:string, preferredRunId:string|null= null, explicit=false, expected:GroupRunIntentToken|null=renderedTeamIntent) => {
    const bridge=window.ghostBot
    if (!bridge) return
    const selection=explicit ? teamRunIntent.select(teamId,preferredRunId) : expected
    if (!teamRunIntent.current(selection) || !teamRunIntent.matches(selection,teamId,preferredRunId)) return
    const reqSeq=++teamRequestSeqRef.current
    const current=()=>teamRunIntent.current(selection)&&reqSeq===teamRequestSeqRef.current
    if(explicit){
      // Never keep another run's actionable data on screen during an exact selection.
      setActiveTeamRunId(preferredRunId)
      setActiveTeamRun(null);setTeamTasks([]);setTeamApprovals([]);setTeamMessages([])
      setTeamDiagnostics(null);setTeamAggregateUsage(null);setTeamRunError(null)
    }
    try {
      const runsRes=await bridge.listTeamRuns(teamId)
      if(!current())return
      const {runs,chosenRunId}=await resolveGroupRunSelection(teamId,runsRes.runs,preferredRunId,id=>bridge.getTeamRun(id))
      if(!current())return
      if(!chosenRunId){
        if(!teamRunIntent.resolve(selection,null))return
        setTeamRuns(runs);setActiveTeamRunId(null);setActiveTeamRun(null)
        setTeamTasks([]);setTeamApprovals([]);setTeamMessages([]);setTeamDiagnostics(null);setTeamAggregateUsage(null)
        return
      }
      const [runObj,tasksRes,approvalsRes,messagesRes,diagObj,usageObj]=await Promise.all([
        bridge.getTeamRun(chosenRunId),
        bridge.listTeamRunTasks(chosenRunId),
        bridge.listTeamRunApprovals(chosenRunId),
        bridge.listTeamMessages({teamId,teamRunId:chosenRunId,limit:100}),
        bridge.getTeamDiagnostics(chosenRunId).catch(()=>null),
        bridge.getTeamAggregateUsage(chosenRunId).catch(()=>null),
      ])
      if(!current())return
      if(runObj.id!==chosenRunId||runObj.teamId!==teamId)throw Error('Group run unavailable')
      if(!teamRunIntent.resolve(selection,chosenRunId))return
      // Commit coherent run, tasks, approvals and selector together after exact identity validation.
      setTeamRuns(runs);setActiveTeamRunId(chosenRunId);setActiveTeamRun(runObj)
      setTeamTasks(tasksRes.tasks);setTeamApprovals(approvalsRes.approvals);setTeamMessages(messagesRes.messages)
      setTeamDiagnostics(diagObj);setTeamAggregateUsage(usageObj);setTeamRunError(null)
    }catch(err){
      if(current())setTeamRunError(errorText(err,'Failed to load team workspace'))
    }
  }

  useEffect(() => {
    if (!activeTeamId || !activeTeamRunId || !activeTeamRun) return
    const status = typeof activeTeamRun.status === 'string' ? activeTeamRun.status : ''
    const isActive =
      status === 'pending' ||
      status === 'queued' ||
      status === 'running' ||
      status === 'awaiting_approval' ||
      status === 'cancelling'
    if (!isActive) return
    const timer = window.setTimeout(() => {
      void loadTeamWorkspace(activeTeamId, activeTeamRunId,false,renderedTeamIntent)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [activeTeamId, activeTeamRunId, activeTeamRun])

  // A task finishes in the daemon whichever chat is open, so the sidebar asks while any is unfinished.
  const hasUnfinishedTask = privateTasks.some((t) => ['queued', 'running', 'awaiting_approval', 'cancelling'].includes(t.status))
  useEffect(() => {
    if (!hasUnfinishedTask) return
    const timer = window.setInterval(() => {
      void window.ghostBot?.listPrivateTaskChats({}).then((res) => setPrivateTasks(res.tasks)).catch(() => {})
    }, 1000)
    return () => window.clearInterval(timer)
  }, [hasUnfinishedTask])

  const clearTeamWorkspaceState = () => {
    teamRunIntent.clear()
    teamRequestSeqRef.current += 1
    setTeamRuns([])
    setActiveTeamRunId(null)
    setActiveTeamRun(null)
    setTeamTasks([])
    setTeamApprovals([])
    setTeamMessages([])
    setTeamDiagnostics(null)
    setTeamAggregateUsage(null)
    setTeamPlanPreview(null)
    setTeamPlanPreviewError(null)
    setTeamPlanDraft(null)
    setTeamRunError(null)
  }

  const refreshPrivateTasks = () => {
    const bridge = window.ghostBot
    if (!bridge) return
    void bridge
      .listPrivateTaskChats({})
      .then((res) => setPrivateTasks(res.tasks))
      .catch(() => {})
  }

  const pushNavHistory = (kind: 'bot' | 'team', id: string) => setNavHistory((prev) => recordVisit(prev, { kind, id }))

  const handleSelectTeam = (teamId: string, recordHistory = true, fromSearch = false, intent?: number, summaryTarget?:{runId?:string;discussionId?:string|null}) => {
    const ticket = intent ?? beginNavigation()
    if (!navigationIntent.current(ticket)) return
    if(!fromSearch)chatSearch.unselect()
    if (summaryTarget && "discussionId" in summaryTarget) prepareDiscussionOpen(teamId,summaryTarget.discussionId??null)
    setSummaryTeamOpen(summaryTarget?{teamId,ticket,advanced:Boolean(summaryTarget.runId)}:null)
    setActivePrivateTaskId(null)
    clearTeamWorkspaceState()
    setActiveTeamId(teamId)
    if (recordHistory) pushNavHistory('team', teamId)
    void loadTeamWorkspace(teamId,summaryTarget?.runId??null,true)
  }

  const handleAddProject = async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const added = await bridge.addProject()
      if (!added) return
      const res = await bridge.listProjects()
      setProjects(res.projects)
      window.dispatchEvent(new Event(projectsChanged))
    } catch (err) {
      setBannerError(errorText(err, 'Failed to add project folder'))
    }
  }

  const handleRenameProject = async (projectId: string, name: string) => {
    const bridge = window.ghostBot
    if (bridge) {
      try {
        await bridge.renameProject({ projectId, name })
        const res = await bridge.listProjects()
        setProjects(res.projects)
        window.dispatchEvent(new Event(projectsChanged))
      } catch (err) {
        setBannerError(errorText(err, 'Failed to rename project'))
      }
      return
    }
    setProjects((prev) => prev.map((p) => (p.projectId === projectId ? { ...p, name } : p)))
  }

  const handleRemoveProject = async (projectId: string) => {
    const bridge = window.ghostBot
    if (bridge) {
      try {
        if (!await bridge.removeProject(projectId)) return
        const [projRes, botsRes, teamsRes] = await Promise.all([
          bridge.listProjects(),
          bridge.listBots(),
          bridge.listTeams(),
        ])
        setProjects(projRes.projects)
        setBots(botsRes.bots.map(recordToWorkspaceBot))
        setTeams(teamsRes.teams)
        window.dispatchEvent(new Event(projectsChanged))
      } catch (err) {
        setBannerError(errorText(err, 'Failed to remove project'))
      }
      return
    }
    setProjects((prev) => prev.filter((p) => p.projectId !== projectId))
    setBots((prev) => prev.map((b) => (b.projectId === projectId ? { ...b, projectId: null } : b)))
    setTeams((prev) => prev.map((t) => (t.projectId === projectId ? { ...t, projectId: null } : t)))
  }

  /** A terminal beside the chat, without leaving it. */
  const showInPanel = (terminalId: string) => {
    pickCell(terminalId)
    window.dispatchEvent(new Event(panelTerminalEvent))
    if (prefs.rightCollapsed) updateAppearance({ rightCollapsed: false })
  }

  const handleOpenTerminalForContext = async (terminalId?: string) => {
    // A team chat is the context whenever a team is open, even if a bot was selected earlier.
    const origin: ChatOrigin | undefined = activeTeam
      ? { kind: 'team', id: activeTeam.id, sessionId: null, label: activeTeam.name }
      : activeBot
        ? {
            kind: 'bot', id: activeBot.id, sessionId: activeSessionId,
            label: [activeBot.name, activeBotSessions.find((session) => session.id === activeSessionId)?.title].filter(Boolean).join(': '),
          }
        : undefined
    const bridge = window.ghostBot
    let targetProjectId = (activeTeam ? activeTeam.projectId : activeBot?.projectId) ?? null
    if (bridge && !targetProjectId && !activeTeam && activeBot?.workspacePath) {
      // A bot with only a folder path: use the registered project whose path is exactly that folder.
      try {
        const listing = await retryInspection(() => bridge.listProjects(), new AbortController().signal)
        const matches = listing.projects.filter((project) => project.path === activeBot.workspacePath)
        if (matches.length === 1) targetProjectId = matches[0]!.projectId
      } catch { /* no match: switch screens as before */ }
    }
    if (bridge && targetProjectId) {
      try {
        await bridge.selectProject(targetProjectId)
        window.dispatchEvent(new TerminalProjectSelectedEvent(targetProjectId, terminalId))
        onOpenTerminal?.(origin)
      } catch {
        setBannerError('Could not open the linked project in Ghost Terminal. Check that it is still registered.')
      }
      return
    }
    onOpenTerminal?.(origin)
  }

  /** Back from Ghost Terminal: reopen the same bot/team and conversation, or stay in the ordinary chat if it is gone. */
  const restoreChatContext = async ({ origin }: ChatRestoreRequest) => {
    const intent = beginNavigation()
    if (origin.kind === 'team') {
      if (teams.some((team) => team.id === origin.id) && activeTeamId !== origin.id) handleSelectTeam(origin.id,true,false,intent)
      return
    }
    if (!bots.some((bot) => bot.id === origin.id)) return
    if (activeTeamId || activeBotId !== origin.id) handleSelectBot(origin.id,true,undefined,intent)
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const list = await listBotConversations(bridge, origin.id)
      if (!navigationIntent.current(intent)) return
      const sessionId = list.sessions.some((session) => session.id === origin.sessionId)
        ? origin.sessionId
        : (list.activeSessionId ?? list.sessions[0]?.id ?? null)
      setSessionsByBot((prev) => ({ ...prev, [origin.id]: list.sessions }))
      if (!sessionId || sessionId === activeSessionByBot[origin.id]) return
      if (!await navigationIntent.write(intent, () => bridge.setActiveSession({ agentId: origin.id, sessionId }))) return
      setActiveSessionByBot((prev) => ({ ...prev, [origin.id]: sessionId }))
      const msgRes = await bridge.listMessages({ sessionId, limit: 200 })
      setMessagesBySession((prev) => ({
        ...prev,
        [sessionId]: keepStreamed(prev[sessionId], msgRes.messages.map((m) => persistedToChatMessage(m, null))),
      }))
    } catch { /* the bot or conversation was removed: the ordinary chat view stays */ }
  }
  useEffect(() => {
    if (restoreRequest) void restoreChatContext(restoreRequest)
  }, [restoreRequest?.nonce])

  const handleCreateTeam = async (input: CreateTeamIpcInput) => {
    const bridge = window.ghostBot
    if (bridge) {
      const created = await bridge.createTeam(input)
      await refreshTeams()
      handleSelectTeam(created.id)
      return
    }
    const now = new Date().toISOString()
    const created: TeamRecordDto = {
      id: `mock-team-${Date.now()}`,
      name: input.name,
      description: input.description ?? '',
      ownerId: 'local-user',
      leadBotId: input.leadBotId,
      memberBotIds: input.memberBotIds,
      memorySharingPolicy: 'explicit-only',
      bounds: input.bounds ?? {
        maxDepth: 3,
        maxAttempts: 2,
        maxTokens: 0,
        maxDurationMs: 3600000,
        maxConcurrentTasks: 2,
        maxTasksPerRun: 12,
      },
      appearance: input.appearance,
      projectId: input.projectId ?? null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    }
    setTeams((prev) => [...prev, created])
    setActiveTeamId(created.id)
  }

  const handleEditTeam = async (input: UpdateTeamIpcInput) => {
    const bridge = window.ghostBot
    if (bridge) {
      const selection=renderedTeamIntent
      const updated = await bridge.updateTeam(input)
      await refreshTeams()
      if (teamRunIntent.current(selection) && selection.teamId===updated.id) void loadTeamWorkspace(updated.id,selection.runId,false,selection)
      return
    }
    setTeams((prev) =>
      prev.map((team) =>
        team.id === input.teamId
          ? {
              ...team,
              name: input.name ?? team.name,
              description: input.description ?? team.description,
              projectId: input.projectId === undefined ? team.projectId : input.projectId,
              leadBotId: input.leadBotId ?? team.leadBotId,
              memberBotIds: input.memberBotIds ?? team.memberBotIds,
              bounds: input.bounds ?? team.bounds,
              appearance: input.appearance ?? team.appearance,
              updatedAt: new Date().toISOString(),
            }
          : team,
      ),
    )
  }

  const handleArchiveTeam = async (teamId: string) => {
    const bridge = window.ghostBot
    if (bridge) {
      const archivedRecord = await bridge.archiveTeam(teamId)
      setArchivedTeam({ id: archivedRecord.id, name: archivedRecord.name })
      await refreshTeams()
      if (teamRunIntent.capture()?.teamId===teamId) {
        clearTeamWorkspaceState()
        setActiveTeamId(null)
      }
      return
    }
    setTeams((prev) => prev.filter((team) => team.id !== teamId))
    if (activeTeamId === teamId) {
      setActiveTeamId(null)
    }
  }

  const handlePreviewTeamPlan = async (goal: string, edited?: TeamPlan) => {
    const bridge = window.ghostBot
    if (!bridge || !activeTeam) return
    setTeamPlanPreviewError(null)
    const plan = edited ?? buildTeamPlan(activeTeam, goal)
    setTeamPlanDraft({ goal, plan })
    try {
      const preview = await bridge.previewTeamPlan({ teamId: activeTeam.id, plan })
      setTeamPlanPreview(preview)
    } catch (err) {
      setTeamPlanPreviewError(errorText(err, 'Could not preview the plan'))
    }
  }

  const handleStartTeamRun = async (goal: string) => {
    const bridge = window.ghostBot
    if (!bridge || !activeTeam || startingTeamRun) return false
    const selection=renderedTeamIntent
    setStartingTeamRun(true)
    setTeamRunError(null)
    try {
      const plan = teamPlanDraft?.goal === goal ? teamPlanDraft.plan : buildTeamPlan(activeTeam, goal)
      const started = await bridge.startTeamRun({
        teamId: activeTeam.id,
        goal,
        idempotencyKey: `ui-${activeTeam.id}-${Date.now()}`,
        plan,
        autoExecute: true,
      })
      const runObj =
        started.run && typeof started.run === 'object'
          ? (started.run as Record<string, unknown>)
          : started
      const runId = typeof runObj.id === 'string' ? runObj.id : null
      if (teamRunIntent.current(selection)) {
        setTeamPlanPreview(null)
        setTeamPlanDraft(null)
        await loadTeamWorkspace(activeTeam.id, runId,true)
      }
      return true
    } catch (err) {
      setTeamRunError(errorText(err, 'Failed to start the group run'))
      return false
    } finally {
      setStartingTeamRun(false)
    }
  }

  const handleCancelTeamRun = async (teamRunId: string) => {
    const bridge = window.ghostBot
    if (!bridge || !activeTeam || cancellingTeamRun) return
    const selection=renderedTeamIntent
    if (!teamRunIntent.matches(selection,activeTeam.id,teamRunId)) return
    setCancellingTeamRun(true)
    setTeamRunError(null)
    try {
      await bridge.cancelTeamRun(teamRunId)
      await loadTeamWorkspace(activeTeam.id, teamRunId,false,selection)
    } catch (err) {
      setTeamRunError(errorText(err, 'Failed to stop the group run'))
    } finally {
      setCancellingTeamRun(false)
    }
  }

  const handleResolveTeamApproval = async (
    runId: string,
    approvalId: string,
    decision: 'approved' | 'denied',
  ) => {
    const bridge = window.ghostBot
    if (!bridge || !activeTeam) return
    const selection=renderedTeamIntent
    const selectedRunId=activeTeamRunId
    if(!teamRunIntent.matches(selection,activeTeam.id,selectedRunId))return
    await bridge.resolveApproval({ runId, approvalId, decision })
    await loadTeamWorkspace(activeTeam.id, selectedRunId,false,selection)
  }

  const handleSelectBot = (id: string, recordHistory = true, pickedSession?: string, intent?: number) => {
    const ticket = intent ?? beginNavigation()
    if (!navigationIntent.current(ticket)) return
    clearTeamWorkspaceState()
    setActivePrivateTaskId(null)
    setActiveTeamId(null)
    setActiveBotId(id)
    if (recordHistory) pushNavHistory('bot', id)
    const bridge = window.ghostBot
    if (!bridge) return
    void (async () => {
      const knownSession=pickedSession ?? activeSessionByBot[id]
      if (!await navigationIntent.write(ticket, async()=>{
        await bridge.setActiveBot(id)
        if (intent===undefined && knownSession && navigationIntent.current(ticket)) await bridge.setActiveSession({agentId:id,sessionId:knownSession})
      })) return
      if (intent===undefined && knownSession) setActiveSessionByBot(prev=>({...prev,[id]:knownSession}))
      const sessionId = knownSession ?? (await bridge.listSessions({ agentId: id })).activeSessionId
      if (!sessionId || !navigationIntent.current(ticket)) return
      const { lastReadAt } = await bridge.markSessionRead(sessionId)
      if (!navigationIntent.current(ticket)) return
      setSessionsByBot((prev) => ({
        ...prev,
        [id]: (prev[id] ?? []).map((session) =>
          session.id === sessionId ? { ...session, unread: false, lastReadAt } : session,
        ),
      }))
    })().catch((err: unknown) => {
      if (navigationIntent.current(ticket)) setBannerError(errorText(err, 'Failed to open bot conversation'))
    })
  }

  const updateActiveBotInline = (patch: Partial<WorkspaceBot>) => {
    if (!activeBot) return
    const targetId = activeBot.id
    const bridge = window.ghostBot
    // Main asks before these; until it agrees, the old mode stays on screen and saved.
    const asks = Boolean(bridge) && (patch.permission === 'auto' || patch.permission === 'full-access')
    const apply = () => setBots((prev) => prev.map((b) => (b.id === targetId ? { ...b, ...patch } : b)))
    if (!asks) apply()
    if (bridge) {
      const ipcPatch: UpdateBotInput['patch'] = {}
      if (patch.runtimeId !== undefined) ipcPatch.runtimeId = patch.runtimeId
      if (patch.modelId !== undefined) ipcPatch.modelId = patch.modelId
      if (patch.workspacePath !== undefined) ipcPatch.workspacePath = patch.workspacePath
      if (typeof patch.effort === 'string' && patch.effort.trim()) {
        ipcPatch.effort = patch.effort.trim()
      }
      // Every mode is sent: Main asks before a command mode, and a refusal puts the old one back below.
      if (patch.permission !== undefined) ipcPatch.permission = patch.permission
      if (Object.keys(ipcPatch).length > 0) {
        const updatePromise = bridge.updateBot({ id: targetId, patch: ipcPatch })
          .then((updated) => {
            if (asks) apply()
            setBots((prev) =>
              prev.map((bot) =>
                bot.id === updated.id && (!bot.updatedAt || bot.updatedAt < updated.updatedAt)
                  ? { ...bot, updatedAt: updated.updatedAt }
                  : bot,
              ),
            )
          })
          .catch((err: unknown) => {
            if (patch.permission !== undefined) {
              setBots(prev => prev.map(bot => bot.id === targetId && bot.permission === patch.permission
                ? {
                    ...bot, permission: activeBot.permission,
                    ...(patch.runtimeId !== undefined && bot.runtimeId === patch.runtimeId ? { runtimeId: activeBot.runtimeId } : {}),
                    ...(patch.modelId !== undefined && bot.modelId === patch.modelId ? { modelId: activeBot.modelId } : {}),
                    ...(patch.effort !== undefined && bot.effort === patch.effort ? { effort: activeBot.effort } : {}),
                  }
                : bot))
            }
            setBannerError(errorText(err, 'Failed to save bot setting'))
          })
        pendingBotUpdateRef.current = updatePromise
        void updatePromise
      }
    }
  }

  const reconcileBotSessionForRuntime = (botId: string, nextRuntimeId: string) => {
    const botSessions = sessionsByBot[botId] ?? []
    const currentId = activeSessionByBot[botId]
    const current = currentId ? botSessions.find((s) => s.id === currentId) : null
    if (!current || current.runtimeId === nextRuntimeId) return
    const crossProviderChatRuntimes = new Set(['codex', 'claude-api', 'claude-plan', 'gemini-api', 'antigravity-acp'])
    // Keep the conversation across chat providers. Any other switch (e.g. from the offline demo) gets its own
    // conversation, because the daemon refuses to run a provider in another provider's session; the old one stays listed.
    if (crossProviderChatRuntimes.has(current.runtimeId) && crossProviderChatRuntimes.has(nextRuntimeId)) return
    const matching = botSessions.find((s) => s.runtimeId === nextRuntimeId)
    setActiveSessionByBot((prev) => {
      const next = { ...prev }
      if (matching) {
        next[botId] = matching.id
      } else {
        delete next[botId]
      }
      return next
    })
  }

  const handleInlineProviderChange = (runtimeId: string) => {
    if (!activeBot) return
    const nextEntry = resolveProviderEntry(runtimeId, isMockMode, runtimeSnapshot, providerCatalog)
    const nextModel = nextEntry.models.some((m) => m.id === activeBot.modelId)
      ? activeBot.modelId
      : (nextEntry.models[0]?.id ?? activeBot.modelId)
    const modelMeta = nextEntry.models.find((m) => m.id === nextModel) ?? nextEntry.models[0]
    const nextEfforts = modelMeta?.efforts ?? []
    const nextEffort =
      nextEfforts.length === 0
        ? activeBot.effort
        : nextEfforts.includes(activeBot.effort)
          ? activeBot.effort
          : (modelMeta?.defaultEffort ?? (nextEfforts.includes('medium') ? 'medium' : nextEfforts[0]))
    // Each provider keeps its own last choice; a mode it does not have falls back to reading.
    localStorage.setItem(`ghost-permission:${activeBot.id}:${activeBot.runtimeId}`, activeBot.permission)
    // Antigravity's edit mode checks the whole folder, so it is chosen there and never carried over from elsewhere.
    // A mode that runs commands is chosen for one provider and never follows to another.
    const carried = nextEntry.runtimeId === 'antigravity-acp' || activeBot.permission === 'auto' || activeBot.permission === 'full-access' ? 'read-only' : activeBot.permission
    const kept = (localStorage.getItem(`ghost-permission:${activeBot.id}:${nextEntry.runtimeId}`) ?? carried) as PermissionMode
    const nextPermission: PermissionMode = nextEntry.allowedPermissions.includes(kept) ? kept : (nextEntry.allowedPermissions[0] ?? 'read-only')
    reconcileBotSessionForRuntime(activeBot.id, runtimeId)
    setBannerError(null)
    updateActiveBotInline({
      runtimeId,
      modelId: nextModel,
      effort: nextEffort,
      permission: nextPermission,
    })
  }

  const handleCreateBot = async (input: CreateBotInput) => {
    const bridge = window.ghostBot
    if (bridge) {
      const created = await bridge.createBot(input)
      setBots((prev) => [...prev, recordToWorkspaceBot(created)])
      setActiveBotId(created.id)
      return
    }
    const localBot: WorkspaceBot = {
      id: `bot-${Date.now()}`,
      name: input.name,
      description: input.description,
      statusLabel: 'Ready',
      avatarStatus: 'idle',
      avatar: input.avatar,
      instructions: input.instructions,
      workspacePath: input.workspacePath,
      projectId: input.projectId ?? null,
      modelId: input.modelId,
      effort: input.effort,
      permission: input.permission,
    }
    setBots((prev) => [...prev, localBot])
    setActiveBotId(localBot.id)
  }

  const handleEditBot = async (input: UpdateBotInput) => {
    const bridge = window.ghostBot
    if (bridge) {
      const updated = await bridge.updateBot(input)
      setBots((prev) =>
        prev.map((b) => (b.id === updated.id ? { ...b, ...recordToWorkspaceBot(updated) } : b)),
      )
      reconcileBotSessionForRuntime(updated.id, updated.runtimeId)
      return
    }
    setBots((prev) =>
      prev.map((b) => (b.id === input.id ? { ...b, ...input.patch } : b)),
    )
    if (input.patch.runtimeId) {
      reconcileBotSessionForRuntime(input.id, input.patch.runtimeId)
    }
  }

  const handleDuplicateBot = async (id: string) => {
    const bridge = window.ghostBot
    if (bridge) {
      const copy = await bridge.duplicateBot(id)
      setBots((prev) => [...prev, recordToWorkspaceBot(copy)])
      setActiveBotId(copy.id)
      return
    }
    const src = bots.find((b) => b.id === id)
    if (!src) return
    const copy: WorkspaceBot = {
      ...src,
      id: `bot-${Date.now()}`,
      name: `${src.name.slice(0, 52)} (Copy)`,
    }
    setBots((prev) => [...prev, copy])
    setActiveBotId(copy.id)
  }

  const handleDeleteBot = async (id: string) => {
    if (streamingBotId === id) {
      handleStopStream()
    }
    const bridge = window.ghostBot
    if (bridge) {
      const res = await bridge.deleteBot(id)
      setHandoffLinks(prev=>prev.filter(link=>link.sourceBotId!==res.deletedId&&link.targetBotId!==res.deletedId))
      setBots((prev) => prev.filter((b) => b.id !== res.deletedId))
      void refreshTeams()
      setActiveBotId(res.activeBotId)
      setSessionsByBot((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      setSidebarOrg((prev) => ({
        ...prev,
        pinnedBotIds: prev.pinnedBotIds.filter((bid) => bid !== id),
        botOrder: prev.botOrder.filter((bid) => bid !== id),
      }))
      return
    }
    setBots((prev) => {
      const next = prev.filter((b) => b.id !== id)
      setActiveBotId((cur) => (cur === id ? (next[0]?.id ?? null) : cur))
      return next
    })
  }

  const handleImportSvg = async (rawSvg: string, label?: string) => {
    const bridge = window.ghostBot
    if (bridge) {
      return bridge.importAvatarSvg(rawSvg, label)
    }
    const res = sanitizeCustomSvg(rawSvg)
    if (!res.ok) throw new Error(res.reason)
    return { svgDataUrl: res.dataUrl, label }
  }

  const handlePickWorkspace = async (): Promise<string | null> => {
    const bridge = window.ghostBot
    if (!bridge) return null
    const res = await bridge.pickWorkspace()
    return res.canceled ? null : res.path
  }

  const handleReconnectRuntime = async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const snap = await bridge.reconnectRuntime()
      setRuntimeSnapshot(snap)
      if (activeSessionId) {
        const insp = await bridge.inspectSession(activeSessionId)
        setInspectionBySession((prev) => ({ ...prev, [activeSessionId]: insp }))
      }
    } catch (err) {
      setBannerError(errorText(err, 'Failed to reconnect runtime'))
    }
  }

  const [pendingRetryRunId, setPendingRetryRunId] = useState<string | null>(null)

  const handleRetryRun = async (runId: string, confirmSideEffects = false) => {
    const bridge = window.ghostBot
    if (!bridge || !activeBot || !activeSessionId || retryingRef.current) return
    // One press starts one retry: the buttons stay off until it has started or failed.
    retryingRef.current = true
    setRetrying(true)
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `retry-${Date.now()}`
      const started = await bridge.retryRun({
        runId,
        idempotencyKey,
        ...(confirmSideEffects ? { confirmSideEffects: true } : {}),
      })
      setPendingRetryRunId(null)
      runSeqCursorRef.current.set(started.run.id, 0)
      setActiveRunBySession((prev) => ({ ...prev, [activeSessionId]: started.run }))
      setInspectionBySession((prev) => ({ ...prev, [activeSessionId]: null }))
      await refreshSessionMessages(activeSessionId, started.run)
      startPollingRun(activeBot.id, activeSessionId, started.run, started.assistantMessageId)
    } catch (err) {
      setBannerError(errorText(err, 'Failed to retry run'))
    } finally {
      retryingRef.current = false
      setRetrying(false)
    }
  }

  const [handoffSource,setHandoffSource] = useState<{botId:string;sessionId:string;intent:number}|null>(null)
  const handoffBot = bots.find(b=>b.id===handoffSource?.botId)
  const handoffSession = handoffSource ? (sessionsByBot[handoffSource.botId]??[]).find(s=>s.id===handoffSource.sessionId) : undefined
  const receiveHandoff = async (recipientId:string,text:string,revalidateGit:()=>Promise<boolean>) => {
    const bridge=window.ghostBot,source=handoffSource
    if(!bridge||!source||!botsRef.current.some(b=>b.id===recipientId)||recipientId===source.botId)throw new Error('Chat unavailable')
    const current=()=>navigationIntent.current(source.intent)&&activeBotIdRef.current===source.botId&&activeSessionIdRef.current===source.sessionId&&!activeTeamIdRef.current&&!activePrivateTaskIdRef.current
    const validateSource=async()=>{
      const {session}=await bridge.listMessages({sessionId:source.sessionId,limit:1,searchVisibleOnly:true})
      return session.id===source.sessionId&&session.agentId===source.botId&&!session.archivedAt
    }
    return acceptHandoffDraft({current,recipientId,validateSource,create:()=>bridge.createSession({agentId:recipientId,title:'Handoff',reuseEmpty:false,activate:false}),
    validateBeforeStore:async created=>{
      const [{session:target},sourceValid,gitValid]=await Promise.all([
        bridge.listMessages({sessionId:created.id,limit:1,searchVisibleOnly:true}),validateSource(),revalidateGit()])
      return sourceValid&&gitValid&&target.id===created.id&&target.agentId===recipientId&&!target.archivedAt
    },onInvalidated:created=>{
      setSessionsByBot(prev=>({...prev,[recipientId]:[created,...(prev[recipientId]??[]).filter(s=>s.id!==created.id)]}))
      // Keep the edited card open; the dialog reports the inactive empty conversation and blocks a duplicate submit.
    },store:created=>{
      setSessionsByBot(prev=>({...prev,[recipientId]:[created,...(prev[recipientId]??[]).filter(s=>s.id!==created.id)]}))
      setMessagesBySession(prev=>({...prev,[created.id]:[]}))
      setDrafts(prev=>({...prev,[draftKeyFor(recipientId,created.id)]:text}))
      setHandoffLinks(prev=>addHandoffLink(prev,{sourceBotId:source.botId,sourceSessionId:source.sessionId,targetBotId:recipientId,targetSessionId:created.id}))
    },open:async created=>{
      const ticket=beginNavigation()
      // The recipient draft already exists. Failed or superseded preference writes must not invite a duplicate.
      try {
        if (!await navigationIntent.write(ticket,async()=>{
          await bridge.setActiveSession({agentId:recipientId,sessionId:created.id})
          if(navigationIntent.current(ticket))await bridge.setActiveBot(recipientId)
        }))return
        setActiveSessionByBot(prev=>({...prev,[recipientId]:created.id}))
        clearTeamWorkspaceState();setActivePrivateTaskId(null);setActiveTeamId(null);setActiveBotId(recipientId)
        pushNavHistory('bot',recipientId);setComposerFocus(v=>v+1)
      } catch { if(navigationIntent.current(ticket))setBannerError('Handoff draft saved. Open the recipient chat to continue.') }
    }})
  }
  const [visibleHandoffLinks,setVisibleHandoffLinks]=useState<HandoffLink[]>([])
  useEffect(()=>{
    let current=true
    setVisibleHandoffLinks([])
    const bridge=window.ghostBot
    if(!bridge||!activeBotId||!activeSessionId||activeTeamId||activePrivateTaskId||chatSearch.active)return
    const candidates=handoffLinks.filter(link=>link.sourceBotId===activeBotId&&link.sourceSessionId===activeSessionId&&bots.some(bot=>bot.id===link.targetBotId))
    if(!candidates.length)return
    void Promise.all(candidates.map(async link=>{
      try{
        const [{session:source},{session:target}]=await Promise.all([
          bridge.listMessages({sessionId:link.sourceSessionId,limit:1,searchVisibleOnly:true}),
          bridge.listMessages({sessionId:link.targetSessionId,limit:1,searchVisibleOnly:true})])
        return source.id===link.sourceSessionId&&source.agentId===link.sourceBotId&&!source.archivedAt&&
          target.id===link.targetSessionId&&target.agentId===link.targetBotId&&!target.archivedAt?link:null
      }catch{return null}
    })).then(results=>{if(current)setVisibleHandoffLinks(results.filter((link):link is HandoffLink=>link!==null))})
    return()=>{current=false}
  },[handoffLinks,activeBotId,activeSessionId,activeTeamId,activePrivateTaskId,chatSearch.active,bots,sessionsByBot])
  const openHandoffLink=async(link:HandoffLink)=>{
    const bridge=window.ghostBot
    if(!bridge)return
    const intent=beginNavigation()
    try{
      const [{session:source},{session:target}]=await Promise.all([
        bridge.listMessages({sessionId:link.sourceSessionId,limit:1,searchVisibleOnly:true}),
        bridge.listMessages({sessionId:link.targetSessionId,limit:1,searchVisibleOnly:true})])
      if(!navigationIntent.current(intent))return
      if(source.id!==link.sourceSessionId||source.agentId!==link.sourceBotId||source.archivedAt||
        target.id!==link.targetSessionId||target.agentId!==link.targetBotId||target.archivedAt)throw Error('Chat unavailable')
      if(!await handleSelectSession(target.id,target.agentId,intent,true)||!navigationIntent.current(intent))return
      handleSelectBot(target.agentId,true,target.id,intent)
    }catch{if(navigationIntent.current(intent))setBannerError('Handoff conversation is no longer available.')}
  }
  const generateHandoff = async (signal:AbortSignal):Promise<Handoff> => {
    const bridge=window.ghostBot,source=handoffSource
    if(!bridge||!source||signal.aborted||!navigationIntent.current(source.intent))throw new Error('Unavailable')
    const bot=botsRef.current.find(b=>b.id===source.botId)
    const session=sessionsByBotRef.current[source.botId]?.find(s=>s.id===source.sessionId)
    // Never implicitly change provider, permissions or session. Only a source already read-only may write the draft.
    if(!bot||bot.permission!=='read-only'||!['mock','mock-offline'].includes(bot.runtimeId??'')||!session||session.runtimeId!==bot.runtimeId||session.activeRunId)throw new Error('Unavailable')
    const visible=await bridge.listMessages({sessionId:source.sessionId,limit:1,searchVisibleOnly:true})
    if(signal.aborted||!navigationIntent.current(source.intent)||visible.session.id!==source.sessionId||visible.session.agentId!==source.botId||visible.session.archivedAt||visible.session.activeRunId)throw new Error('Unavailable')
    const prompt='Prepare a handoff from this discussion. Reply only with a JSON object of strings: goal, done, blocked. Do not include secrets, file names, paths or credentials. Do not use tools or alter files.'
    const {run:started}=await bridge.startRun({sessionId:source.sessionId,idempotencyKey:crypto.randomUUID(),text:prompt,handoffSource:{botId:bot.id,runtimeId:session.runtimeId}})
    let run=started
    const cancel=()=>{void bridge.cancelRun(started.id).catch(()=>{})}
    signal.addEventListener('abort',cancel,{once:true})
    try {
      if(signal.aborted){cancel();throw new Error('Cancelled')}
      for(let i=0;i<120&&!TERMINAL_RUN_STATUSES.has(run.status);i++){
        if(signal.aborted)throw new Error('Cancelled')
        await new Promise(resolve=>setTimeout(resolve,500))
        run=await bridge.getRun(run.id)
      }
      if(run.status!=='completed'){cancel();throw new Error('Not completed')}
      let output='',seq=0
      for(let i=0;i<10;i++){
        const page=await bridge.getRunEvents({runId:run.id,afterSeq:seq,limit:200})
        for(const event of page.events)if(event.type==='message.delta'&&typeof event.payload.delta==='string')output+=event.payload.delta
        if(output.length>20000)throw new Error('Too long')
        if(!page.hasMore)break
        seq=page.lastSeq
      }
      const result:unknown=JSON.parse(output)
      if(!result||typeof result!=='object'||!('goal' in result)||!('done' in result)||!('blocked' in result)||
        typeof result.goal!=='string'||typeof result.done!=='string'||typeof result.blocked!=='string')throw new Error('Invalid draft')
      await reloadSessions(source.botId)
      return {goal:result.goal,done:result.done,blocked:result.blocked}
    }finally{signal.removeEventListener('abort',cancel)}
  }

  const handleNewChat = async () => {
    const ticket=beginNavigation()
    const bridge = window.ghostBot
    if (!activeBot) return
    if (!bridge) {
      setMessagesByBot((prev) => ({ ...prev, [activeBot.id]: [] }))
      return
    }
    try {
      // The daemon gives back the conversation without messages, if there is one, so this may already be in the list.
      let created: Awaited<ReturnType<typeof bridge.createSession>> | undefined
      const accepted=await navigationIntent.write(ticket, async()=>{created=await bridge.createSession({ agentId: activeBot.id, title: 'New conversation', reuseEmpty: true })})
      if (!created) return
      const session=created
      setSessionsByBot((prev) => ({
        ...prev,
        [activeBot.id]: [session, ...(prev[activeBot.id] ?? []).filter((s) => s.id !== session.id)],
      }))
      if (!accepted) return
      setActiveSessionByBot((prev) => ({ ...prev, [activeBot.id]: session.id }))
      setMessagesBySession((prev) => ({ ...prev, [session.id]: prev[session.id] ?? [] }))
      setComposerFocus((value) => value + 1)
    } catch (err) {
      setBannerError(errorText(err, 'Failed to create conversation'))
    }
  }

  const handleCompactSession = async () => {
    if (!activeBot) return
    const msgs = activeMessages
    if (msgs.length === 0) {
      setBannerError('Nothing to compact yet: this conversation has no messages.')
      return
    }
    const bridge = window.ghostBot
    if (!bridge) {
      const summarySnippet = msgs
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'User' : activeBot.name}: ${m.text.slice(0, 140)}`)
        .join('\n')
      setMessagesByBot((prev) => ({
        ...prev,
        [activeBot.id]: [
          {
            id: `compact-${Date.now()}`,
            role: 'assistant',
            text: `Compacted ${msgs.length} messages:\n\n${summarySnippet}`,
            timestamp: formatMessageTime(new Date().toISOString()),
          },
        ],
      }))
      return
    }
    // The model writes the summary as an ordinary reply here; the old conversation stays if anything fails.
    const botId = activeBot.id
    const sessionId = activeSessionId
    if (!sessionId || activeSessionIsStreaming || compactingRef.current) return
    compactingRef.current = true
    try {
      // Claude compacts its own saved session, and the conversation stays where it is.
      const session = (sessionsByBotRef.current[botId] ?? []).find((s) => s.id === sessionId)
      if (session?.runtimeId === 'claude-plan' && activeBot.runtimeId === 'claude-plan') {
        await dispatchBridgePrompt(botId, sessionId, '/compact', false)
        return
      }
      const started = await dispatchBridgePrompt(botId, sessionId, COMPACT_PROMPT, false)
      if (!started) return
      if (started.run.sessionId !== sessionId) {
        setBannerError('This conversation belongs to another provider, so its model cannot summarize it.')
        return
      }
      let run = started.run
      while (!TERMINAL_RUN_STATUSES.has(run.status)) {
        await new Promise((done) => window.setTimeout(done, 500))
        run = await bridge.getRun(run.id)
      }
      let summary = ''
      let afterSeq = 0
      for (let more = run.status === 'completed'; more;) {
        const page = await bridge.getRunEvents({ runId: run.id, afterSeq, limit: 200 })
        for (const event of page.events) {
          if (event.type === 'message.delta' && typeof event.payload.delta === 'string') summary += event.payload.delta
        }
        afterSeq = page.lastSeq
        more = page.hasMore && page.events.length > 0
      }
      if (!summary.trim()) {
        setBannerError('No summary was written, so the conversation was not compacted.')
        return
      }
      const created = await bridge.createSession({
        agentId: botId,
        title: `Compacted · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      })
      setSessionsByBot((prev) => ({ ...prev, [botId]: [created, ...(prev[botId] ?? [])] }))
      setMessagesBySession((prev) => ({ ...prev, [created.id]: [] }))
      const text = `Summary of the previous conversation:\n${summary.trim()}\n\n`.slice(0, 32_000)
      setDrafts((previous) => ({ ...previous, [draftKeyFor(botId, created.id)]: text }))
      // Someone who has since opened another conversation is not pulled away from it.
      if (activeSessionIdRef.current === sessionId) setActiveSessionByBot((prev) => ({ ...prev, [botId]: created.id }))
    } catch (err) {
      setBannerError(errorText(err, 'Failed to compact session'))
    } finally {
      compactingRef.current = false
    }
  }

  const handleSelectSession = async (sessionId: string, agentId = activeBot?.id, intent?:number, summaryVisibleOnly=false) => {
    const ticket = intent ?? beginNavigation()
    const bridge = window.ghostBot
    if (!agentId || !bridge) return false
    try {
      const msgRes = await bridge.listMessages({ sessionId, limit: 200, ...(summaryVisibleOnly?{searchVisibleOnly:true}:{}) })
      if (!navigationIntent.current(ticket)) return false
      if (msgRes.session.id!==sessionId || msgRes.session.agentId!==agentId || msgRes.session.archivedAt) throw Error('Chat unavailable')
      const activeRun = msgRes.session.activeRunId ? await bridge.getRun(msgRes.session.activeRunId) : null
      if (!navigationIntent.current(ticket)) return false
      if (!await navigationIntent.write(ticket, () => bridge.setActiveSession({agentId,sessionId}))) return false
      setActiveRunBySession(prev=>({...prev,[sessionId]:activeRun}))
      setActiveSessionByBot((prev) => ({ ...prev, [agentId]: sessionId }))
      setSessionsByBot((prev) => ({
        ...prev,
        [agentId]: (prev[agentId] ?? []).map((s) =>
          s.id === sessionId ? { ...s, unread: false } : s,
        ),
      }))
      setMessagesBySession((prev) => ({
        ...prev,
        [sessionId]: keepStreamed(prev[sessionId], msgRes.messages.map((m) => persistedToChatMessage(m, activeRun))),
      }))
      if (activeRun && !TERMINAL_RUN_STATUSES.has(activeRun.status)) {
        startPollingRun(agentId, sessionId, activeRun)
      }
      return true
    } catch (err) {
      if (navigationIntent.current(ticket)) setBannerError(errorText(err, 'Failed to switch conversation'))
      return false
    }
  }

  // Load the persisted target, not the last page or a workspace inferred from its title.
  // A newer query/selection invalidates all pending reads before they can change the view.
  useEffect(() => {
    const bridge=window.ghostBot
    if (!bridge || !picked) return
    let current=true
    const row=picked.row, ticket=picked.ticket, intent=picked.intent
    const isCurrent = () => current && navigationIntent.current(intent)
    void (async () => {
      if (row.kind==='personal' && row.sessionId && row.agentId) {
        const page=await bridge.listMessages({sessionId:row.sessionId,limit:80,searchVisibleOnly:true,...(isMessageHit(row)?{aroundMessageId:row.messageId}:{})})
        if (!isCurrent()) return
        if (page.session.agentId!==row.agentId || page.session.id!==row.sessionId) throw Error('Unavailable')
        if (page.session.archivedAt) {
          setSearchWindow({ticket,archive:page.messages.map(m=>({id:m.id,reply:null,user:m.role==='user',text:m.text,time:m.createdAt}))})
        } else {
          const sessionId=row.sessionId, agentId=row.agentId
          const activeRun=page.session.activeRunId ? await bridge.getRun(page.session.activeRunId) : null
          if(!isCurrent())return
          // Serialize search-originated session changes so a slow prior IPC cannot win.
          if (!isCurrent() || !await navigationIntent.write(intent, () => bridge.setActiveSession({agentId,sessionId}))) return
          if (!isCurrent()) return
          handleSelectBot(agentId,true,sessionId,intent)
          setActiveSessionByBot(prev=>({...prev,[agentId]:sessionId}))
          setActiveRunBySession(prev=>({...prev,[sessionId]:activeRun}))
          setSearchWindow({ticket,messages:page.messages.map(m=>persistedToChatMessage(m,activeRun))})
          void refreshSessionMessages(sessionId,activeRun).catch(()=>{})
          if(activeRun && !TERMINAL_RUN_STATUSES.has(activeRun.status))startPollingRun(agentId,sessionId,activeRun)
        }
        return
      }
      if (!row.teamId) throw Error('Unavailable')
      const teamId=row.teamId
      if(row.archived || row.kind==='group-run') {
        let archive: HistoryRow[]
        if(isMessageHit(row) && row.kind==='group-run' && row.teamRunId) {
          const page=await bridge.listTeamMessages({teamId,teamRunId:row.teamRunId,searchAnchorMessageId:row.messageId,limit:64})
          archive=page.messages.map(m=>({id:String(m.id),reply:null,user:m.senderType==='user',text:String(m.content??''),time:String(m.createdAt)}))
        } else {
          const page=await bridge.listTeamDiscussion({teamId,...(isMessageHit(row)?{discussionId:row.discussionId??undefined,beforeSeq:row.seq+4}:{})})
          archive=page.turns.flatMap(t=>[{id:t.id,reply:null as number|null,user:true,text:t.text,time:t.createdAt},
            ...t.replies.map((r,i)=>({id:t.id,reply:i,user:false,text:r.text,time:t.createdAt}))])
        }
        if(isMessageHit(row) && !archive.some(r=>r.id===row.messageId && r.reply===row.replyIndex)) throw Error('Unavailable')
        if(isCurrent())setSearchWindow({ticket,archive})
        return
      }
      if (isMessageHit(row) && row.kind==='group') {
        // Resolve the precise discussion/turn before exposing its live view.
        const page=await bridge.listTeamDiscussion({teamId,discussionId:row.discussionId??undefined,beforeSeq:row.seq+4})
        const turn=page.turns.find(t=>t.id===row.messageId)
        if(!turn || (row.replyIndex!==null && !turn.replies[row.replyIndex]))throw Error('Unavailable')
      }
      if (!isCurrent()) return
      handleSelectTeam(teamId,true,true,intent)
      setSearchWindow({ticket})
    })().catch(()=>{if(isCurrent())chatSearch.setOpenError('This chat is no longer available.')})
    return ()=>{current=false}
  },[picked])

  const daily = useDailySummary(hasBridge && botsLoaded ? window.ghostBot : undefined)
  const [summaryHost,setSummaryHost] = useState<{bot:string;session:string|null;day:string}|null>(null)
  const summaryDay = daily.state.kind==='ready' ? daily.state.summary.displayDay : ''
  useEffect(()=>{
    if (summaryDay && activeBot && !activeTeamId && !activePrivateTaskId) {
      setSummaryHost(prev=>prev?.day===summaryDay ? prev : {bot:activeBot.id,session:activeSessionId,day:summaryDay})
    }
  },[summaryDay,activeBot?.id,activeSessionId,activeTeamId,activePrivateTaskId])
  const openSummaryTarget = async (row:DailySummaryRow, draftOnly:boolean) => {
    const bridge=window.ghostBot
    if (!bridge) return
    const target=row.target
    const intent=beginNavigation()
    if (target.kind==='groupRun') {
      const {summary}=await bridge.getDailySummary()
      if (!navigationIntent.current(intent)) return
      if (!summary?.rows.some(r=>r.target.kind==='groupRun'&&r.target.teamId===target.teamId&&r.target.teamRunId===target.teamRunId&&r.target.agentId===target.agentId))throw new Error('Group run unavailable')
      handleSelectTeam(target.teamId,true,false,intent,{runId:target.teamRunId})
      return
    }
    if (target.kind==='session') {
      if (!bots.some(b=>b.id===target.agentId)) throw new Error('Chat unavailable')
      const opened=await handleSelectSession(target.sessionId,target.agentId,intent,true)
      if (!navigationIntent.current(intent)) return
      if (!opened) throw new Error('Chat unavailable')
      if (activeBot?.id!==target.agentId || activePrivateTaskId || activeTeamId) handleSelectBot(target.agentId,true,target.sessionId,intent)
      if (draftOnly) {
        const key=draftKeyFor(target.agentId,target.sessionId)
        const text=continuationDraft(row)
        setDrafts(prev=>({...prev,[key]:appendDraft(prev[key]??'',text)}))
        setComposerFocus(v=>v+1)
      }
      return
    }
    if (target.kind==='discussion') {
      if (!teams.some(t=>t.id===target.teamId)) throw new Error('Group unavailable')
      handleSelectTeam(target.teamId,true,false,intent,{discussionId:target.discussionId})
      return
    }
    const list=await bridge.listPrivateTaskChats({teamId:target.teamId})
    if (!navigationIntent.current(intent)) return
    const task=list.tasks.find(t=>t.teamRunId===target.teamRunId && t.taskId===target.taskId &&
      t.teamId===target.teamId && t.sessionId===target.sessionId && t.assignedBotId===target.agentId)
    if (!task) throw new Error('Task unavailable')
    setPrivateTasks(prev=>[task,...prev.filter(t=>t.teamRunId!==task.teamRunId)])
    clearTeamWorkspaceState();setActiveTeamId(null);setActivePrivateTaskId(task.teamRunId)
  }

  const handleRenameSession = async (sessionId: string, title: string) => {
    const bridge = window.ghostBot
    if (!activeBot || !bridge) return
    try {
      const updated = await bridge.renameSession({ sessionId, title })
      setSessionsByBot((prev) => ({
        ...prev,
        [activeBot.id]: (prev[activeBot.id] ?? []).map((s) =>
          s.id === updated.id ? { ...s, ...updated } : s,
        ),
      }))
    } catch (err) {
      setBannerError(errorText(err, 'Failed to rename conversation'))
    }
  }

  const [archived, setArchived] = useState<{ botId: string; sessionId: string } | null>(null)
  // "Moved to Archived" with Undo stays a few seconds, then goes by itself.
  useEffect(() => {
    if (!archived) return
    const timer = window.setTimeout(() => setArchived((current) => current === archived ? null : current), 8000)
    return () => window.clearTimeout(timer)
  }, [archived])
  const [archivedByBot, setArchivedByBot] = useState<Record<string, SessionRecord[]>>({})
  const [archivedRequest, setArchivedRequest] = useState(false)
  const loadArchived = async (botId: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const { sessions } = await listBotConversations(bridge, botId, true)
      setArchivedByBot((prev) => ({ ...prev, [botId]: sessions }))
    } catch (err) {
      setBannerError(errorText(err, 'Failed to load archived chats'))
    }
  }
  const reloadSessions = async (botId: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    // A failed refresh keeps the list as it is.
    const list = await listBotConversations(bridge, botId).catch(() => null)
    if (list) setSessionsByBot((prev) => ({ ...prev, [botId]: list.sessions }))
  }
  const viewArchived = () => {
    if (!archived) return
    if (activeTeamId || activePrivateTaskId || activeBotId !== archived.botId) handleSelectBot(archived.botId)
    setArchivedRequest(true)
    setArchived(null)
  }
  const undoArchive = async () => {
    const bridge = window.ghostBot
    if (!bridge || !archived) return
    try {
      await bridge.unarchiveSession(archived.sessionId)
      const listRes = await listBotConversations(bridge, archived.botId)
      setSessionsByBot((prev) => ({ ...prev, [archived.botId]: listRes.sessions }))
      if (archived.botId === activeBot?.id) await handleSelectSession(archived.sessionId)
      setArchived(null)
      await loadArchived(archived.botId)
    } catch (err) {
      setBannerError(errorText(err, 'Failed to restore conversation'))
    }
  }

  const handleRestoreSession = async (sessionId: string) => {
    const bridge = window.ghostBot
    if (!activeBot || !bridge) return
    const botId = activeBot.id
    try {
      await bridge.unarchiveSession(sessionId)
      setArchived((prev) => (prev?.sessionId === sessionId ? null : prev))
      const list = await listBotConversations(bridge, botId)
      setSessionsByBot((prev) => ({ ...prev, [botId]: list.sessions }))
      await loadArchived(botId)
    } catch (err) {
      setBannerError(errorText(err, 'Failed to restore conversation'))
    }
  }

  /** After a conversation left the list: the one on screen stays, otherwise the most recent, otherwise an empty one. */
  const showWhatIsLeft = async (bridge: GhostBotBridge, botId: string, goneId: string) => {
    const { sessions: left, activeSessionId: next } = await listBotConversations(bridge, botId)
    const sessions = left.length ? left : [await bridge.createSession({ agentId: botId, title: 'New conversation', reuseEmpty: true })]
    setSessionsByBot((prev) => ({ ...prev, [botId]: sessions }))
    if (activeSessionByBot[botId] === goneId) await handleSelectSession(next ?? sessions[0]!.id)
  }

  const handleArchiveSession = async (sessionId: string) => {
    const bridge = window.ghostBot
    if (!activeBot || !bridge) return
    const botId = activeBot.id
    try {
      await bridge.archiveSession(sessionId)
      setArchived({ botId, sessionId })
      await showWhatIsLeft(bridge, botId, sessionId)
      await loadArchived(botId)
    } catch (err) {
      setBannerError(errorText(err, 'Failed to archive conversation'))
    }
  }

  /** Nothing of a deleted conversation stays behind. Back and Forward hold bots and groups, not conversations. */
  const forgetSessions = (ids: string[]) => {
    const keep = <T,>(all: Record<string, T>) =>
      Object.fromEntries(Object.entries(all).filter(([key]) => !ids.includes(key.replace(/^session:/, ''))))
    setMessagesBySession(keep)
    setActiveRunBySession(keep)
    setInspectionBySession(keep)
    setDrafts(keep)
    setHandoffLinks(prev=>prev.filter(link=>!ids.includes(link.sourceSessionId)&&!ids.includes(link.targetSessionId)))
    setNavHistory((prev) => ids.reduce(forgetSession, prev))
    setFilesByKey(keep)
    updateQueuedPrompts(keep)
    setSessionStats((prev) => {
      const next = keep(prev)
      saveSessionStats(next)
      return next
    })
    ids.forEach((id) => sendAfterStopRef.current.delete(id))
    setArchived((prev) => (prev && ids.includes(prev.sessionId) ? null : prev))
  }

  // A refusal goes to the dialog that asked; trouble afterwards is shown above the chat, because the chat is gone.
  const handleDeleteSession = async (sessionId: string) => {
    const bridge = window.ghostBot
    if (!activeBot || !bridge) return
    const botId = activeBot.id
    await bridge.deleteSession(sessionId)
    try {
      await showWhatIsLeft(bridge, botId, sessionId)
      await loadArchived(botId)
    } catch (err) {
      setBannerError(errorText(err, 'Failed to load sessions'))
    }
    forgetSessions([sessionId])
  }

  const handleDeleteArchived = async () => {
    const bridge = window.ghostBot
    if (!activeBot || !bridge) return
    const { deletedIds } = await bridge.deleteArchivedSessions(activeBot.id)
    forgetSessions(deletedIds)
    await loadArchived(activeBot.id)
  }

  /** New chat with any bot: the one on screen gets it here, another one when it opens. */
  const newChatWith = async (botId: string) => {
    if (botId === activeBot?.id) {
      if (activeTeamId || activePrivateTaskId) handleSelectBot(botId)
      await handleNewChat()
      return
    }
    const ticket=beginNavigation()
    freshStartRef.current = {bot:botId,ticket}
    handleSelectBot(botId,true,undefined,ticket)
    setComposerFocus((value) => value + 1)
  }

  const archiveSource: ArchivedSource = {
    chats: async (botIds) => {
      const bridge = window.ghostBot
      if (!bridge) return []
      const lists = await Promise.all(botIds.map((id) => listBotConversations(bridge, id, true)))
      return lists.flatMap((list) => list.sessions).sort((a, b) => (b.archivedAt ?? b.updatedAt).localeCompare(a.archivedAt ?? a.updatedAt))
    },
    groups: loadArchivedTeams,
    restoreChat: async (session) => {
      await window.ghostBot?.unarchiveSession(session.id)
      setArchived((prev) => (prev?.sessionId === session.id ? null : prev))
      await reloadSessions(session.agentId)
    },
    restoreGroup: handleRestoreTeam,
  }
  const deleteFromArchive = async (what: ArchivedDelete) => {
    const bridge = window.ghostBot
    if (!bridge) return
    if (what.kind === 'group') return handleDeleteTeam(what.team.id)
    if (what.kind === 'chat') {
      await bridge.deleteSession(what.session.id)
      forgetSessions([what.session.id])
      return
    }
    for (const botId of new Set(what.sessions.map((session) => session.agentId))) {
      forgetSessions((await bridge.deleteArchivedSessions(botId)).deletedIds)
    }
  }

  const handleMarkSessionRead = async (sessionId: string) => {
    const bridge = window.ghostBot
    if (!activeBot || !bridge) return
    try {
      const res = await bridge.markSessionRead(sessionId)
      setSessionsByBot((prev) => ({
        ...prev,
        [activeBot.id]: (prev[activeBot.id] ?? []).map((s) =>
          s.id === sessionId ? { ...s, unread: false, lastReadAt: res.lastReadAt } : s,
        ),
      }))
    } catch (err) {
      setBannerError(errorText(err, 'Failed to mark conversation as read'))
    }
  }

  const persistSidebarOrganization = async (next: SidebarOrganization) => {
    setSidebarOrg(next)
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const saved = await bridge.updateSidebarOrganization(next)
      setSidebarOrg(saved)
    } catch (err) {
      setBannerError(errorText(err, 'Failed to save sidebar order'))
    }
  }

  const handleTogglePinBot = (botId: string) => {
    const isPinned = sidebarOrg.pinnedBotIds.includes(botId)
    const pinnedBotIds = isPinned
      ? sidebarOrg.pinnedBotIds.filter((id) => id !== botId)
      : [botId, ...sidebarOrg.pinnedBotIds.filter((id) => id !== botId)]
    void persistSidebarOrganization({ ...sidebarOrg, pinnedBotIds })
  }

  const handleMoveBot = (botId: string, direction: 'up' | 'down') => {
    const ordered = orderSidebarItems(bots, sidebarOrg.pinnedBotIds, sidebarOrg.botOrder).map(
      (b) => b.id,
    )
    const idx = ordered.indexOf(botId)
    if (idx < 0) return
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= ordered.length) return
    const pinnedSet = new Set(sidebarOrg.pinnedBotIds)
    if (pinnedSet.has(ordered[idx]) !== pinnedSet.has(ordered[targetIdx])) return
    const nextOrder = [...ordered]
    ;[nextOrder[idx], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[idx]]
    const nextPinnedOrder = nextOrder.filter((id) => pinnedSet.has(id))
    void persistSidebarOrganization({
      ...sidebarOrg,
      pinnedBotIds: nextPinnedOrder,
      botOrder: nextOrder,
    })
  }

  const handleTogglePinTeam = (teamId: string) => {
    const isPinned = sidebarOrg.pinnedTeamIds.includes(teamId)
    const pinnedTeamIds = isPinned
      ? sidebarOrg.pinnedTeamIds.filter((id) => id !== teamId)
      : [teamId, ...sidebarOrg.pinnedTeamIds.filter((id) => id !== teamId)]
    void persistSidebarOrganization({ ...sidebarOrg, pinnedTeamIds })
  }

  const handleMoveTeam = (teamId: string, direction: 'up' | 'down') => {
    const ordered = orderSidebarItems(teams, sidebarOrg.pinnedTeamIds, sidebarOrg.teamOrder).map(
      (t) => t.id,
    )
    const idx = ordered.indexOf(teamId)
    if (idx < 0) return
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= ordered.length) return
    const pinnedSet = new Set(sidebarOrg.pinnedTeamIds)
    if (pinnedSet.has(ordered[idx]) !== pinnedSet.has(ordered[targetIdx])) return
    const nextOrder = [...ordered]
    ;[nextOrder[idx], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[idx]]
    const nextPinnedOrder = nextOrder.filter((id) => pinnedSet.has(id))
    void persistSidebarOrganization({
      ...sidebarOrg,
      pinnedTeamIds: nextPinnedOrder,
      teamOrder: nextOrder,
    })
  }

  const refreshRef = useRef(handleRefreshRuntime)
  // An agent installed or signed in from the panel: the model picker offers it without a restart.
  useEffect(() => {
    const refresh = () => void refreshRef.current().catch(() => undefined)
    window.addEventListener(agentsChanged, refresh)
    return () => window.removeEventListener(agentsChanged, refresh)
  }, [])
  refreshRef.current = handleRefreshRuntime
  useEffect(() => {
    if (!window.ghostBot) return
    let last = Date.now()
    const onFocus = () => {
      // Checking starts the provider programs, so not on every click back.
      if (Date.now() - last < 30_000) return
      last = Date.now()
      void refreshRef.current().catch(() => undefined)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  /** Stops one chat's reply and waits (up to 10 s) until the daemon says it has stopped. */
  const stopRunAndWait = async (runId: string) => {
    const bridge = window.ghostBot
    if (!bridge) return
    await bridge.cancelRun(runId)
    for (let i = 0; i < 20; i += 1) {
      const run = await bridge.getRun(runId)
      if (TERMINAL_RUN_STATUSES.has(run.status)) return
      await new Promise((done) => window.setTimeout(done, 500))
    }
  }

  const handleStopStream = () => {
    const bridge = window.ghostBot
    if (bridge && activeSessionRun && !TERMINAL_RUN_STATUSES.has(activeSessionRun.status)) {
      const stopped = activeSessionRun
      setActiveRunBySession((prev) => ({ ...prev, [stopped.sessionId]: { ...stopped, status: 'cancelling' } }))
      void bridge.cancelRun(stopped.id).catch((err: unknown) => {
        sendAfterStopRef.current.delete(stopped.sessionId)
        setBannerError(errorText(err, 'Failed to cancel run'))
      })
      return
    }

    if (streamTimerRef.current !== null) {
      window.clearInterval(streamTimerRef.current)
      streamTimerRef.current = null
    }
    const targetId = streamingBotId
    setStreamingBotId(null)
    if (!targetId) return
    setMessagesByBot((prev) => ({
      ...prev,
      [targetId]: (prev[targetId] ?? []).map((m) =>
        m.role === 'assistant' && m.streaming
          ? { ...m, streaming: false, text: `${m.text} [stopped]` }
          : m,
      ),
    }))
    setBots((prev) =>
      prev.map((b) =>
        b.id === targetId ? { ...b, statusLabel: 'Ready', avatarStatus: 'idle' } : b,
      ),
    )
  }

  const dispatchBridgePrompt = async (
    botId: string,
    preferredSessionId: string | null,
    text: string,
    /** False for a prompt the person did not type: a failure then puts nothing in the box. */
    restore = true,
    files: ChatFile[] = [],
  ) => {
    const bridge = window.ghostBot
    if (!bridge) return
    const targetBot = botsRef.current.find((b) => b.id === botId)
    if (!targetBot) return
    const sendKeys = [preferredSessionId ?? `pending:${botId}`]
    markSending(sendKeys[0]!, true)
    let shownIn: string | null = null
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2)}`
    try {
      if (pendingBotUpdateRef.current) {
        await pendingBotUpdateRef.current
      }
      const activeProviderEntry = resolveProviderEntry(
        targetBot.runtimeId,
        isMockModeRef.current,
        runtimeSnapshotRef.current,
        providerCatalogRef.current,
      )
      const activeModelMeta = matchProviderModel(activeProviderEntry, targetBot.modelId)
      const shownModel = activeModelMeta ?? activeProviderEntry.models[0]
      if (!activeModelMeta && shownModel) {
        // Saved while another provider was selected: send with the model the composer shows.
        const effort = shownModel.efforts.length === 0 || shownModel.efforts.includes(targetBot.effort)
          ? undefined : shownModel.defaultEffort ?? shownModel.efforts[0]
        const patch = { modelId: shownModel.id, ...(effort ? { effort } : {}) }
        await bridge.updateBot({ id: botId, patch })
        setBots((prev) => prev.map((b) => (b.id === botId ? { ...b, ...patch } : b)))
      }
      let targetSessionId = preferredSessionId
      const targetSessionObj = targetSessionId
        ? (sessionsByBotRef.current[botId] ?? []).find((s) => s.id === targetSessionId)
        : null
      const targetMessages = targetSessionId ? (messagesBySession[targetSessionId] ?? []) : []
      const chatRuntimes = ['codex', 'claude-api', 'claude-plan', 'gemini-api', 'antigravity-acp']
      // A session from another provider is reused only when empty or when both are chat providers; the daemon refuses the rest.
      const targetNeedsFreshEmptySession =
        targetSessionObj &&
        targetBot.runtimeId &&
        targetSessionObj.runtimeId !== targetBot.runtimeId &&
        (targetMessages.length === 0 ||
          !(chatRuntimes.includes(targetSessionObj.runtimeId) && chatRuntimes.includes(targetBot.runtimeId)))
      if (!targetSessionId || targetNeedsFreshEmptySession) {
        const created = await bridge.createSession({
          agentId: botId,
        })
        targetSessionId = created.id
        sendKeys.push(created.id)
        markSending(created.id, true)
        setSessionsByBot((prev) => ({
          ...prev,
          [botId]: [created, ...(prev[botId] ?? [])],
        }))
        setActiveSessionByBot((prev) => ({ ...prev, [botId]: created.id }))
        // Carry over any follow-up prompts queued while the new session was still pending
        const pendingKey = `pending:${botId}`
        const sessionKey = `session:${created.id}`
        if ((queuedPromptsByKeyRef.current[pendingKey] ?? []).length > 0) {
          updateQueuedPrompts((prev) => {
            const pending = prev[pendingKey] ?? []
            if (pending.length === 0) return prev
            const next = { ...prev }
            delete next[pendingKey]
            next[sessionKey] = [...(next[sessionKey] ?? []), ...pending]
            return next
          })
        }
      }

      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `run-${Date.now()}-${Math.random().toString(36).slice(2)}`

      const useFastTier =
        targetBot.runtimeId === 'codex' &&
        Boolean(fastModeByBotRef.current[botId]) &&
        Boolean(activeModelMeta?.serviceTiers?.includes('fast'))

      // The message and "Sending…" show at once; the stored ones replace them when the daemon answers.
      const now = new Date().toISOString()
      shownIn = targetSessionId
      setMessagesBySession((prev) => ({ ...prev, [targetSessionId]: [...(prev[targetSessionId] ?? []),
        { id: `${pendingId}-user`, role: 'user', text, timestamp: 'Just now', createdAt: now },
        { id: `${pendingId}-reply`, role: 'assistant', text: '', streaming: true, sending: true, timestamp: 'Just now', createdAt: now }] }))
      const started = await bridge.startRun({
        sessionId: targetSessionId,
        idempotencyKey,
        text,
        ...(files.length ? { attachments: files.map(({ name, mime, data, thumbnail }) => ({ name, mime, data, ...(thumbnail ? { thumbnail } : {}) })) } : {}),
        ...(useFastTier ? { serviceTier: 'fast' } : {}),
      })

      runSeqCursorRef.current.set(started.run.id, 0)
      setActiveRunBySession((prev) => ({ ...prev, [targetSessionId]: started.run }))
      setBots((prev) =>
        prev.map((b) =>
          b.id === botId ? { ...b, statusLabel: 'Thinking...', avatarStatus: 'thinking' } : b,
        ),
      )
      await refreshSessionMessages(targetSessionId, started.run)
      startPollingRun(botId, targetSessionId, started.run, started.assistantMessageId)
      return started
    } catch (err) {
      setBannerError(errorText(err, 'Failed to start run'))
      const failedIn = shownIn
      if (failedIn) setMessagesBySession((prev) => ({ ...prev, [failedIn]: (prev[failedIn] ?? []).filter((m) => !m.id.startsWith(pendingId)) }))
      // Give back what was typed, and what waited behind it, unless something new is already in the box.
      const key = draftKeyFor(botId, preferredSessionId)
      const waiting: string[] = []
      for (const qKey of [`session:${failedIn ?? preferredSessionId}`, `pending:${botId}`]) {
        for (;;) {
          const { nextItem, nextQueues } = dequeueNextPromptItem(queuedPromptsByKeyRef.current, qKey)
          if (!nextItem) break
          waiting.push(nextItem.text)
          queuedPromptsByKeyRef.current = nextQueues
        }
      }
      if (waiting.length) setQueuedPromptsByKey(queuedPromptsByKeyRef.current)
      const typed = [restore ? text.split(TERMINAL_MARK)[0]! : '', ...waiting].filter(Boolean).join('\n\n')
      if (typed) setDrafts((previous) => (previous[key] ? previous : { ...previous, [key]: typed }))
      if (files.length) setFilesByKey((previous) => ({ ...previous, [key]: files }))
    } finally {
      for (const key of sendKeys) markSending(key, false)
    }
  }
  dispatchBridgePromptRef.current = dispatchBridgePrompt

  const dispatchMockTurnForBot = (botId: string, text: string) => {
    const targetBot = botsRef.current.find((b) => b.id === botId)
    if (!targetBot) return
    const botName = targetBot.name
    const toolId = `tool-${Date.now()}`
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      timestamp: 'Just now',
    }
    const assistantMsgId = `a-${Date.now()}`
    const fullReply = text.toLowerCase().includes('approval')
      ? 'Prepared a simulated change for your review.'
      : `Simulated mock reply (${targetBot.modelId}, ${targetBot.effort}, ${targetBot.permission}): received "${text}".`
    const includeApproval = text.toLowerCase().includes('approval')

    const initialAssistant: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      streaming: true,
      timestamp: 'Just now',
      tools: [{ id: toolId, label: 'Simulated workspace check', status: 'running' }],
    }

    setMessagesByBot((prev) => ({
      ...prev,
      [botId]: [...(prev[botId] ?? []), userMsg, initialAssistant],
    }))
    setStreamingBotId(botId)
    setBots((prev) =>
      prev.map((b) =>
        b.id === botId ? { ...b, statusLabel: 'Thinking...', avatarStatus: 'thinking' } : b,
      ),
    )

    const words = fullReply.split(' ')
    let idx = 0
    streamTimerRef.current = window.setInterval(() => {
      idx += 1
      const partial = words.slice(0, idx).join(' ')
      const finished = idx >= words.length

      setMessagesByBot((prev) => ({
        ...prev,
        [botId]: (prev[botId] ?? []).map((m) => {
          if (m.id !== assistantMsgId || m.role !== 'assistant') return m
          return {
            ...m,
            text: partial,
            streaming: !finished,
            tools: finished
              ? [{ id: toolId, label: 'Simulated workspace check', status: 'done' }]
              : m.tools,
            approval:
              finished && includeApproval
                ? {
                    id: `app-${Date.now()}`,
                    title: 'Approval required',
                    description: `${botName} requests simulated file edit`,
                    diffTitle: 'notes.md (simulated preview)',
                    diffText: '--- a/notes.md\n+++ b/notes.md\n+ Added simulated task item',
                    decision: 'pending',
                  }
                : undefined,
          }
        }),
      }))

      if (finished) {
        if (streamTimerRef.current !== null) {
          window.clearInterval(streamTimerRef.current)
          streamTimerRef.current = null
        }
        setStreamingBotId(null)
        setBots((prev) =>
          prev.map((b) =>
            b.id === botId
              ? {
                  ...b,
                  statusLabel: includeApproval ? 'Approval needed' : 'Ready',
                  avatarStatus: includeApproval ? 'approval' : 'completed',
                }
              : b,
          ),
        )
        if (!includeApproval) {
          const mockKey = `bot:${botId}`
          const { nextItem, nextQueues } = dequeueNextPromptItem(
            queuedPromptsByKeyRef.current,
            mockKey,
          )
          if (nextItem) {
            queuedPromptsByKeyRef.current = nextQueues
            setQueuedPromptsByKey(nextQueues)
            window.setTimeout(() => {
              dispatchMockTurnRef.current?.(botId, nextItem.text)
            }, 40)
          }
        }
      }
    }, 35)
  }
  dispatchMockTurnRef.current = dispatchMockTurnForBot

  const handleSendMock = (overrideText?: string) => {
    if (!activeBot) return
    const bridge = window.ghostBot
    const files = overrideText ? [] : chatFiles
    const text = (overrideText ?? draft).trim() || (files.length ? 'See the attached files.' : '')
    if (!text) return
    if (bridge && text.length > 32_000) {
      setBannerError(`The message is too long (${text.length.toLocaleString()} of 32,000 characters). Shorten it or save it as a file in the project.`)
      return
    }

    if (bridge) {
      const command = overrideText ? undefined : slashCommand(text)
      if (command) {
        setBannerError(activeSessionIsStreaming ? `/${command} was not sent. Commands run after the reply is finished.`
          : `/${command} was not sent. Type / and choose a command from the list.`)
        return
      }
      setBannerError(null)
      if (activeSessionIsStreaming) {
        if (files.length) return // The composer says why.
        const qKey = getPromptQueueKey(true, activeBot.id, activeSessionId)
        if (!qKey) return
        if (!overrideText) setDraft('')
        const queue = () => updateQueuedPrompts((prev) => enqueuePromptItem(prev, qKey, text))
        const run = activeSessionRun
        // A typed message joins the running reply at once, unless others are already waiting their turn.
        if (overrideText || activeSessionSending || !run || !activeSessionId || queuedPromptsByKeyRef.current[qKey]?.length) {
          queue()
          return
        }
        const botId = activeBot.id
        const sessionId = activeSessionId
        void bridge.steerRun(run.id, text).then(async ({ accepted }) => {
          if (accepted) await refreshSessionMessages(sessionId)
          // The reply may have ended just now, after which nothing would empty the queue.
          else if (TERMINAL_RUN_STATUSES.has((await bridge.getRun(run.id)).status)) await dispatchBridgePrompt(botId, sessionId, text)
          else queue()
        }).catch((error: unknown) => {
          queue()
          // Still sent after the reply ends; say why it did not join this one.
          setBannerError(`Could not add your message to the running reply, so it will be sent next. ${error instanceof Error ? friendlyError(error.message) : ''}`.trim())
        })
        return
      }
      if (!overrideText) setDraft('')
      // What the terminal shows goes along with a typed message, unless it was attached by hand or switched off.
      const seen = !overrideText && chatSeesTerminal() && !text.startsWith('/') && !text.includes('Terminal "') ? terminalContext(text, activeBot.projectId ?? undefined) : ''
      if (!overrideText && activeSessionId) armAuto(activeSessionId, true)
      if (files.length) setChatFiles(() => [])
      void dispatchBridgePrompt(activeBot.id, activeSessionId, text.length + seen.length < 30_000 ? text + seen : text, true, files)
      return
    }

    if (!isMockMode) return
    if (streamingBotId !== null) {
      const qKey = getPromptQueueKey(false, activeBot.id, null)
      if (qKey) {
        updateQueuedPrompts((prev) => enqueuePromptItem(prev, qKey, text))
        if (!overrideText) setDraft('')
      }
      return
    }
    if (!overrideText) setDraft('')
    dispatchMockTurnForBot(activeBot.id, text)
  }

  const handleResolveApproval = (approvalId: string, decision: 'approved' | 'denied') => {
    if (!activeBot) return
    const bridge = window.ghostBot
    if (bridge && activeSessionRun && activeSessionId) {
      const currentMsg = (messagesBySession[activeSessionId] ?? []).find(
        (m): m is Extract<ChatMessage, { role: 'assistant' }> =>
          m.role === 'assistant' && m.approval?.id === approvalId,
      )
      if (currentMsg?.approval && currentMsg.approval.decision !== 'pending') {
        return
      }
      const argsHash = currentMsg?.approval?.argsHash
      setMessagesBySession((prev) => ({
        ...prev,
        [activeSessionId]: (prev[activeSessionId] ?? []).map((m) =>
          m.role === 'assistant' && m.approval?.id === approvalId && m.approval
            ? { ...m, approval: { ...m.approval, decision: 'resolving' } }
            : m,
        ),
      }))
      void bridge
        .resolveApproval({
          runId: activeSessionRun.id,
          approvalId,
          decision,
          ...(argsHash ? { argsHash } : {}),
        })
        .then((res) => {
          setActiveRunBySession((prev) => ({ ...prev, [activeSessionId]: res.run }))
        })
        .catch((err: unknown) => {
          setBannerError(errorText(err, 'Failed to resolve approval'))
          void refreshSessionMessages(activeSessionId)
        })
      return
    }

    setMessagesByBot((prev) => ({
      ...prev,
      [activeBot.id]: (prev[activeBot.id] ?? []).map((m) =>
        m.role === 'assistant' && m.approval?.id === approvalId
          ? { ...m, approval: { ...m.approval, decision } }
          : m,
      ),
    }))
    updateActiveBotInline({ statusLabel: 'Ready', avatarStatus: 'idle' })
  }

  // Antigravity answers one conversation at a time, so a second one waits for the first.
  const waitingFor = (() => {
    if (activeSessionRun?.runtimeId !== 'antigravity-acp' || !activeSessionIsStreaming) return undefined
    const last = activeMessages.at(-1)
    if (last?.role === 'assistant' && (last.text || last.tools?.length)) return undefined
    const ahead = Object.values(activeRunBySession).find((run) => run && run.id !== activeSessionRun.id && run.runtimeId === 'antigravity-acp'
      && !TERMINAL_RUN_STATUSES.has(run.status) && run.createdAt < activeSessionRun.createdAt)
    return ahead ? (bots.find((b) => b.id === ahead.agentId)?.name ?? 'another bot') : undefined
  })()

  const latestTools =
    [...activeMessages]
      .reverse()
      .find(
        (m): m is Extract<ChatMessage, { role: 'assistant' }> =>
          m.role === 'assistant' && Boolean(m.tools && m.tools.length > 0),
      )?.tools ?? []

  const unreadCountByBot: Record<string, number> = {}
  for (const [bId, sessList] of Object.entries(sessionsByBot)) {
    const count = sessList.filter(
      (s) => s.unread && !(!activeTeam && activeBot?.id === bId && activeSessionId === s.id),
    ).length
    if (count > 0) unreadCountByBot[bId] = count
  }

  const activePrivateTask =
    privateTasks.find((t) => t.teamRunId === activePrivateTaskId) ?? null

  const conflictProject = activeTeam ? activeTeam.projectId : activeBot?.projectId ??
    projects.find(p => p.path === activeBot?.workspacePath)?.projectId
  const conflictState = useFileConflicts(conflictProject ?? undefined, activeTeam ? (activeTeamRunId ? { kind: 'group', teamId:activeTeam.id, teamRunId:activeTeamRunId } : null) :
    activeBot && activeSessionId ? { kind: 'chat', botId: activeBot.id, sessionId: activeSessionId } : null,
    hasBridge && chatVisible && !activePrivateTaskId && !windowForPick?.archive && (activeTeam ? Boolean(activeTeamRun &&
      ['running','queued','awaiting_approval','cancelling'].includes(String(activeTeamRun.status))) : activeSessionIsStreaming), chatSearch.navigationTicket)
  const filesInUse = <FilesInUse state={conflictState} bots={bots}/>
  const canGoBack = navHistory.index > 0
  const canGoForward = navHistory.index >= 0 && navHistory.index < navHistory.items.length - 1

  // Ctrl+N, Ctrl+K, Ctrl+B, Ctrl+, and arrow keys in menus; a terminal keeps all of its keys.
  const shortcutRef = useRef<(shortcut: Shortcut) => void>(() => undefined)
  shortcutRef.current = (shortcut) => {
    if (shortcut === 'new-chat') {
      if (activeTeamId) window.dispatchEvent(new Event(newDiscussionShortcut))
      else if (activeBot) void handleNewChat()
    }
    else if (shortcut === 'sidebar') { if (chatVisible) showLeft(leftCollapsed); else setProjectsPanel('toggle') }
    else if (shortcut === 'settings') setSettingsOpen(true)
    else {
      if (!chatVisible) setProjectsPanel('open')
      else if (leftCollapsed) showLeft(true)
      // The sidebar may still be opening: try for a few frames until the box can take the focus.
      const focusSearch = (tries: number) => {
        const selector=chatVisible ? '.gb-left-sidebar [data-sidebar-search]' : '[data-sidebar-search][aria-label="Search projects and terminals"]'
        const box = Array.from(document.querySelectorAll<HTMLInputElement>(selector)).find((input) => input.offsetParent)
        box?.focus()
        if (document.activeElement !== box && tries > 0) requestAnimationFrame(() => focusSearch(tries - 1))
      }
      focusSearch(30)
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const shortcut = shortcutFor(event, Boolean(target?.closest('.xterm')))
      if (shortcut) { event.preventDefault(); shortcutRef.current(shortcut); return }
      if (!event.defaultPrevented) moveInMenu(event)
    }
    const onRequest = (event: Event) => shortcutRef.current((event as CustomEvent<Shortcut>).detail)
    window.addEventListener('keydown', onKey)
    window.addEventListener(shortcutRequested, onRequest)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(shortcutRequested, onRequest) }
  }, [])

  // The list that opens over a small Split goes away once a chat was picked in it.
  useEffect(() => { setListOver(false) }, [tight, activeBot?.id, activeSessionId, activeTeamId])

  // Every chat that comes on screen is a visit; going back or forward is not a new one.
  const navigatingRef = useRef<NavEntry | null>(null)
  useEffect(() => {
    if (activeTeamId || !activeBot || !activeSessionId) return
    const going = navigatingRef.current
    if (going) {
      if (going.kind === 'bot' && going.id === activeBot.id && (!going.sessionId || going.sessionId === activeSessionId)) navigatingRef.current = null
      return
    }
    setNavHistory((prev) => recordVisit(prev, { kind: 'bot', id: activeBot.id, sessionId: activeSessionId }))
  }, [activeBot?.id, activeSessionId, activeTeamId])

  const goToVisit = async (index: number) => {
    const target = navHistory.items[index]
    if (!target) return
    const intent = beginNavigation()
    setNavHistory((prev) => ({ ...prev, index }))
    if (target.kind === 'team') { handleSelectTeam(target.id, false, false, intent); return }
    navigatingRef.current = target
    // A visit that never comes on screen (the chat was removed elsewhere) must not stop new visits being kept.
    window.setTimeout(() => { if (navigatingRef.current === target) navigatingRef.current = null }, 3000)
    const bridge = window.ghostBot
    if (target.sessionId && bridge) {
      if (!activeTeamId && activeBot?.id === target.id) { await handleSelectSession(target.sessionId,target.id,intent); return }
      // The bot opens on the chat the daemon has as active, so that is set first.
      const selectedSession = target.sessionId
      await navigationIntent.write(intent, () => bridge.setActiveSession({ agentId: target.id, sessionId: selectedSession })).catch(() => false)
      if (!navigationIntent.current(intent)) return
    }
    handleSelectBot(target.id, false, target.sessionId ?? undefined, intent)
  }
  const handleGoBack = () => { if (canGoBack) void goToVisit(navHistory.index - 1) }
  const handleGoForward = () => { if (canGoForward) void goToVisit(navHistory.index + 1) }

  useEffect(() => {
    if (panelRequest) updateAppearance({ workspaceTab: panelRequest.tab, rightCollapsed: false })
  }, [panelRequest])

  useEffect(() => {
    const bridge = window.ghostBot
    if (!bridge || !activeBot?.id || typeof bridge.listWorkspaceOutput !== 'function') {
      setRunningOutputs([])
      return
    }
    let cancelled = false
    const pollOutput = async () => {
      try {
        const res = await bridge.listWorkspaceOutput({ botId: activeBot.id, limit: 40 })
        if (!cancelled) {
          setRunningOutputs(res.entries.filter((e) => e.status === 'running' && e.source !== 'run'))
        }
      } catch {
        if (!cancelled) setRunningOutputs([])
      }
    }
    void pollOutput()
    const timer = window.setInterval(() => void pollOutput(), 3000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [hasBridge, activeBot?.id])

  const activeQueueKey = getPromptQueueKey(hasBridge, activeBot?.id, activeSessionId)
  const activeQueuedPrompts = activeQueueKey ? (queuedPromptsByKey[activeQueueKey] ?? []) : []

  const backgroundActivities = collectBackgroundActivity({
    bots,
    activeBotId: activeBot?.id ?? null,
    activeSessionId,
    activePrivateTaskId,
    inTeamView: Boolean(activeTeam),
    hasBridge,
    streamingBotId,
    sessionsByBot,
    activeRunBySession,
    privateTasks,
    runningOutputs,
    backgroundTerminals,
    queuedPromptsByKey,
  })

  const waitingBotIds = new Set(backgroundActivities.flatMap(item => item.status === 'awaiting_approval' && item.botId ? [item.botId] : []))
  // Every bot's status is noted, drawn or not: a chat opened later must not play what happened before.
  useEffect(() => {
    for (const bot of bots) {
      statusSince(bot.id, bot.avatarStatus)
      statusSince(`list:${bot.id}`, waitingBotIds.has(bot.id) ? 'approval' : bot.avatarStatus)
    }
  })

  const handleSelectBackgroundActivity = (item: BackgroundActivityItem) => {
    if (item.kind === 'terminal') {
      if (item.terminalId) requestWorkspace({ kind: 'terminal', id: item.terminalId })
      return
    }
    if (item.kind === 'command') {
      updateAppearance({ rightCollapsed: false, workspaceTab: 'output' })
      return
    }
    if (item.kind === 'task' && item.teamRunId) {
      beginNavigation()
      clearTeamWorkspaceState()
      setActiveTeamId(null)
      setActivePrivateTaskId(item.teamRunId)
      return
    }
    if (item.kind === 'chat' && item.botId) {
      if (item.botId !== activeBot?.id) {
        if (item.sessionId) {
          setActiveSessionByBot((prev) => ({ ...prev, [item.botId!]: item.sessionId! }))
        }
        handleSelectBot(item.botId)
      } else if (item.sessionId && item.sessionId !== activeSessionId) {
        void handleSelectSession(item.sessionId)
      }
    }
  }

  const recovery = hasBridge &&
          activeSessionInspection &&
          (activeSessionInspection.quarantined ||
            activeSessionInspection.lastRun?.status === 'interrupted' ||
            activeSessionInspection.lastRun?.status === 'failed') && (
            <div
              role="region"
              aria-label="Execution recovery"
              style={{
                margin: 0,
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--gb-border)',
                background: 'var(--gb-surface-elevated)',
                fontSize: '12.5px',
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                flexWrap: 'wrap',
              }}
            >
              <span>
                {activeSessionInspection.quarantined
                  ? 'Previous cancellation stop is unconfirmed. Reconnect runtime or start a New chat.'
                  : activeSessionInspection.lastRun?.status === 'interrupted'
                    ? 'Previous run was interrupted. Any tool actions may have partially completed.'
                    : `Previous run failed${activeSessionInspection.lastRun?.error?.message ? `: ${friendlyError(activeSessionInspection.lastRun.error.message)}` : '.'}`}
              </span>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>
                {activeSessionInspection.quarantined && (
                  <button
                    type="button"
                    className="gb-btn-outline"
                    onClick={() => void handleReconnectRuntime()}
                  >
                    Reconnect runtime
                  </button>
                )}
                {!activeSessionInspection.quarantined &&
                  activeSessionInspection.resumable &&
                  activeSessionInspection.lastRun &&
                  (activeSessionInspection.hasToolActivity ? (
                    pendingRetryRunId === activeSessionInspection.lastRun.id ? (
                      <>
                        <button
                          type="button"
                          className="gb-btn-outline"
                          disabled={retrying}
                          onClick={() =>
                            void handleRetryRun(activeSessionInspection.lastRun!.id, true)
                          }
                        >
                          Confirm retry (may repeat tools)
                        </button>
                        <button
                          type="button"
                          className="gb-btn-outline"
                          onClick={() => setPendingRetryRunId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        onClick={() => setPendingRetryRunId(activeSessionInspection.lastRun!.id)}
                      >
                        Retry prompt
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="gb-btn-outline"
                      disabled={retrying}
                      onClick={() => void handleRetryRun(activeSessionInspection.lastRun!.id)}
                    >
                      Retry prompt
                    </button>
                  ))}
                <button type="button" className="gb-btn-outline" onClick={() => void handleNewChat()}>
                  New chat
                </button>
              </div>
            </div>
          )

  // Under the header of whatever is on screen: archiving one group often leaves another one open.
  const archivedTeamBar = archivedTeam && (
    <div role="status" className="gb-undo-bar">
      <span>Archived {archivedTeam.name}</span>
      <button type="button" className="gb-btn-outline"
        onClick={() => void handleRestoreTeam(archivedTeam.id).catch((err) => setBannerError(friendlyError(err instanceof Error ? err.message : String(err))))}>
        Undo
      </button>
      <IconButton label="Dismiss" onClick={() => setArchivedTeam(null)}>
        <X size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </IconButton>
    </div>
  )
  const chatNav = { canGoBack, canGoForward, onGoBack: handleGoBack, onGoForward: handleGoForward }
  const bell = <Inbox items={backgroundActivities} bots={bots} isMockMode={isMockMode} runtimeSnapshot={runtimeSnapshot} providerCatalog={providerCatalog}
    onSelect={handleSelectBackgroundActivity} onOpenAccountsSettings={() => { setSettingsInitialSection('accounts'); setSettingsOpen(true) }} />

  return (
    <div className="gb-shell" data-tight={tight || undefined}>
      {/* In a small Split the column stays under the list that opens over the chat, so the chat does not move. */}
      {(leftCollapsed || tight) && <LeftRail bots={bots} teams={teams} projects={projects} organization={sidebarOrg} unreadCountByBot={unreadCountByBot} waitingBotIds={waitingBotIds}
        activeBotId={activeTeam || activePrivateTask ? null : (activeBot?.id ?? null)} activeTeamId={activePrivateTask ? null : (activeTeam?.id ?? null)}
        onSelectBot={handleSelectBot} onSelectTeam={handleSelectTeam} chatBotOf={(projectId) => lastUsedBot(bots, sessionsByBot, projectId)}
        onCreateBot={(projectId) => setBotEditor({ open: true, mode: 'create', botId: null, initialProjectId: projectId ?? null })}
        onCreateTeam={(projectId) => setTeamEditor({ open: true, mode: 'create', teamId: null, initialProjectId: projectId ?? null })}
        onAddProject={hasBridge && appInfo?.projectRegistryAvailable !== false ? () => void handleAddProject() : undefined}
        onOpenSettings={() => setSettingsOpen(true)} onToggle={() => showLeft(true)} />}
      {!leftCollapsed && (
        <>
          <LeftSidebar
            onToggle={() => showLeft(false)}
            waitingBotIds={waitingBotIds}
            width={prefs.leftWidth}
            bots={bots}
            activeBotId={activeTeam || activePrivateTask ? null : (activeBot?.id ?? null)}
            teams={teams}
            activeTeamId={activePrivateTask ? null : (activeTeam?.id ?? null)}
            projects={projects}
            privateTasks={privateTasks}
            activePrivateTaskId={activePrivateTask?.teamRunId ?? null}
            organization={sidebarOrg}
            unreadCountByBot={unreadCountByBot}
            teamsLoading={hasBridge && !teamsLoaded}
            teamsError={teamsError}
            chatSearch={chatSearch}
            searchQuery={searchQuery}
            onSearchChange={(value) => { if (value.trim() !== searchQuery.trim()) navigationIntent.begin();setSearchQuery(value) }}
            onSelectBot={handleSelectBot}
            onSelectTeam={handleSelectTeam}
            onSelectPrivateTask={(task) => {
              beginNavigation()
              clearTeamWorkspaceState()
              setActiveTeamId(null)
              setActivePrivateTaskId(task.teamRunId)
            }}
            chatBotOf={(projectId) => lastUsedBot(bots, sessionsByBot, projectId)}
            onNewChat={(botId) => void newChatWith(botId)}
            onTogglePinBot={handleTogglePinBot}
            onMoveBot={handleMoveBot}
            onEditBot={(botId) => setBotEditor({ open: true, mode: 'edit', botId })}
            onDuplicateBot={(botId) =>
              void handleDuplicateBot(botId).catch((err) =>
                setBannerError(errorText(err, 'Failed to duplicate bot')),
              )
            }
            countConversations={async (botId) => window.ghostBot ? (await listBotConversations(window.ghostBot, botId)).sessions.length : 0}
            onDeleteBot={handleDeleteBot}
            onTogglePinTeam={handleTogglePinTeam}
            onMoveTeam={handleMoveTeam}
            onEditTeam={(teamId) => setTeamEditor({ open: true, mode: 'edit', teamId })}
            onArchiveTeam={(teamId) =>
              void handleArchiveTeam(teamId).catch((err) =>
                setBannerError(errorText(err, 'Failed to archive group')),
              )
            }
            archive={hasBridge ? archiveSource : undefined}
            onDeleteArchived={deleteFromArchive}
            onShowArchivedChats={(botId) => { handleSelectBot(botId); setArchivedRequest(true) }}
            onCreateBot={(projectId) =>
              setBotEditor({ open: true, mode: 'create', botId: null, initialProjectId: projectId ?? null })
            }
            onCreateTeam={(projectId) =>
              setTeamEditor({ open: true, mode: 'create', teamId: null, initialProjectId: projectId ?? null })
            }
            onAddProject={hasBridge && appInfo?.projectRegistryAvailable !== false ? () => void handleAddProject() : undefined}
            onRenameProject={handleRenameProject}
            onRemoveProject={handleRemoveProject}
            onOpenSettings={() => setSettingsOpen(true)}
          />
          <div
            className="gb-resize-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize left sidebar"
            tabIndex={0}
            onMouseDown={startResize('left')}
            onKeyDown={handleResizeKeyDown('left')}
          />
        </>
      )}

      {windowForPick?.archive && picked ? <ArchivedSearchTranscript archived={picked.row.archived} title={picked.row.title} rows={windowForPick.archive} nav={{...chatNav,canGoBack:true,onGoBack:beginNavigation}} tools={<SearchControls state={chatSearch}/>}/> : activePrivateTask || activeTeam ? (
        <>
          <main className="gb-center">
            {archivedTeamBar}
            {activePrivateTask ? (
              <PrivateTaskChatView
                task={activePrivateTask}
                bot={bots.find((b) => b.id === activePrivateTask.assignedBotId) ?? null}
                rightCollapsed={prefs.rightCollapsed}
                onBackToGroup={() => {
                  const targetTeamId = activePrivateTask.teamId
                  setActivePrivateTaskId(null)
                  handleSelectTeam(targetTeamId)
                }}
                onTaskUpdated={(updated) => {
                  setPrivateTasks((prev) =>
                    prev.map((t) => (t.teamRunId === updated.teamRunId ? updated : t)),
                  )
                }}
                onToggleRight={() => updateAppearance({ rightCollapsed: !prefs.rightCollapsed })}
              />
            ) : activeTeam && conflictState.diff ? <FileConflictDiff state={conflictState} bots={bots}/> : activeTeam ? (
              <ChatProject.Provider value={activeTeam.projectId ?? undefined}><TeamWorkspaceView
                searchHit={windowForPick && hit?.teamId===activeTeam.id ? hit : undefined}
                searchControls={picked && <SearchControls state={chatSearch}/>}
                onLeaveSearch={beginNavigation}
                key={summaryTeamOpen?.teamId===activeTeam.id?activeTeam.id+":"+summaryTeamOpen.ticket:activeTeam.id}
                conflictBanner={<FileConflictCard state={conflictState} bots={bots}/>}
                team={activeTeam}
                openAdvanced={summaryTeamOpen?.teamId===activeTeam.id&&summaryTeamOpen.advanced}
                bots={bots}
                runs={teamRuns}
                activeRun={activeTeamRun}
                tasks={teamTasks}
                approvals={teamApprovals}
                messages={teamMessages}
                diagnostics={teamDiagnostics}
                planPreview={teamPlanPreview}
                planPreviewError={teamPlanPreviewError}
                planDraft={teamPlanDraft}
                runError={teamRunError}
                isMockMode={isMockMode}
                startingRun={startingTeamRun}
                cancellingRun={cancellingTeamRun}
                nav={chatNav}
                bell={bell}
                project={projects.find((project) => project.projectId === activeTeam.projectId)}
                teams={teams.filter((team) => (team.projectId ?? null) === (activeTeam.projectId ?? null))}
                onSelectTeam={handleSelectTeam}
                onSelectBot={handleSelectBot}
                onSaveNote={!isMockMode && window.ghostBot ? async (botId, text) => {
                  await window.ghostBot!.createMemory({ scope: { kind: 'bot', botId }, category: 'other', content: text.slice(0, 4000), tags: [] })
                } : undefined}
                onSelectRun={(teamRunId) => void loadTeamWorkspace(activeTeam.id, teamRunId,true)}
                onPreviewPlan={handlePreviewTeamPlan}
                onStartRun={handleStartTeamRun}
                onCancelRun={handleCancelTeamRun}
                onResolveApproval={handleResolveTeamApproval}
                onApprovalAnswered={() => void loadTeamWorkspace(activeTeam.id, activeTeamRunId,false,renderedTeamIntent)}
                onEditTeam={() => setTeamEditor({ open: true, mode: 'edit' })}
                onOpenPrivateTask={(task) => {
                  beginNavigation()
                  clearTeamWorkspaceState()
                  setActiveTeamId(null)
                  setPrivateTasks((prev) => [task, ...prev.filter((t) => t.teamRunId !== task.teamRunId)])
                  setActivePrivateTaskId(task.teamRunId)
                }}
                onTasksChanged={refreshPrivateTasks}
              /></ChatProject.Provider>
            ) : null}
          </main>

          {!(prefs.rightCollapsed && activePrivateTaskId) && dock(
            <div className="gb-workspace-slot">
              {!prefs.rightCollapsed && <div
                className="gb-resize-handle"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize right context panel"
                tabIndex={0}
                onMouseDown={startResize('right')}
                onKeyDown={handleResizeKeyDown('right')}
              />}
              {activePrivateTaskId ? (
                <aside className="gb-right-panel" style={{ width: prefs.rightWidth }} aria-label="Private task workspace">
                  <IconButton label="Collapse panel" onClick={() => toggleRight.current()}>
                    <PanelRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  </IconButton>
                  <p className="gb-muted">Workspace access is unavailable in Private Task Chats.</p>
                </aside>
              ) : activeTeam ? (
                <TeamRightPanel
                  key={activeTeam.id}
                  {...rightPanelFrame()}
                  collapsed={prefs.rightCollapsed || Boolean(conflictState.diff)}
                  width={rightWidth}
                  team={activeTeam}
                  bots={bots}
                  isMockMode={isMockMode}
                  runtimeSnapshot={runtimeSnapshot}
                  providerCatalog={providerCatalog}
                  onPermissionChange={(id, permission) => handleEditBot({ id, patch: { permission } })}
                  activeRun={activeTeamRun}
                  tasks={teamTasks}
                  diagnostics={teamDiagnostics}
                  aggregateUsage={teamAggregateUsage}
                  onEditTeam={() => setTeamEditor({ open: true, mode: 'edit' })}
                  onRefresh={() => void loadTeamWorkspace(activeTeam.id, activeTeamRunId,false,renderedTeamIntent)}
                  filesInUse={filesInUse}
                  projectName={projects.find((project) => project.projectId === activeTeam.projectId)?.name}
                  onOpenTerminal={activeTeam.projectId && onOpenTerminal ? () => void handleOpenTerminalForContext() : undefined}
                />
              ) : null}
            </div>
          )}
        </>
      ) : (
        <>
          <main className="gb-center">
            <ChatHeader searchControls={picked && <SearchControls state={chatSearch}/>}
              bot={activeBot}
              project={projects.find((project) => project.projectId === activeBot?.projectId)}
              nav={chatNav}
              bell={bell}
              phone={calls.available && activeBot && <CallButton bot={activeBot} call={calls.call} onError={setBannerError} />}
              onHandoff={hasBridge&&activeBot&&activeSessionId?()=>setHandoffSource({botId:activeBot.id,sessionId:activeSessionId,intent:navigationIntent.capture()}):undefined}
              sessions={hasBridge ? activeBotSessions : undefined}
              activeSessionId={hasBridge ? activeSessionId : undefined}
              onSelectSession={hasBridge ? (sid) => void handleSelectSession(sid) : undefined}
              onNewChat={() => void handleNewChat()}
              onRenameSession={
                hasBridge ? (sid, title) => handleRenameSession(sid, title) : undefined
              }
              onArchiveSession={hasBridge ? (sid) => handleArchiveSession(sid) : undefined}
              archivedSessions={activeBot ? archivedByBot[activeBot.id] : undefined}
              archivedRequest={archivedRequest}
              onArchivedShown={() => setArchivedRequest(false)}
              onLoadArchived={() => { if (activeBot) { void loadArchived(activeBot.id); void reloadSessions(activeBot.id) } }}
              onRestoreSession={handleRestoreSession}
              onDeleteSession={handleDeleteSession}
              onStopRun={hasBridge ? stopRunAndWait : undefined}
              onDeleteArchived={handleDeleteArchived}
              onMarkSessionRead={hasBridge ? (sid) => handleMarkSessionRead(sid) : undefined}
            />
            {archived && (
              <div role="status" className="gb-undo-bar">
                <span>Moved to Archived</span>
                <button type="button" className="gb-btn-outline" onClick={() => void undoArchive()}>Undo</button>
                <button type="button" className="gb-btn-outline" onClick={viewArchived}>View archived</button>
                <IconButton label="Dismiss" onClick={() => setArchived(null)}>
                  <X size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </IconButton>
              </div>
            )}
            {archivedTeamBar}
            {bannerError && (
          <div
            role="alert"
            style={{
              margin: '10px 24px 0',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--gb-danger)',
              color: 'var(--gb-danger)',
              fontSize: '13px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span>{bannerError}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              {hasBridge &&
                activeBot &&
                /workspace path|missing or not a directory/i.test(bannerError) && (
                  <button
                    type="button"
                    className="gb-btn-outline"
                    style={{ fontSize: '12px', padding: '3px 8px' }}
                    onClick={() => {
                      void handlePickWorkspace().then((picked) => {
                        if (picked) {
                          updateActiveBotInline({ workspacePath: picked })
                          setBannerError(null)
                        }
                      })
                    }}
                  >
                    Choose workspace
                  </button>
                )}
              <IconButton label="Dismiss error" onClick={() => setBannerError(null)}>
                <X size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
              </IconButton>
            </div>
          </div>
        )}

        {!botsLoaded ? (
          <div style={{ margin: 'auto', color: 'var(--gb-muted)' }}>Loading bots...</div>
        ) : activeBot && conflictState.diff ? <FileConflictDiff state={conflictState} bots={bots}/> : activeBot ? (
          <>
            <ChatProject.Provider value={activeBot.projectId ?? undefined}><TerminalChat.Provider value={hasBridge && activeSessionId ? {
              sessionId: activeSessionId,
              projectId: activeBot.projectId ?? undefined,
              skip: activeBot.permission === 'full-access' && Boolean(activeBot.projectId),
              report: (label, output, prompt, closed) => {
                const message = terminalReport(label, output, prompt, closed)
                if (!message) return
                armAuto(activeSessionId, false)
                void dispatchBridgePromptRef.current?.(activeBot.id, activeSessionId, message)
              },
              open: onOpenTerminal ? () => void handleOpenTerminalForContext() : undefined,
              openAgent: onOpenTerminal && window.ghostBot?.listWorkspaceRuntimes && activeBot.projectId ? (agent, after) => new Promise(done => requestWorkspace({
                kind: 'agent', projectId: activeBot.projectId!, agent, after, done: opened => { if ('id' in opened) showInPanel(opened.id); done(opened) },
              })) : undefined,
              provider: runtimeId => resolveProviderEntry(runtimeId, false, runtimeSnapshot, providerCatalog),
              // In Split the centre has the terminals; the chat stays beside them.
              show: onOpenTerminal ? id => { showInPanel(id); if (panelHost) requestWorkspace({ kind: 'terminal', id }) } : undefined,
            } : null}><MessageList
              bot={activeBot}
              footer={recovery}
              onContinue={hasBridge && activeSessionId ? text => void dispatchBridgePromptRef.current?.(activeBot.id, activeSessionId, text) : undefined}
              searchFocused={Boolean(hit)}
              callSince={calls.call?.botId === activeBot.id ? calls.call.startedAt : undefined}
              messages={(hit?.sessionId===activeSessionId && windowForPick?.messages) || activeMessages}
              afterMessages={!chatSearch.active && <>
                {visibleHandoffLinks.filter(link=>link.sourceBotId===activeBot.id&&link.sourceSessionId===activeSessionId&&bots.some(bot=>bot.id===link.targetBotId)).map(link=>
                  <div key={link.targetSessionId} role="note" className="gb-handoff-link"><span>Handoff prepared</span> <button type="button" className="gb-btn-outline" onClick={()=>void openHandoffLink(link)}>Open handoff with {bots.find(bot=>bot.id===link.targetBotId)?.name}</button></div>)}
                {(daily.state.kind!=='ready' || (summaryHost?.day===summaryDay && summaryHost.bot===activeBot.id &&
                (!summaryHost.session || summaryHost.session===activeSessionId))) && <DailySummaryCard key={summaryDay}
                state={daily.state} onOpen={openSummaryTarget} onDismiss={daily.dismiss} onRetry={()=>void daily.refresh()}/>}
              </>}
              rememberSessionId={!chatSearch.active ? activeSessionId ?? undefined : undefined}
              stopping={activeSessionRun?.status === 'cancelling'}
              waitingFor={waitingFor}
              isMockMode={isMockMode}
              onReviewDiff={(app) => setDiffApproval(app)}
              onResolveApproval={handleResolveApproval}
              onUsePrompt={(text) => handleSendMock(text)}
              onSaveNote={hasBridge && !chatSearch.active && window.ghostBot ? async (text) => {
                await window.ghostBot!.createMemory({ scope: { kind: 'bot', botId: activeBot.id }, category: 'other', content: text.slice(0, 4000), tags: [] })
              } : undefined}
            /></TerminalChat.Provider></ChatProject.Provider>
            {hasBridge && activeBot.projectId && <TerminalQuestions projectId={activeBot.projectId}
              {...(onOpenTerminal ? { open: (id: string) => void handleOpenTerminalForContext(id) } : {})} />}

            <FileConflictCard state={conflictState} bots={bots}/>
            {calls.call?.botId === activeBot.id && <CallStrip bot={activeBot} call={calls.call} />}
            <ChatComposer
              bot={activeBot}
              draft={draft}
              focusRequest={composerFocus}
              isStreaming={hasBridge ? activeSessionIsStreaming : streamingBotId !== null}
              isMockMode={isMockMode}
              runtimeSnapshot={runtimeSnapshot}
              onRefreshProviders={hasBridge ? handleRefreshRuntime : undefined}
              providerCatalog={providerCatalog}
              fastMode={Boolean(fastModeByBot[activeBot.id])}
              queuedPrompts={activeQueuedPrompts}
              stopping={activeSessionRun?.status === 'cancelling'}
              onSendQueuedNow={hasBridge && activeSessionId && activeSessionIsStreaming ? (id) => {
                if (!activeQueueKey) return
                updateQueuedPrompts((prev) => {
                  const list = prev[activeQueueKey] ?? []
                  return { ...prev, [activeQueueKey]: [...list.filter((item) => item.id === id), ...list.filter((item) => item.id !== id)] }
                })
                sendAfterStopRef.current.add(activeSessionId)
                handleStopStream()
              } : undefined}
              onRemoveQueuedPrompt={(id) => {
                if (!activeQueueKey) return
                updateQueuedPrompts((prev) => removeQueuedPromptItem(prev, activeQueueKey, id).nextQueues)
              }}
              onEditQueuedPrompt={(id, text) => {
                if (!activeQueueKey) return
                // Edited on its own row, so whatever is being typed in the box stays.
                updateQueuedPrompts((prev) => updateQueuedPromptItem(prev, activeQueueKey, id, text))
              }}
              onClearQueue={() => {
                if (!activeQueueKey) return
                updateQueuedPrompts((prev) => {
                  const next = { ...prev }
                  delete next[activeQueueKey]
                  return next
                })
              }}
              onDraftChange={setDraft}
              onProviderChange={handleInlineProviderChange}
              onModelChange={(modelId) => {
                const entry = resolveProviderEntry(
                  activeBot.runtimeId ?? 'mock-offline',
                  isMockMode,
                  runtimeSnapshot,
                  providerCatalog,
                )
                const modelMeta = entry.models.find((m) => m.id === modelId)
                const nextEfforts = modelMeta?.efforts ?? []
                const nextEffort =
                  nextEfforts.length === 0 || nextEfforts.includes(activeBot.effort)
                    ? undefined
                    : nextEfforts.includes('medium')
                      ? 'medium'
                      : nextEfforts[0]
                updateActiveBotInline({
                  modelId,
                  ...(nextEffort ? { effort: nextEffort } : {}),
                })
              }}
              onEffortChange={(effort) => updateActiveBotInline({ effort })}
              onToggleFastMode={() =>
                setFastModeByBot((prev) => ({
                  ...prev,
                  [activeBot.id]: !prev[activeBot.id],
                }))
              }
              onPermissionChange={(permission: PermissionMode) =>
                updateActiveBotInline({ permission })
              }
              onCompactSession={() => void handleCompactSession()}
              onNewChat={() => void handleNewChat()}
              onOpenBotSettings={() => setBotEditor({ open: true, mode: 'edit', focus: 'project' })}
              onOpenAccountsSettings={() => {
                setSettingsInitialSection('accounts')
                setSettingsOpen(true)
              }}
              onOpenTerminal={onOpenTerminal ? handleOpenTerminalForContext : undefined}
              onSend={() => handleSendMock()}
              files={chatFiles}
              onFilesChange={setChatFiles}
              onStop={handleStopStream}
            />
          </>
        ) : (
          <div style={{ margin: 'auto', textAlign: 'center', padding: '32px' }}>
            <h2 style={{ margin: '0 0 8px' }}>No bots yet</h2>
            <p className="gb-muted" style={{ margin: '0 0 16px' }}>
              Create your first bot to configure its avatar, instructions, and workspace.
            </p>
            <button
              type="button"
              className="gb-btn-accent"
              onClick={() => setBotEditor({ open: true, mode: 'create' })}
            >
              Create your first bot
            </button>
          </div>
        )}
            </main>

            {dock(
              <div className="gb-workspace-slot">
                {!prefs.rightCollapsed && <div
                  className="gb-resize-handle"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize right context panel"
                  tabIndex={0}
                  onMouseDown={startResize('right')}
                  onKeyDown={handleResizeKeyDown('right')}
                />}
                <RightPanel
                  {...rightPanelFrame()}
                  filesInUse={filesInUse}
                  collapsed={prefs.rightCollapsed || Boolean(conflictState.diff)}
                  key={JSON.stringify([activeBot?.id, activeBot?.updatedAt, activeBot?.workspacePath, activeBot?.permission])}
                  width={rightWidth}
                  visible={(chatVisible || Boolean(panelHost)) && !prefs.rightCollapsed}
                  bot={activeBot}
                  activeTasks={latestTools}
                  showBrowser={showBrowser}
                  onBrowserShown={browserShown}
                  delegatedTasks={privateTasks}
                  messages={activeMessages}
                  isMockMode={isMockMode}
                  projectName={projects.find((project) => project.projectId === activeBot?.projectId)?.name}
                  stats={activeSessionId ? sessionStats[activeSessionId] : undefined}
                  onCompact={() => void handleCompactSession()}
                  conversationTitle={activeBot && sessionsByBot[activeBot.id]?.find((session) => session.id === activeSessionId)?.title}
                  onSelectPrivateTask={(task) => {
                    beginNavigation()
                    clearTeamWorkspaceState()
                    setActiveTeamId(null)
                    setActivePrivateTaskId(task.teamRunId)
                  }}
                  onEditBot={() => setBotEditor({ open: true, mode: 'edit' })}
                  onOpenTerminal={onOpenTerminal ? handleOpenTerminalForContext : undefined}
                />
              </div>
            )}
        </>
      )}

      <DiffPreviewModal approval={diffApproval} onClose={() => setDiffApproval(null)} />
      {handoffSource&&handoffBot&&window.ghostBot&&createPortal(<HandoffDialog bridge={window.ghostBot} source={handoffBot}
        sessionId={handoffSource.sessionId} bots={bots} onHandOff={receiveHandoff} onClose={()=>setHandoffSource(null)}
        generate={handoffBot.permission==='read-only'&&['mock','mock-offline'].includes(handoffBot.runtimeId??'')&&handoffSession?.runtimeId===handoffBot.runtimeId&&!handoffSession?.activeRunId?generateHandoff:undefined}/>,document.body)}
      {createPortal(<SettingsModal
        open={settingsOpen}
        settings={settings}
        providers={providers}
        runtimeSnapshot={runtimeSnapshot}
        daemonHealth={health}
        bots={bots}
        teams={teams}
        activeBotId={activeBotId}
        currentProjectId={conflictProject ?? undefined}
        initialSection={settingsInitialSection}
        onUpdateSettings={handleUpdateSettings}
        onResetSettings={handleResetSettings}
        onRefreshRuntime={handleRefreshRuntime}
        onNavigateToBot={handleSelectBot}
        onNavigateToTeam={handleSelectTeam}
        onClose={() => {
          setSettingsOpen(false)
          setSettingsInitialSection('appearance')
        }}
      />, document.body)}
      <BotBrowserStatus bots={bots} onShow={(botId) => {
        if (botId !== activeBotId || activeTeamId) handleSelectBot(botId)
        setBrowserView('bot')
        setShowBrowser(true)
      }} />
      <ComputerStatus bots={bots} onShow={botId => { if (botId !== activeBotId || activeTeamId) handleSelectBot(botId); showPanelSection('computer'); updateAppearance({ rightCollapsed: false }) }} />
      <BotEditorModal
        open={botEditor.open}
        mode={botEditor.mode}
        initialBot={
          botEditor.mode === 'edit'
            ? (bots.find((b) => b.id === botEditor.botId) ?? activeBot)
            : null
        }
        projects={projects}
        initialProjectId={botEditor.mode === 'create' ? (botEditor.initialProjectId ?? null) : null}
        focus={botEditor.focus}
        isMockMode={isMockMode}
        runtimeSnapshot={runtimeSnapshot}
        providerCatalog={providerCatalog}
        canPickWorkspace={hasBridge}
        defaultPermission={settings.permissions.defaultPermissionMode}
        canImportSvg={true}
        onSaveCreate={handleCreateBot}
        onSaveEdit={handleEditBot}
        onDuplicate={handleDuplicateBot}
        onDelete={handleDeleteBot}
        countConversations={async (botId) => window.ghostBot ? (await listBotConversations(window.ghostBot, botId)).sessions.length : 0}
        groupNames={teams.filter((team) => botEditor.mode === 'edit' && !team.archivedAt && team.memberBotIds.includes(botEditor.botId ?? activeBot?.id ?? '')).map((team) => team.name)}
        onImportSvg={handleImportSvg}
        onPickWorkspace={handlePickWorkspace}
        onClose={() => setBotEditor((prev) => ({ ...prev, open: false, botId: null }))}
      />
      <TeamEditorModal
        open={teamEditor.open}
        mode={teamEditor.mode}
        initialTeam={
          teamEditor.mode === 'edit'
            ? (teams.find((t) => t.id === teamEditor.teamId) ?? activeTeam)
            : null
        }
        projects={projects}
        initialProjectId={teamEditor.mode === 'create' ? (teamEditor.initialProjectId ?? null) : null}
        bots={bots}
        isMockMode={isMockMode}
        runtimeSnapshot={runtimeSnapshot}
        providerCatalog={providerCatalog}
        onPermissionChange={(id, permission) => handleEditBot({ id, patch: { permission } })}
        onSaveCreate={handleCreateTeam}
        onSaveEdit={handleEditTeam}
        onArchive={handleArchiveTeam}
        onClose={() => setTeamEditor((prev) => ({ ...prev, open: false, teamId: null }))}
      />
    </div>
  )
}
