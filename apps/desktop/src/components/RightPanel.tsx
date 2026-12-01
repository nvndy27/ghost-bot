import { useState } from 'react'
import type { RoutineRecordDto, RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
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
import type { ChatMessage, ToolStep, WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export type ContextPanelSection = 'tasks' | 'artifacts' | 'memory' | 'bot'

export interface RightPanelProps {
  width: number
  bot: WorkspaceBot | null
  activeTasks: ToolStep[]
  messages?: ChatMessage[]
  runtimeSnapshot: RuntimeSnapshot | null
  isMockMode: boolean
  routines?: RoutineRecordDto[]
  unreadRoutineNotifications?: number
  onOpenRoutines?: () => void
  onOpenMemorySettings?: () => void
  onOpenKnowledgeSettings?: () => void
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
  messages = [],
  runtimeSnapshot,
  isMockMode,
  routines,
  unreadRoutineNotifications = 0,
  onOpenRoutines,
  onOpenMemorySettings,
  onOpenKnowledgeSettings,
  onEditBot,
  onOpenTerminal,
  onRefreshUsage,
  onReconnectRuntime,
  onCollapse,
}: RightPanelProps) {
  const [section, setSection] = useState<ContextPanelSection>('tasks')

  const artifacts = messages
    .filter((m): m is Extract<ChatMessage, { role: 'assistant' }> => m.role === 'assistant' && Boolean(m.approval))
    .map((m) => ({
      id: m.approval!.id,
      title: m.approval!.title,
      description: m.approval!.diffTitle || m.approval!.description,
      status: m.approval!.decision,
    }))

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
              <span>Tasks</span>
            </div>
            {activeTasks.length === 0 ? (
              <p className="gb-muted" style={{ margin: '4px 0', fontSize: '12.5px' }}>
                No active tasks in this conversation.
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
                      <span className="gb-badge">{art.status}</span>
                    </div>
                    {art.description && (
                      <p className="gb-muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                        {art.description}
                      </p>
                    )}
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
            <p className="gb-muted" style={{ fontSize: 12.5, margin: '4px 0 10px' }}>
              Manage persistent bot memory and scoped knowledge documents in Settings.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {onOpenMemorySettings && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  style={{ fontSize: 12, justifyContent: 'flex-start' }}
                  onClick={onOpenMemorySettings}
                >
                  Open Memory settings
                </button>
              )}
              {onOpenKnowledgeSettings && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  style={{ fontSize: 12, justifyContent: 'flex-start' }}
                  onClick={onOpenKnowledgeSettings}
                >
                  Open Knowledge settings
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
