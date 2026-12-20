import { DiffText } from './DiffText.tsx'
import { useEffect, useState } from 'react'
import type {
  PrivateTaskChatRecord,
} from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Bot,
  Brain,
  Eye,
  FileCode2,
  FolderGit2,
  Globe,
  ListTodo,
  Loader2,
  PanelRight,
  Terminal,
} from 'lucide-react'
import type { ChatMessage, PendingApproval, ToolStep, WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { WorkspaceBrowserTab } from './workspace/WorkspaceBrowserTab.tsx'

export type ContextPanelSection = 'preview' | 'browser' | 'context'

export interface RightPanelProps {
  modelLabel?: string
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
  { id: 'preview', label: 'Preview', Icon: Eye },
  { id: 'browser', label: 'Browser', Icon: Globe },
  { id: 'context', label: 'Context', Icon: ListTodo },
]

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
  const canListSources = visible && section === 'context' && !isMockMode && !!botId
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
    'full-access': 'Full access',
  }[bot.permission] : undefined

  const artifacts = messages
    .filter((m): m is Extract<ChatMessage, { role: 'assistant' }> => m.role === 'assistant' && Boolean(m.approval))
    .map((m) => m.approval!)

  const selectedArtifact =
    artifacts.find((a) => a.id === selectedArtifactId) ?? artifacts[artifacts.length - 1] ?? null

  const resultSummaries = messages
    .filter(
      (m): m is Extract<ChatMessage, { role: 'assistant' }> =>
        m.role === 'assistant' && !m.streaming && m.text.trim().length > 0,
    )
    .slice(-3)
    .reverse()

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
            <div className="gb-section-label gb-icon-inline">
              <FileCode2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Artifact &amp; Diff Preview</span>
            </div>

            {artifacts.length === 0 ? (
              <div className="gb-preview-empty">
                <Eye size={20} strokeWidth={1.6} aria-hidden="true" />
                <p className="gb-muted">
                  Code diffs, file previews, and generated artifacts from this chat appear here.
                </p>
              </div>
            ) : (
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
            )}

            <hr className="gb-divider" />

            <div className="gb-section-label">Latest Summaries</div>
            {resultSummaries.length === 0 ? (
              <p className="gb-muted" style={{ margin: '2px 0', fontSize: '12px' }}>
                No response summaries yet.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {resultSummaries.map((msg) => (
                  <div key={msg.id} className="gb-context-card">
                    <div className="gb-muted" style={{ fontSize: 11, marginBottom: 3 }}>
                      {msg.timestamp}
                    </div>
                    <p style={{ fontSize: 12, margin: 0, lineHeight: 1.45 }}>
                      {msg.text.length > 180 ? `${msg.text.slice(0, 180)}…` : msg.text}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {bot && (
              <>
                <hr className="gb-divider" />
                <div className="gb-context-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={36} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{bot.name}</div>
                    <div className="gb-muted" style={{ fontSize: 11.5 }}>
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
                      <Bot size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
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
                      {bot.workspacePath}
                    </p>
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

        {section === 'context' && (
          <div className="gb-context-section gb-conversation-context" role="tabpanel" aria-label="Conversation context">
            <div className="gb-context-intro">
              <h2>Conversation context</h2>
              <p className="gb-muted">Check the working folder, access settings, and reference material before you send.</p>
            </div>
            {!bot ? <p className="gb-muted">Select a bot to see its context.</p> : <>
              <section className="gb-inspector-card" aria-label="Chat scope">
                <div className="gb-section-label gb-icon-inline">
                  <FolderGit2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Chat scope</span>
                </div>
                <dl className="gb-context-details">
                  <div><dt>Conversation</dt><dd>{conversationTitle ?? bot.name}</dd></div>
                  {projectName && <div><dt>Project</dt><dd>{projectName}</dd></div>}
                  <div><dt>Working folder</dt><dd>{folder || 'No folder set'}</dd></div>
                  <div><dt>Selected access</dt><dd>{permission}</dd></div>
                </dl>
                <p className="gb-muted">Actual access depends on the provider and your approvals. Opening a folder here does not send it to AI.</p>
                <div className="gb-context-actions">
                  {onEditBot && <button type="button" className="gb-btn-outline" onClick={onEditBot}>Edit bot settings</button>}
                  {projectName && onOpenTerminal && (
                    <button type="button" className="gb-btn-outline" onClick={onOpenTerminal}>Open in Ghost Terminal</button>
                  )}
                </div>
              </section>

              <section className="gb-inspector-card" aria-label="Saved references">
                <div className="gb-section-label gb-icon-inline">
                  <Brain size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Saved references</span>
                </div>
                <p className="gb-muted">These are saved for this bot or its workspace. This is not a list of what was sent to AI.</p>
                {isMockMode ? <p className="gb-muted">Saved references are unavailable in offline preview.</p> : scopedSources ? <>
                  <dl className="gb-context-details">
                    <div><dt>Memory</dt><dd>{scopedSources.memoryTotal ?? 'Unavailable'}</dd></div>
                    <div><dt>Knowledge documents</dt><dd>{scopedSources.documentTotal ?? 'Unavailable'}</dd></div>
                  </dl>
                  {scopedSources.documents.length > 0 && (
                    <ul className="gb-context-references">
                      {scopedSources.documents.map((doc) => <li key={doc.id}>{doc.title}</li>)}
                    </ul>
                  )}
                </> : <p className="gb-muted" role="status">Checking saved references…</p>}
                {!isMockMode && <div className="gb-context-actions">
                  <button type="button" className="gb-btn-outline" disabled={!scopedSources} onClick={() => setSourcesRevision((current) => current + 1)}>Refresh references</button>
                  {onOpenMemorySettings && <button type="button" className="gb-btn-outline" onClick={onOpenMemorySettings}>Manage memory</button>}
                  {onOpenKnowledgeSettings && <button type="button" className="gb-btn-outline" onClick={onOpenKnowledgeSettings}>Manage documents</button>}
                </div>}
              </section>

              {(runningTasks.length > 0 || botDelegatedTasks.length > 0) && (
                <section className="gb-inspector-card" aria-label="In progress">
                  <div className="gb-section-label gb-icon-inline">
                    <ListTodo size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>In progress</span>
                  </div>
                  {runningTasks.map((task) => (
                    <div key={task.id} className="gb-task-card-row">
                      <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" aria-hidden="true" />
                      <span className="gb-task-card-label">{task.label}</span>
                    </div>
                  ))}
                  {botDelegatedTasks.map((task) => (
                    <div key={task.teamRunId} className="gb-context-card">
                      <strong>Delegated to this bot</strong>
                      <p>{task.objective}</p>
                      {onSelectPrivateTask && <button type="button" className="gb-btn-outline" onClick={() => onSelectPrivateTask(task)}>Open task chat</button>}
                    </div>
                  ))}
                </section>
              )}
            </>}
          </div>
        )}
      </div>
    </aside>
  )
}
