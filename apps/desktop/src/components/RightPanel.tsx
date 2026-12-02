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
  Eye,
  FileCode2,
  FolderGit2,
  Globe,
  ListTodo,
  Loader2,
  PanelRight,
  Plug,
  RefreshCw,
  Terminal,
} from 'lucide-react'
import { MOCK_ROUTINES, MOCK_TOOLS } from '../data/mockWorkspace.ts'
import { formatUsageWindowLabel } from '../state/providerCatalog.ts'
import type { ChatMessage, PendingApproval, ToolStep, WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { WorkspaceBrowserTab } from './workspace/WorkspaceBrowserTab.tsx'

export type ContextPanelSection = 'preview' | 'browser' | 'context'

export interface RightPanelProps {
  width: number
  visible?: boolean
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
  const [section, setSection] = useState<ContextPanelSection>('preview')
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null)
  const [memories, setMemories] = useState<MemoryRecordDto[]>([])
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDocumentDto[]>([])
  const [memoryLoading, setMemoryLoading] = useState(false)

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.ghostBot : undefined
    if (section !== 'context' || !bot || !bridge) return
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
                      <pre className="gb-preview-code">{selectedArtifact.diffText}</pre>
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
                      {formatProviderLabel(bot.runtimeId)} · {bot.modelId}
                    </div>
                  </div>
                  {onEditBot && (
                    <button
                      type="button"
                      className="gb-btn-outline"
                      style={{ fontSize: 11.5, padding: '3px 8px' }}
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
          <div className="gb-context-section">
            <div className="gb-inspector-card">
              <div className="gb-section-label gb-icon-inline" style={{ marginBottom: 6 }}>
                <ListTodo size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Tasks &amp; Delegation</span>
              </div>
              {activeTasks.length === 0 && botDelegatedTasks.length === 0 ? (
                <p className="gb-muted" style={{ margin: 0, fontSize: '12px' }}>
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
            </div>

            <div className="gb-inspector-card">
              <div className="gb-section-label gb-icon-inline" style={{ marginBottom: 6 }}>
                <Brain size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Memory &amp; Knowledge</span>
              </div>
              {memoryLoading ? (
                <p className="gb-muted" style={{ fontSize: 12, margin: '0 0 6px' }}>Loading memory &amp; knowledge…</p>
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
                    <p className="gb-muted" style={{ fontSize: 12, margin: '0 0 8px' }}>
                      {isMockMode
                        ? 'Persistent memory & knowledge appear in live mode.'
                        : 'No memory or knowledge documents attached yet.'}
                    </p>
                  )}
                </>
              )}
              <div style={{ display: 'flex', gap: '6px' }}>
                {onOpenMemorySettings && (
                  <button
                    type="button"
                    className="gb-btn-outline"
                    style={{ flex: 1, fontSize: 11.5, padding: '4px 8px' }}
                    onClick={onOpenMemorySettings}
                  >
                    Memory
                  </button>
                )}
                {onOpenKnowledgeSettings && (
                  <button
                    type="button"
                    className="gb-btn-outline"
                    style={{ flex: 1, fontSize: 11.5, padding: '4px 8px' }}
                    onClick={onOpenKnowledgeSettings}
                  >
                    Knowledge
                  </button>
                )}
              </div>
            </div>

            <div className="gb-inspector-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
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
                  <p className="gb-muted" style={{ fontSize: 12, margin: 0 }}>No routines configured.</p>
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

            <div className="gb-inspector-card">
              <div className="gb-section-label gb-icon-inline" style={{ marginBottom: 4 }}>
                <Plug size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Connected tools</span>
              </div>
              {isMockMode ? (
                MOCK_TOOLS.map((tool) => (
                  <div key={tool.id} className="gb-kv">
                    <span>{tool.name}</span>
                    <span className="gb-muted">Ready</span>
                  </div>
                ))
              ) : (
                <>
                  <div className="gb-kv">
                    <span>Workspace</span>
                    <span className="gb-muted">
                      {bot?.permission === 'workspace'
                        ? 'Auto write'
                        : bot?.permission === 'ask-approval'
                          ? 'Ask approval'
                          : 'Read only'}
                    </span>
                  </div>
                  <div className="gb-kv">
                    <span>Terminal</span>
                    <span className="gb-muted">Scoped</span>
                  </div>
                  <div className="gb-kv">
                    <span>Native MCP</span>
                    <span className="gb-muted">Policy gated</span>
                  </div>
                </>
              )}
            </div>

            <div className="gb-inspector-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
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
                    <span className="gb-muted">
                      {runtimeSnapshot.status}
                      {runtimeSnapshot.planType ? ` (${runtimeSnapshot.planType})` : ''}
                    </span>
                  </div>
                  {runtimeSnapshot.usageWindows.map((win) => (
                    <div key={win.label} className="gb-kv">
                      <span>{formatUsageWindowLabel(win.label)}</span>
                      <span className="gb-muted">
                        {win.usedPercent !== null ? `${Math.round(win.usedPercent)}% used` : 'Unknown'}
                      </span>
                    </div>
                  ))}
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
                <p className="gb-muted" style={{ fontSize: 12, margin: 0 }}>
                  {isMockMode ? 'Connect a provider in Settings for live quota' : 'Usage unknown'}
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
