import { useEffect, useState } from 'react'
import type {
  KnowledgeDocumentDto,
  MemoryRecordDto,
  PrivateTaskChatRecord,
  RoutineRecordDto,
  RuntimeSnapshot,
} from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Bot,
  Brain,
  CalendarClock,
  ChartNoAxesColumn,
  Check,
  FileText,
  FolderGit2,
  ListTodo,
  Loader2,
  PanelRight,
  Plug,
  RefreshCw,
  Terminal,
} from 'lucide-react'
import { MOCK_ROUTINES, MOCK_TOOLS } from '../data/mockWorkspace.ts'
import type { ChatMessage, PendingApproval, ToolStep, WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export type ContextPanelSection = 'tasks' | 'artifacts' | 'memory' | 'bot'

export interface RightPanelProps {
  width: number
  bot: WorkspaceBot | null
  activeTasks: ToolStep[]
  delegatedTasks?: PrivateTaskChatRecord[]
  messages?: ChatMessage[]
  runtimeSnapshot: RuntimeSnapshot | null
  isMockMode: boolean
  routines?: RoutineRecordDto[]
  unreadRoutineNotifications?: number
  onOpenRoutines?: () => void
  onOpenMemorySettings?: () => void
  onOpenKnowledgeSettings?: () => void
  onSelectPrivateTask?: (task: PrivateTaskChatRecord) => void
  onReviewDiff?: (approval: PendingApproval) => void
  onEditBot?: () => void
  onOpenTerminal?: () => void
  onRefreshUsage?: () => void
  onReconnectRuntime?: () => void
  onCollapse: () => void
}

const SECTIONS: readonly { id: ContextPanelSection; label: string }[] = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'artifacts', label: 'Artifacts' },
  { id: 'memory', label: 'Memory' },
  { id: 'bot', label: 'Bot info' },
]

