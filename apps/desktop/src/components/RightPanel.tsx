import { DiffText } from './DiffText.tsx'
import { openFileRefEvent } from '../state/fileRef.ts'
import { moveTab, requestWorkspace, type InspectorTabName } from '../workspace/workspaceEvents.ts'
import { PanelFold } from './PanelFold.tsx'
import { ProjectTerminals } from './ProjectTerminals.tsx'
import { useEffect, useState } from 'react'
import type {
  PrivateTaskChatRecord,
} from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Bot,
  Check,
  CircleAlert,
  Minus,
  FileText,
  Brain,
  Eye,
  FileCode2,
  Globe,
  Loader2,
  PanelRight,
  GitBranch,
  FolderOpen,
  History,
} from 'lucide-react'
import type { ChatMessage, PendingApproval, ToolStep, WorkspaceBot } from '../types/workspace.ts'
import { ProjectStatus } from './ProjectStatus.tsx'
import { ProjectChanges } from './ProjectChanges.tsx'
import type { SessionStats } from '../state/sessionStats.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { WorkspaceBrowserTab } from './workspace/WorkspaceBrowserTab.tsx'

export type ContextPanelSection = 'preview' | 'browser' | 'git' | 'files' | 'sessions'

export interface RightPanelProps {
  modelLabel?: string
  stats?: SessionStats
  onCompact?: () => void
  width: number
  visible?: boolean
  bot: WorkspaceBot | null
  projectName?: string
  conversationTitle?: string
  activeTasks: ToolStep[]
  /** A link was just opened in the Browser. */
  showBrowser?: boolean
  onBrowserShown?: () => void
  delegatedTasks?: PrivateTaskChatRecord[]
  messages?: ChatMessage[]
  isMockMode: boolean
  onOpenMemorySettings?: () => void
  onOpenKnowledgeSettings?: () => void
  onSelectPrivateTask?: (task: PrivateTaskChatRecord) => void
  onReviewDiff?: (approval: PendingApproval) => void
  onEditBot?: () => void
  onOpenTerminal?: (terminalId?: string) => void
  onCollapse?: () => void
}

const SECTIONS: readonly { id: ContextPanelSection; label: string; Icon: typeof Eye }[] = [
  { id: 'preview', label: 'Details', Icon: Eye },
  { id: 'browser', label: 'Browser', Icon: Globe },
]

let lastSection: ContextPanelSection = 'preview'

/** The panel's open tab, shared by the bot and the group panel and kept while it moves between modes. */
export function usePanelSection() {
  const [section, setSectionState] = useState<ContextPanelSection>(() => lastSection)
  return [section, (next: ContextPanelSection) => { lastSection = next; setSectionState(next) }] as const
}

export const TERMINAL_SECTIONS = [
  { id: 'git', label: 'Git', Icon: GitBranch, tab: 'Changes' },
  { id: 'files', label: 'Files', Icon: FolderOpen, tab: 'Files' },
  { id: 'sessions', label: 'Sessions', Icon: History, tab: 'Sessions' },
] as const

/** A place in the chat's panel where Terminal draws its inspector body for this tab and project. */
/** Details, Browser, then Terminal's Git, Files and Sessions: the same row for a bot and a group. */
export function PanelTabs({ section, onSelect }: { section: ContextPanelSection; onSelect: (next: ContextPanelSection) => void }) {
  const tabs = [...SECTIONS, ...(window.ghostBot?.listWorkspaceRuntimes ? TERMINAL_SECTIONS : [])]
  return <div className="gb-context-tabs" role="tablist" aria-label="Inspector sections"
    onKeyDown={event => moveTab(event, tabs.map(tab => tab.id), section, 'gb-panel-tab-', onSelect)}>
    {tabs.map(({ id, label, Icon }) => (
      <button key={id} id={`gb-panel-tab-${id}`} type="button" role="tab" aria-selected={section === id} title={label}
        tabIndex={section === id ? 0 : -1}
        className={`gb-context-tab${section === id ? ' active' : ''}`} onClick={() => onSelect(id)}>
        <Icon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
        <span>{label}</span>
      </button>
    ))}
  </div>
}

export function TerminalSection({ tab, projectId, focusPath }: { tab: InspectorTabName; projectId?: string | null; focusPath?: string }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!slot) return
    requestWorkspace({ kind: 'embed', slot, tab, projectId, focusPath })
    return () => requestWorkspace({ kind: 'embed', slot: null })
  }, [slot, tab, projectId, focusPath])
  return <div ref={setSlot} className="gb-terminal-section" />
}

const formatTokens = (value: number) => value >= 1_000_000 ? `${+(value / 1_000_000).toFixed(1)}M` : value >= 1000 ? `${+(value / 1000).toFixed(1)}k` : String(value)

