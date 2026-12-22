import { DiffText } from './DiffText.tsx'
import { useEffect, useState } from 'react'
import type {
  PrivateTaskChatRecord,
} from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Bot,
  Check,
  Eye,
  FileCode2,
  FolderGit2,
  Globe,
  Loader2,
  PanelRight,
  Terminal,
} from 'lucide-react'
import type { ChatMessage, PendingApproval, ToolStep, WorkspaceBot } from '../types/workspace.ts'
import { ProjectStatus } from './ProjectStatus.tsx'
import { ProjectChanges } from './ProjectChanges.tsx'
import { UsageList } from '../workspace/UsageMeter.tsx'
import type { SessionStats } from '../state/sessionStats.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { WorkspaceBrowserTab } from './workspace/WorkspaceBrowserTab.tsx'

export type ContextPanelSection = 'preview' | 'browser'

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
  delegatedTasks?: PrivateTaskChatRecord[]
  messages?: ChatMessage[]
  isMockMode: boolean
  onOpenMemorySettings?: () => void
  onOpenKnowledgeSettings?: () => void
  onSelectPrivateTask?: (task: PrivateTaskChatRecord) => void
  onReviewDiff?: (approval: PendingApproval) => void
  onEditBot?: () => void
  onOpenTerminal?: () => void
  onCollapse?: () => void
}

const SECTIONS: readonly { id: ContextPanelSection; label: string; Icon: typeof Eye }[] = [
  { id: 'preview', label: 'Details', Icon: Eye },
  { id: 'browser', label: 'Browser', Icon: Globe },
]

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
}: RightPanelProps) {
  const [section, setSection] = useState<ContextPanelSection>('preview')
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
        <div className="gb-context-tabs" role="tablist" aria-label="Inspector sections">
          {SECTIONS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              title={label}
              className={`gb-context-tab${section === id ? ' active' : ''}`}
              onClick={() => setSection(id)}
            >
              <Icon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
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

      <div className={section === 'browser' ? 'gb-context-body gb-context-body--flush' : 'gb-context-body'}>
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

                {bot.workspacePath && (
                  <div className="gb-context-card">
                    <div className="gb-icon-inline" style={{ fontSize: 12, fontWeight: 500 }}>
                      <FolderGit2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      <span>Linked project</span>
                    </div>
                    <p className="gb-muted" style={{ fontSize: 11.5, margin: '4px 0 8px', overflowWrap: 'anywhere' }}>
                      {bot.workspacePath === '~' ? 'No project linked' : bot.workspacePath}
                    </p>
                    {bot.projectId && <ProjectStatus projectId={bot.projectId} onOpen={onOpenTerminal} />}
                    {bot.projectId && <ProjectChanges projectId={bot.projectId} refresh={stats?.activity.filter(item => item.done).length ?? 0} onOpen={onOpenTerminal} />}
                    {bot.workspacePath === '~' && onEditBot && <button type="button" className="gb-btn-outline" style={{ width: '100%', fontSize: 12, marginBottom: 6 }} onClick={onEditBot}>Link a project</button>}
                    {onOpenTerminal && (
                      <button
                        type="button"
                        className="gb-btn-outline gb-icon-inline"
                        style={{ width: '100%', justifyContent: 'center', fontSize: 12 }}
                        onClick={onOpenTerminal}
                      >
                        <Terminal size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        <span>Open in Ghost Terminal</span>
                      </button>
                    )}
                  </div>
                )}

                <section className="gb-context-card" aria-label="Chat scope">
                  <dl className="gb-context-details">
                    <div><dt>Conversation</dt><dd>{conversationTitle ?? bot.name}</dd></div>
                    {projectName && <div><dt>Project</dt><dd>{projectName}</dd></div>}
                    <div><dt>Working folder</dt><dd>{folder || 'No folder set'}</dd></div>
                    <div><dt>Access</dt><dd>{permission}</dd></div>
                  </dl>
                </section>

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

                {stats && stats.activity.length > 0 && <section className="gb-context-card" aria-label="Bot activity">
                  <div className="gb-card-head"><strong>Bot activity</strong><span className="gb-muted">{stats.activity.length}</span></div>
                  <ul className="gb-activity">
                    {stats.activity.slice(-10).reverse().map(item => <li key={item.id} title={item.summary || item.tool}>
                      {item.done ? <Check size={12} aria-label="Done" /> : <Loader2 size={12} className="gb-spin" aria-label="Running" />}
                      <span className="gb-activity-tool">{item.tool}</span><code>{item.summary}</code></li>)}
                  </ul>
                </section>}

                {(runningTasks.length > 0 || botDelegatedTasks.length > 0) && (
                  <section className="gb-context-card" aria-label="In progress">
                    <div className="gb-card-head"><strong>In progress</strong></div>
                    {runningTasks.map((task) => (
                      <div key={task.id} className="gb-task-card-row">
                        <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" aria-hidden="true" />
                        <span className="gb-task-card-label">{task.label}</span>
                      </div>
                    ))}
                    {botDelegatedTasks.map((task) => (
                      <div key={task.teamRunId}>
                        <strong>Delegated to this bot</strong>
                        <p>{task.objective}</p>
                        {onSelectPrivateTask && <button type="button" className="gb-btn-outline" onClick={() => onSelectPrivateTask(task)}>Open task chat</button>}
                      </div>
                    ))}
                  </section>
                )}

                {!isMockMode && window.ghostBot && <section className="gb-context-card" aria-label="Plan usage">
                  <div className="gb-card-head"><strong>Plan usage</strong></div>
                  <UsageList bridge={window.ghostBot} />
                </section>}

                <section className="gb-context-card" aria-label="Saved references">
                  <div className="gb-card-head"><strong>Memory and documents</strong></div>
                  {isMockMode ? <p className="gb-muted">Saved references are unavailable in offline preview.</p> : scopedSources ? <>
                    <p className="gb-muted">{scopedSources.memoryTotal ?? '?'} memories · {scopedSources.documentTotal ?? '?'} documents</p>
                    {scopedSources.documents.length > 0 && <ul className="gb-context-references">
                      {scopedSources.documents.map((doc) => <li key={doc.id}>{doc.title}</li>)}
                    </ul>}
                  </> : <p className="gb-muted" role="status">Checking saved references…</p>}
                  {!isMockMode && <div className="gb-context-actions">
                    {onOpenMemorySettings && <button type="button" className="gb-btn-outline" onClick={() => { setSourcesRevision(n => n + 1); onOpenMemorySettings() }}>Manage memory</button>}
                    {onOpenKnowledgeSettings && <button type="button" className="gb-btn-outline" onClick={() => { setSourcesRevision(n => n + 1); onOpenKnowledgeSettings() }}>Manage documents</button>}
                  </div>}
                </section>
              </>
            )}
          </div>
        )}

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