export function RightPanel({
  width,
  bot,
  activeTasks,
  delegatedTasks = [],
  messages = [],
  runtimeSnapshot,
  isMockMode,
  routines,
  unreadRoutineNotifications = 0,
  onOpenRoutines,
  onOpenMemorySettings,
  onOpenKnowledgeSettings,
  onSelectPrivateTask,
  onReviewDiff,
  onEditBot,
  onOpenTerminal,
  onRefreshUsage,
  onReconnectRuntime,
  onCollapse,
}: RightPanelProps) {
  const [section, setSection] = useState<ContextPanelSection>('tasks')
  const [memories, setMemories] = useState<MemoryRecordDto[]>([])
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocumentDto[]>([])
  const [memoryLoading, setMemoryLoading] = useState(false)

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.ghostBot : undefined
    if (section !== 'memory' || !bot || !bridge) return
    let active = true
    setMemoryLoading(true)
    void Promise.all([
      bridge.listMemories({ botId: bot.id, limit: 8 }).then((res) => res.records).catch(() => []),
      bridge.listKnowledgeDocuments({ botId: bot.id, limit: 8 }).then((res) => res.documents).catch(() => []),
    ]).then(([memRows, docRows]) => {
      if (!active) return
      setMemories(memRows)
      setKnowledgeDocs(docRows)
      setMemoryLoading(false)
    })
    return () => {
      active = false
    }
  }, [section, bot])

  const botDelegatedTasks = bot
    ? delegatedTasks.filter((t) => t.assignedBotId === bot.id)
    : []

  const artifacts = messages
    .filter((m): m is Extract<ChatMessage, { role: 'assistant' }> => m.role === 'assistant' && Boolean(m.approval))
    .map((m) => m.approval!)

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
      aria-label="Context panel"
      data-testid="chat-context-panel"
    >
      <div className="gb-context-panel-head">
        <div className="gb-context-panel-title">
          <strong>Context</strong>
          {bot && <span className="gb-muted">{bot.name}</span>}
        </div>
        <IconButton label="Close context panel" onClick={onCollapse}>
          <PanelRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>
      </div>

      <div className="gb-context-tabs" role="tablist" aria-label="Context sections">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={section === item.id}
            className={`gb-context-tab${section === item.id ? ' active' : ''}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="gb-context-body">
        {section === 'tasks' && (
          <div className="gb-context-section">
            <div className="gb-section-label gb-icon-inline">
              <ListTodo size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Tasks &amp; Delegation</span>
            </div>
            {activeTasks.length === 0 && botDelegatedTasks.length === 0 ? (
              <p className="gb-muted" style={{ margin: '4px 0', fontSize: '12.5px' }}>
                No active or delegated tasks in this conversation.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {activeTasks.map((t) => (
                  <div key={t.id} className="gb-task-card">
                    <div className="gb-task-card-row">
                      <span
                        className={t.status === 'done' ? 'gb-tool-dot-done' : 'gb-tool-dot-running'}
                        aria-hidden="true"
                        style={{ display: 'inline-flex', alignItems: 'center' }}
                      >
                        {t.status === 'done' ? (
                          <Check size={ICON_SIZE.xs} strokeWidth={2.2} />
                        ) : (
                          <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" />
                        )}
                      </span>
                      <span className="gb-task-card-label">{t.label}</span>
                    </div>
                  </div>
                ))}
                {botDelegatedTasks.map((task) => (
                  <div key={task.teamRunId} className="gb-context-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5 }}>Delegated task</strong>
                      <span className="gb-badge">{task.status}</span>
                    </div>
                    <p className="gb-muted" style={{ fontSize: 12, margin: '4px 0 6px' }}>
                      {task.objective}
                    </p>
                    {task.errorMessage && (
                      <p style={{ fontSize: 12, margin: '0 0 6px', color: 'var(--gb-danger)' }}>
                        {task.errorMessage}
                      </p>
                    )}
                    {onSelectPrivateTask && (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        style={{ fontSize: 11.5, padding: '3px 8px' }}
                        onClick={() => onSelectPrivateTask(task)}
                      >
                        Open task chat
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {bot?.workspacePath && (
              <div className="gb-context-card" style={{ marginTop: 10 }}>
                <div className="gb-icon-inline" style={{ fontSize: 12.5, fontWeight: 500 }}>
                  <FolderGit2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Linked project</span>
                </div>
                <p className="gb-muted" style={{ fontSize: 12, margin: '4px 0 8px', overflowWrap: 'anywhere' }}>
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
          </div>
        )}

        {section === 'artifacts' && (
          <div className="gb-context-section">
            <div className="gb-section-label gb-icon-inline">
              <FileText size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Attachments &amp; Artifacts</span>
            </div>
            {artifacts.length === 0 ? (
              <p className="gb-muted" style={{ margin: '4px 0', fontSize: '12.5px' }}>
                No conversation artifacts or change previews yet.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {artifacts.map((art) => (
                  <div key={art.id} className="gb-context-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, alignItems: 'center' }}>
                      <strong style={{ fontSize: 12.5 }}>{art.title}</strong>
                      <span className="gb-badge">{art.decision}</span>
                    </div>
                    {(art.diffTitle || art.description) && (
                      <p className="gb-muted" style={{ fontSize: 12, margin: '4px 0 6px' }}>
                        {art.diffTitle || art.description}
                      </p>
                    )}
                    {onReviewDiff && art.diffText && (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        style={{ fontSize: 11.5, padding: '2px 8px' }}
                        onClick={() => onReviewDiff(art)}
                      >
                        Preview artifact
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <hr className="gb-divider" />

            <div className="gb-section-label">Recent Results &amp; Summaries</div>
            {resultSummaries.length === 0 ? (
              <p className="gb-muted" style={{ margin: '4px 0', fontSize: '12.5px' }}>
                No result summaries yet.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {resultSummaries.map((msg) => (
                  <div key={msg.id} className="gb-context-card">
                    <div className="gb-muted" style={{ fontSize: 11, marginBottom: 4 }}>
                      {msg.timestamp}
                    </div>
                    <p style={{ fontSize: 12, margin: 0 }}>
                      {msg.text.length > 180 ? `${msg.text.slice(0, 180)}…` : msg.text}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'memory' && (
          <div className="gb-context-section">
            <div className="gb-section-label gb-icon-inline">
              <Brain size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Memory &amp; Knowledge</span>
            </div>
            {memoryLoading ? (
              <p className="gb-muted" style={{ fontSize: 12 }}>Loading memory &amp; knowledge…</p>
            ) : (
              <>
                {memories.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                    <small className="gb-muted">Memory ({memories.length})</small>
                    {memories.map((m) => (
                      <div key={m.id} className="gb-context-card">
                        <div style={{ fontSize: 12, fontWeight: 500 }}>{m.category}</div>
                        <p className="gb-muted" style={{ fontSize: 11.5, margin: '3px 0 0' }}>
                          {m.content.length > 100 ? `${m.content.slice(0, 100)}…` : m.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
                {knowledgeDocs.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                    <small className="gb-muted">Knowledge documents ({knowledgeDocs.length})</small>
                    {knowledgeDocs.map((doc) => (
                      <div key={doc.id} className="gb-context-card">
                        <div style={{ fontSize: 12, fontWeight: 500 }}>{doc.title}</div>
                        <div className="gb-muted" style={{ fontSize: 11 }}>{doc.sourceType}</div>
                      </div>
                    ))}
                  </div>
                )}
                {memories.length === 0 && knowledgeDocs.length === 0 && (
                  <p className="gb-muted" style={{ fontSize: 12.5, margin: '4px 0 10px' }}>
                    {isMockMode
                      ? 'Persistent bot memory and knowledge documents appear here in live mode.'
                      : 'No memory or knowledge documents attached to this bot yet.'}
                  </p>
                )}
              </>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {onOpenMemorySettings && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  style={{ fontSize: 12, justifyContent: 'flex-start' }}
                  onClick={onOpenMemorySettings}
                >
                  Manage Memory in Settings
                </button>
              )}
              {onOpenKnowledgeSettings && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  style={{ fontSize: 12, justifyContent: 'flex-start' }}
                  onClick={onOpenKnowledgeSettings}
                >
                  Manage Knowledge in Settings
                </button>
              )}
            </div>
          </div>
        )}

        {section === 'bot' && (
          <div className="gb-context-section">
            {bot && (
              <>
                <div className="gb-context-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={36} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{bot.name}</div>
                    <div className="gb-muted" style={{ fontSize: 12 }}>
                      {formatProviderLabel(bot.runtimeId)} · {bot.modelId}
                    </div>
                  </div>
                </div>
                {bot.description && (
                  <p className="gb-muted" style={{ fontSize: 12.5, margin: '8px 0' }}>
                    {bot.description}
                  </p>
                )}
                {bot.instructions && (
                  <div className="gb-context-card" style={{ marginTop: 6 }}>
                    <div className="gb-section-label" style={{ marginTop: 0 }}>Instructions</div>
                    <p style={{ fontSize: 12, margin: 0, whiteSpace: 'pre-wrap' }}>
                      {bot.instructions.length > 260
                        ? `${bot.instructions.slice(0, 260)}…`
                        : bot.instructions}
                    </p>
                  </div>
                )}
                {onEditBot && (
                  <button
                    type="button"
                    className="gb-btn-outline gb-icon-inline"
                    style={{ marginTop: 8, width: '100%', justifyContent: 'center', fontSize: 12 }}
                    onClick={onEditBot}
                  >
                    <Bot size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Edit bot configuration</span>
                  </button>
                )}
              </>
            )}

            <hr className="gb-divider" />

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div className="gb-section-label gb-icon-inline" style={{ margin: 0 }}>
                  <CalendarClock size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Routines</span>
                  {unreadRoutineNotifications > 0 && (
                    <span className="gb-badge">{unreadRoutineNotifications} new</span>
                  )}
                </div>
                {onOpenRoutines && (
                  <button
                    type="button"
                    className="gb-btn-outline"
                    style={{ fontSize: 11, padding: '2px 7px' }}
                    onClick={onOpenRoutines}
                  >
                    Manage
                  </button>
                )}
              </div>
              {routines ? (
                routines.length === 0 ? (
                  <p className="gb-muted" style={{ fontSize: 12, margin: '4px 0' }}>No routines configured.</p>
                ) : (
                  routines.slice(0, 4).map((r) => (
                    <div key={r.id} className="gb-kv">
                      <span>{r.name}</span>
                      <span className="gb-badge">{r.enabled ? 'On' : 'Off'}</span>
                    </div>
                  ))
                )
              ) : (
                MOCK_ROUTINES.map((r) => (
                  <div key={r.id} className="gb-kv">
                    <span>{r.name}</span>
                    <span className="gb-badge">{r.schedule}</span>
                  </div>
                ))
              )}
            </div>

            <hr className="gb-divider" />

            <div>
              <div className="gb-section-label gb-icon-inline">
                <Plug size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Connected tools</span>
              </div>
              {MOCK_TOOLS.map((tool) => (
                <div key={tool.id} className="gb-kv">
                  <span>{tool.name}</span>
                  <span className="gb-muted">{isMockMode ? 'Mock' : tool.note}</span>
                </div>
              ))}
            </div>

            <hr className="gb-divider" />

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="gb-section-label gb-icon-inline" style={{ margin: 0 }}>
                  <ChartNoAxesColumn size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Account usage</span>
                </div>
                {!isMockMode && onRefreshUsage && (
                  <IconButton label="Refresh usage" onClick={onRefreshUsage} title="Refresh quota">
                    <RefreshCw size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  </IconButton>
                )}
              </div>
              {!isMockMode && runtimeSnapshot ? (
                <>
                  <div className="gb-kv">
                    <span>Status</span>
                    <span className="gb-muted">{runtimeSnapshot.status}</span>
                  </div>
                  {runtimeSnapshot.status !== 'available' && onReconnectRuntime && (
                    <button
                      type="button"
                      className="gb-btn-outline"
                      style={{ marginTop: 6, width: '100%', fontSize: 12 }}
                      onClick={onReconnectRuntime}
                    >
                      Reconnect Codex
                    </button>
                  )}
                </>
              ) : (
                <p className="gb-muted" style={{ fontSize: 12, margin: '4px 0' }}>
                  {isMockMode ? 'Mock quota preview' : 'Usage unknown'}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