export function RightPanel({
  width,
  visible = true,
  bot,
  projectName,
  conversationTitle,
  activeTasks,
  delegatedTasks = [],
  messages = [],
  isMockMode,
  onOpenMemorySettings,
  onOpenKnowledgeSettings,
  onSelectPrivateTask,
  onReviewDiff,
  onEditBot,
  onOpenTerminal,
  onCollapse,
  modelLabel,
  stats,
  onCompact,
  showBrowser,
  onBrowserShown,
}: RightPanelProps) {
  // Kept across remounts: the panel moves between Chat and Split/Terminal.
  const [section, setSection] = usePanelSection()
  const [gitFocus, setGitFocus] = useState<{ path?: string }>({})
  const openGit = (path?: string) => { setGitFocus({ path }); setSection('git') }
  const hasGitTab = Boolean(window.ghostBot?.listWorkspaceRuntimes)
  // A file clicked in a reply opens in Files; Terminal's Files body does the opening.
  useEffect(() => {
    const show = () => setSection('files')
    window.addEventListener(openFileRefEvent, show)
    return () => window.removeEventListener(openFileRefEvent, show)
  }, [setSection])
  useEffect(() => {
    if (!showBrowser) return
    setSection('browser')
    onBrowserShown?.()
  }, [showBrowser, onBrowserShown])
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null)
  const [sources, setSources] = useState<{
    botId: string
    memoryTotal: number | null
    documents: { id: string; title: string }[]
    documentTotal: number | null
  } | null>(null)

  const [sourcesRevision, setSourcesRevision] = useState(0)
  const botId = bot?.id
  const canListSources = visible && section === 'preview' && !isMockMode && !!botId
  useEffect(() => {
    const bridge = window.ghostBot
    if (!canListSources || !botId || !bridge) return
    let active = true
    setSources(null)
    void Promise.allSettled([
      bridge.listMemories({ botId, limit: 1 }),
      bridge.listKnowledgeDocuments({ botId, limit: 3 }),
    ]).then(([memory, knowledge]) => {
      if (!active) return
      setSources({
        botId,
        memoryTotal: memory.status === 'fulfilled' ? memory.value.total : null,
        documents: knowledge.status === 'fulfilled' ? knowledge.value.documents.map(({ id, title }) => ({ id, title })) : [],
        documentTotal: knowledge.status === 'fulfilled' ? knowledge.value.total : null,
      })
    })
    return () => { active = false }
  }, [botId, canListSources, sourcesRevision])

  const scopedSources = sources?.botId === botId ? sources : null
  const botDelegatedTasks = botId
    ? delegatedTasks.filter((task) => task.assignedBotId === botId &&
      ['queued', 'running', 'pending', 'awaiting_approval', 'cancelling'].includes(task.status))
    : []
  const runningTasks = activeTasks.filter((task) => task.status === 'running')
  // A delegated task takes the closed line, so "Open task chat" is always in sight.
  const delegated = botDelegatedTasks.at(-1)
  const busyCount = runningTasks.length + botDelegatedTasks.length
  const latestTask = delegated ? `Delegated to this bot: ${delegated.objective}` : runningTasks.at(-1)?.label
  const folder = bot?.workspacePath.trim()
  const permission = bot ? {
    'read-only': 'Read only',
    'ask-approval': 'Ask before changes',
    workspace: 'Workspace auto',
    auto: 'Auto',
    'full-access': 'Full access',
  }[bot.permission] : undefined

  const artifacts = messages
    .filter((m): m is Extract<ChatMessage, { role: 'assistant' }> => m.role === 'assistant' && Boolean(m.approval))
    .map((m) => m.approval!)

  const selectedArtifact =
    artifacts.find((a) => a.id === selectedArtifactId) ?? artifacts[artifacts.length - 1] ?? null


  return (
    <aside
      className="gb-right-panel gb-context-panel"
      style={{ width: `${width}px` }}
      aria-label="Preview and browser panel"
      data-testid="chat-context-panel"
    >
      <div className="gb-right-panel-topbar">
        <PanelTabs section={section} onSelect={next => { setGitFocus({}); setSection(next) }} />
        {onCollapse && (
          <IconButton
            label="Close context panel"
            title="Hide panel"
            onClick={onCollapse}
          >
            <PanelRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        )}
      </div>

      <div className={section === 'preview' ? 'gb-context-body' : 'gb-context-body gb-context-body--flush'}>
        {section === 'preview' && (
          <div className="gb-context-section">
            {artifacts.length > 0 && <>
            <div className="gb-section-label gb-icon-inline">
              <FileCode2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Artifact &amp; Diff Preview</span>
            </div>

              <>
                {artifacts.length > 1 && (
                  <div className="gb-artifact-pills">
                    {artifacts.map((art) => (
                      <button
                        key={art.id}
                        type="button"
                        className={`gb-artifact-pill${selectedArtifact?.id === art.id ? ' active' : ''}`}
                        onClick={() => setSelectedArtifactId(art.id)}
                      >
                        {art.diffTitle || art.title}
                      </button>
                    ))}
                  </div>
                )}
                {selectedArtifact && (
                  <div className="gb-context-card gb-preview-card">
                    <div className="gb-preview-card-head">
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: 12.5 }}>
                          {selectedArtifact.diffTitle || selectedArtifact.title}
                        </strong>
                        {selectedArtifact.description && (
                          <div className="gb-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                            {selectedArtifact.description}
                          </div>
                        )}
                      </div>
                      <span className="gb-badge">{selectedArtifact.decision}</span>
                    </div>
                    {selectedArtifact.diffText && (
                      <DiffText text={selectedArtifact.diffText} className="gb-preview-code" />
                    )}
                    {onReviewDiff && selectedArtifact.diffText && (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        style={{ fontSize: 11.5, padding: '3px 9px', alignSelf: 'flex-start' }}
                        onClick={() => onReviewDiff(selectedArtifact)}
                      >
                        Open full diff modal
                      </button>
                    )}
                  </div>
                )}
              </>
            </>}

            {bot && (
              <>
                {artifacts.length > 0 && <hr className="gb-divider" />}
                <div className="gb-context-card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                  <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={36} />
                  <div style={{ minWidth: 0, flex: '1 1 140px' }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{bot.name}</div>
                    <div className="gb-muted" style={{ fontSize: 11.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                      title={`${formatProviderLabel(bot.runtimeId)} · ${modelLabel}`}>
                      {formatProviderLabel(bot.runtimeId)} · {modelLabel}
                    </div>
                  </div>
                  {onEditBot && (
                    <button
                      type="button"
                      className="gb-btn-outline"
                      style={{ fontSize: 11.5, padding: '3px 8px' }}
                      aria-label="Configure bot"
                      title="Configure bot"
                      onClick={onEditBot}
                    >
                      <Bot size={12} strokeWidth={ICON_STROKE} aria-hidden="true" /> Configure
                    </button>
                  )}
                </div>

                <section className="gb-scope" aria-label="Chat scope">
                  <PanelFold id="gb.chatPanel.project" title={projectName ?? 'Project'}>
                    <dl className="gb-context-details">
                      <div><dt>Conversation</dt><dd title={conversationTitle ?? bot.name}>{conversationTitle ?? bot.name}</dd></div>
                      <div><dt>Working folder</dt><dd className="gb-scope-folder" title={folder}>{folder && onOpenTerminal
                        ? <button type="button" className="gb-fact-link" aria-label="Open in Ghost Terminal" title={`${folder}\nOpen in Ghost Terminal`} onClick={() => onOpenTerminal()}>{folder}</button>
                        : folder || 'No folder set'}</dd></div>
                      <div><dt>Access</dt><dd>{permission}</dd></div>
                    </dl>
                    {bot.projectId && <ProjectStatus projectId={bot.projectId} onOpen={hasGitTab ? () => openGit() : onOpenTerminal && (() => onOpenTerminal())} />}
                    {bot.projectId && <ProjectChanges projectId={bot.projectId} refresh={stats?.activity.filter(item => item.done).length ?? 0}
                      onOpen={hasGitTab ? openGit : onOpenTerminal && (() => onOpenTerminal())} />}
                  </PanelFold>
                  {/* Beside the fold, not in its heading, so pressing it never opens or closes the card. */}
                  {!bot.projectId && bot.workspacePath === '~' && onEditBot
                    ? <button type="button" className="gb-btn-outline gb-scope-action" onClick={onEditBot}>Set project</button>
                    : null}
                </section>

                {bot.projectId && <ProjectTerminals projectId={bot.projectId} open={onOpenTerminal} />}

                <section className="gb-context-card" aria-label="Context window">
                  <div className="gb-card-head"><strong>Context window</strong>
                    {onCompact && stats?.contextTokens ? <button type="button" className="gb-btn-outline" onClick={onCompact}>Compact</button> : null}</div>
                  {stats?.contextTokens ? <>
                    {stats.contextWindow ? <span className="gb-context-meter" role="meter" aria-label="Context used" aria-valuemin={0} aria-valuemax={100}
                      aria-valuenow={Math.min(100, Math.round(stats.contextTokens * 100 / stats.contextWindow))}
                      data-full={stats.contextTokens >= stats.contextWindow * 0.8 || undefined}>
                      <i style={{ width: `${Math.min(100, stats.contextTokens * 100 / stats.contextWindow)}%` }} /></span> : null}
                    <p className="gb-muted">{formatTokens(stats.contextTokens)}{stats.contextWindow
                      ? ` of ${formatTokens(stats.contextWindow)} tokens · ${Math.min(100, Math.round(stats.contextTokens * 100 / stats.contextWindow))}%`
                      : ' tokens · this provider does not report the window size'}</p>
                  </> : <p className="gb-muted">Shows after the next reply.</p>}
                </section>

                {stats && stats.activity.length > 0 && <PanelFold id="gb.chatPanel.activity" title="Bot activity" hint={`last ${Math.min(10, stats.activity.length)}`}>
                  <ul className="gb-activity">
                    {stats.activity.slice(-10).reverse().map(item => <li key={item.id} title={item.summary || item.tool}>
                      {item.failed ? <CircleAlert size={12} className="gb-tool-failed" aria-label="Failed" /> : item.stopped ? <Minus size={12} aria-label="No result" /> : item.done ? <Check size={12} aria-label="Done" /> : <Loader2 size={12} className="gb-spin" aria-label="Running" />}
                      <span className="gb-activity-tool">{item.tool}</span><code>{item.summary}</code></li>)}
                  </ul>
                </PanelFold>}

                {/* Always here at the same height, so the cards below do not move when a step starts or ends. */}
                <section className="gb-progress" aria-label="In progress">
                  <PanelFold id="gb.chatPanel.progress" title="In progress" hint={busyCount ? String(busyCount) : undefined}
                    closedLine={<>
                      {latestTask && <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" aria-hidden="true" />}
                      <span title={latestTask}>{latestTask ?? 'Nothing running'}</span>{busyCount > 1 && <small>+{busyCount - 1}</small>}
                    </>}>
                    <ul className="gb-progress-list" tabIndex={0} aria-label="Running tasks">
                      {!busyCount && <li className="gb-muted">Nothing running</li>}
                      {botDelegatedTasks.map(task => <li key={task.teamRunId}>
                        <strong>Delegated to this bot</strong>
                        <p>{task.objective}</p>
                        {onSelectPrivateTask && <button type="button" className="gb-btn-outline" onClick={() => onSelectPrivateTask(task)}>Open task chat</button>}
                      </li>)}
                      {runningTasks.map(task => <li key={task.id} className="gb-task-card-row">
                        <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" aria-hidden="true" />
                        <span className="gb-task-card-label" title={task.label}>{task.label}</span>
                      </li>)}
                    </ul>
                  </PanelFold>
                  {delegated && onSelectPrivateTask && <button type="button" className="gb-btn-outline gb-progress-action" onClick={() => onSelectPrivateTask(delegated)}>Open task chat</button>}
                </section>


                <section className="gb-context-card" aria-label="Saved references">
                  <div className="gb-card-head"><strong>Memory and documents</strong></div>
                  {isMockMode ? <p className="gb-muted">Saved references are unavailable in offline preview.</p> : <div className="gb-saved">
                    <button type="button" aria-label="Manage memory" disabled={!onOpenMemorySettings} onClick={() => { setSourcesRevision(n => n + 1); onOpenMemorySettings?.() }}>
                      <Brain size={16} aria-hidden="true" /><strong>{scopedSources ? scopedSources.memoryTotal ?? '?' : '…'}</strong><span>Memories</span></button>
                    <button type="button" aria-label="Manage documents" disabled={!onOpenKnowledgeSettings} onClick={() => { setSourcesRevision(n => n + 1); onOpenKnowledgeSettings?.() }}>
                      <FileText size={16} aria-hidden="true" /><strong>{scopedSources ? scopedSources.documentTotal ?? '?' : '…'}</strong><span>Documents</span></button>
                  </div>}
                  {scopedSources && scopedSources.documents.length > 0 && <ul className="gb-context-references">
                    {scopedSources.documents.map((doc) => <li key={doc.id}>{doc.title}</li>)}
                  </ul>}
                </section>
              </>
            )}
          </div>
        )}

        {TERMINAL_SECTIONS.map(item => section === item.id && <TerminalSection key={item.id} tab={item.tab} projectId={bot?.projectId} focusPath={item.id === 'git' ? gitFocus.path : undefined} />)}

        {section === 'browser' && (
          <div className="gb-browser-drawer-wrap">
            <WorkspaceBrowserTab
              visible={visible && section === 'browser'}
              isMockMode={isMockMode}
            />
          </div>
        )}

      </div>
    </aside>
  )
}
