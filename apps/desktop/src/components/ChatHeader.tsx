import { useEffect, useRef, useState } from 'react'
import type { AppInfoResponse, RuntimeSnapshot, SessionRecord } from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Archive,
  Bell,
  Check,
  CheckCheck,
  Ellipsis,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  SquarePen,
  X,
  Zap,
} from 'lucide-react'
import {
  EMPTY_PROVIDER_CATALOG,
  listProviderNotifications,
  resolveProviderEntry,
  type LiveProviderCatalog,
} from '../state/providerCatalog.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface ChatHeaderProps {
  bot: WorkspaceBot | null
  leftCollapsed: boolean
  rightCollapsed: boolean
  isMockMode: boolean
  isStreaming?: boolean
  runtimeSnapshot?: RuntimeSnapshot | null
  providerCatalog?: LiveProviderCatalog
  appInfo?: AppInfoResponse | null
  fastMode?: boolean
  onToggleFastMode?: () => void
  sessions?: SessionRecord[]
  activeSessionId?: string | null
  onSelectSession?: (sessionId: string) => void
  onNewChat?: () => void
  onRenameSession?: (sessionId: string, title: string) => Promise<void> | void
  onArchiveSession?: (sessionId: string) => Promise<void> | void
  onMarkSessionRead?: (sessionId: string) => Promise<void> | void
  onModelChange?: (modelId: string) => void
  onEffortChange?: (effort: string) => void
  onRefreshProviders?: () => Promise<void> | void
  onOpenAccountsSettings?: () => void
  onEditBot: () => void
  onToggleLeft: () => void
  onToggleRight: () => void
}

function formatRunIndicator(s: SessionRecord): string | null {
  if (s.activeRunId) return 'Running'
  if (s.unread) {
    if (s.lastCompletedRunStatus === 'failed') return 'Failed'
    if (s.lastCompletedRunStatus === 'awaiting_approval') return 'Approval'
    if (s.lastCompletedRunStatus === 'completed') return 'Done'
    return 'Unread'
  }
  return null
}

export function ChatHeader({
  bot,
  leftCollapsed,
  rightCollapsed,
  isMockMode,
  isStreaming = false,
  runtimeSnapshot = null,
  providerCatalog = EMPTY_PROVIDER_CATALOG,
  appInfo = null,
  fastMode = false,
  onToggleFastMode,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onRenameSession,
  onArchiveSession,
  onMarkSessionRead,
  onModelChange,
  onEffortChange,
  onRefreshProviders,
  onOpenAccountsSettings,
  onEditBot,
  onToggleLeft,
  onToggleRight,
}: ChatHeaderProps) {
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [refreshingProviders, setRefreshingProviders] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const notifRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setPopoverOpen(false)
    setEditingId(null)
  }, [bot?.id])

  useEffect(() => {
    if (!popoverOpen && !notifOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingId) {
          setEditingId(null)
        } else {
          setPopoverOpen(false)
          setNotifOpen(false)
        }
      }
    }
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPopoverOpen(false)
        setEditingId(null)
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [popoverOpen, notifOpen, editingId])

  const unreadSessionsCount = (sessions ?? []).filter(
    (s) => s.unread && s.id !== activeSessionId,
  ).length

  const submitRename = async (sessionId: string) => {
    const trimmed = editTitle.trim()
    if (!trimmed || !onRenameSession) {
      setEditingId(null)
      return
    }
    setBusyId(sessionId)
    try {
      await onRenameSession(sessionId, trimmed)
      setEditingId(null)
    } finally {
      setBusyId(null)
    }
  }

  const providerEntry = bot
    ? resolveProviderEntry(bot.runtimeId, isMockMode, runtimeSnapshot, providerCatalog)
    : null
  const availableModels = providerEntry?.models ?? []
  const activeModel =
    availableModels.find((m) => m.id === bot?.modelId) ??
    availableModels[0] ??
    { id: bot?.modelId ?? '', label: bot?.modelId ?? '', efforts: [] }
  const supportsFast = Boolean(
    (isMockMode || bot?.runtimeId === 'codex') &&
      activeModel.serviceTiers?.includes('fast'),
  )
  const providerRows = listProviderNotifications(isMockMode, runtimeSnapshot, providerCatalog)
  const connectedCount = providerRows.filter((p) => p.ready).length

  return (
    <header className="gb-chat-header">
      {leftCollapsed && (
        <IconButton
          label="Expand left sidebar"
          onClick={onToggleLeft}
          pressed={!leftCollapsed}
        >
          <PanelLeft size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>
      )}
      {bot ? (
        <>
          <button
            type="button"
            className="gb-chat-header-bot"
            onClick={onEditBot}
            title={`${bot.name} (${formatProviderLabel(bot.runtimeId)})`}
          >
            <BotAvatar
              config={bot.avatar}
              status={bot.avatarStatus}
              size={28}
              label={`${bot.name} avatar`}
            />
            <strong className="gb-chat-header-title">{bot.name}</strong>
          </button>
          {onNewChat && (
            <IconButton
              label="New conversation"
              title="New conversation (/new)"
              onClick={onNewChat}
            >
              <Plus size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </IconButton>
          )}
          <div style={{ flex: 1 }} />
          {sessions && sessions.length > 1 && onSelectSession && (
            <div className="gb-conv-popover-wrap" ref={wrapRef}>
              <select
                aria-label="Conversation session"
                value={activeSessionId ?? sessions[0]?.id ?? ''}
                onChange={(e) => onSelectSession(e.target.value)}
                style={{
                  maxWidth: 160,
                  height: 28,
                  fontSize: 12,
                  borderRadius: 6,
                  border: '1px solid var(--gb-border)',
                  background: 'var(--gb-surface)',
                  color: 'var(--gb-text)',
                  padding: '0 8px',
                }}
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.unread && s.id !== activeSessionId ? `• ${s.title}` : s.title}
                  </option>
                ))}
              </select>
              <IconButton
                label="Manage conversations"
                title="Manage conversations"
                pressed={popoverOpen}
                active={popoverOpen}
                onClick={() => setPopoverOpen((v) => !v)}
              >
                <MessageSquare size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
              </IconButton>
              {unreadSessionsCount > 0 && (
                <span
                  className="gb-unread-pill"
                  aria-label={`${unreadSessionsCount} unread conversation${unreadSessionsCount === 1 ? '' : 's'}`}
                >
                  {unreadSessionsCount}
                </span>
              )}
              {popoverOpen && (
                <div
                  className="gb-conv-popover"
                  role="dialog"
                  aria-label="Conversations"
                >
                  <div className="gb-conv-popover-head">
                    <span>Conversations ({sessions.length})</span>
                    {onNewChat && (
                      <button
                        type="button"
                        className="gb-btn-outline gb-icon-inline"
                        style={{ fontSize: 11.5, padding: '2px 8px' }}
                        onClick={() => {
                          onNewChat()
                          setPopoverOpen(false)
                        }}
                      >
                        <SquarePen size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        <span>New</span>
                      </button>
                    )}
                  </div>
                  <div className="gb-conv-list" role="list">
                    {sessions.map((s) => {
                      const isActive = s.id === activeSessionId
                      const isEditing = editingId === s.id
                      const indicator = formatRunIndicator(s)
                      const isBusy = busyId === s.id

                      return (
                        <div
                          key={s.id}
                          role="listitem"
                          className={`gb-conv-item${isActive ? ' active' : ''}`}
                          data-session-id={s.id}
                        >
                          {isEditing ? (
                            <form
                              style={{ display: 'flex', gap: 4, flex: 1, minWidth: 0 }}
                              onSubmit={(e) => {
                                e.preventDefault()
                                void submitRename(s.id)
                              }}
                            >
                              <input
                                type="text"
                                value={editTitle}
                                maxLength={120}
                                aria-label="Rename conversation"
                                onChange={(e) => setEditTitle(e.target.value)}
                                autoFocus
                                style={{ flex: 1, minWidth: 0, fontSize: 12, padding: '3px 6px' }}
                              />
                              <IconButton label="Save title" type="submit" disabled={isBusy}>
                                <Check size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              </IconButton>
                              <IconButton
                                label="Cancel rename"
                                onClick={() => setEditingId(null)}
                                disabled={isBusy}
                              >
                                <X size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              </IconButton>
                            </form>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="gb-conv-select"
                                onClick={() => {
                                  onSelectSession(s.id)
                                  setPopoverOpen(false)
                                }}
                              >
                                <span className="gb-conv-title">
                                  {s.unread && !isActive && <span className="gb-conv-dot" />}
                                  {s.title}
                                </span>
                                {indicator && (
                                  <span className="gb-badge" style={{ fontSize: 10 }}>
                                    {indicator}
                                  </span>
                                )}
                              </button>
                              <div className="gb-conv-actions">
                                {s.unread && onMarkSessionRead && (
                                  <IconButton
                                    label={`Mark ${s.title} read`}
                                    title="Mark read"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyId(s.id)
                                      try {
                                        await onMarkSessionRead(s.id)
                                      } finally {
                                        setBusyId(null)
                                      }
                                    }}
                                  >
                                    <CheckCheck size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                  </IconButton>
                                )}
                                {onRenameSession && (
                                  <IconButton
                                    label={`Rename ${s.title}`}
                                    title="Rename"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setEditingId(s.id)
                                      setEditTitle(s.title)
                                    }}
                                  >
                                    <Pencil size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                  </IconButton>
                                )}
                                {onArchiveSession && (
                                  <IconButton
                                    label={`Archive ${s.title}`}
                                    title="Archive"
                                    disabled={isBusy}
                                    onClick={async () => {
                                      setBusyId(s.id)
                                      try {
                                        await onArchiveSession(s.id)
                                      } finally {
                                        setBusyId(null)
                                      }
                                    }}
                                  >
                                    <Archive size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                  </IconButton>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
          {onModelChange && onEffortChange && (
            <div className="gb-header-model-pill" aria-label="Provider model and reasoning">
              <span
                className={`gb-provider-status-dot${providerEntry?.ready ? ' ready' : ''}`}
                title={providerEntry?.detail ?? ''}
                aria-hidden="true"
              />
              <span className="gb-header-provider-tag">
                {formatProviderLabel(bot.runtimeId)}
              </span>
              <select
                aria-label="Model"
                value={bot.modelId}
                disabled={isStreaming || availableModels.length === 0}
                onChange={(e) => onModelChange(e.target.value)}
              >
                {availableModels.length === 0 ? (
                  <option value={bot.modelId}>{bot.modelId} ({providerEntry?.statusText ?? 'No models'})</option>
                ) : (
                  <>
                    {!availableModels.some((m) => m.id === bot.modelId) && (
                      <option value={bot.modelId}>{bot.modelId} (Unavailable)</option>
                    )}
                    {availableModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </>
                )}
              </select>
              {activeModel.efforts.length > 0 && (
                <>
                  <span className="gb-header-model-sep" aria-hidden="true">·</span>
                  <select
                    aria-label="Reasoning effort"
                    value={activeModel.efforts.includes(bot.effort) ? bot.effort : activeModel.efforts[0]}
                    disabled={isStreaming}
                    onChange={(e) => onEffortChange(e.target.value)}
                  >
                    {activeModel.efforts.map((eff) => (
                      <option key={eff} value={eff}>
                        {eff.charAt(0).toUpperCase() + eff.slice(1)}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {supportsFast && onToggleFastMode && (
                <button
                  type="button"
                  className={`gb-fast-pill${fastMode ? ' active' : ''}`}
                  aria-pressed={fastMode}
                  title="Toggle ChatGPT Fast service tier"
                  disabled={isStreaming}
                  onClick={onToggleFastMode}
                >
                  <Zap size={11} strokeWidth={2.2} aria-hidden="true" />
                  <span>Fast</span>
                </button>
              )}
            </div>
          )}
          <IconButton
            label="Edit bot"
            title="Edit bot configuration"
            onClick={onEditBot}
          >
            <Ellipsis size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        </>
      ) : (
        <>
          <strong className="gb-chat-header-title">No bot selected</strong>
          <div style={{ flex: 1 }} />
        </>
      )}

      <div className="gb-notif-wrap" ref={notifRef}>
        <IconButton
          label="Provider status and updates"
          title="Providers, Usage & App Updates"
          pressed={notifOpen}
          active={notifOpen}
          onClick={() => setNotifOpen((prev) => !prev)}
        >
          <Bell size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>
        {!isMockMode && connectedCount > 0 && (
          <span className="gb-notif-dot" aria-hidden="true" />
        )}
        {notifOpen && (
          <div className="gb-notif-popover" role="dialog" aria-label="Providers, usage and updates">
            <div className="gb-notif-head">
              <div>
                <strong>
                  Ghost Bot v{appInfo?.version && appInfo.version !== '0.0.0' ? appInfo.version : '0.2.0-dev'}
                </strong>
                <div className="gb-muted" style={{ fontSize: 11 }}>
                  {appInfo ? `${appInfo.platform} · ${appInfo.arch} · ${appInfo.sandboxed ? 'Sandboxed' : 'Desktop'}` : 'Local workspace'}
                </div>
              </div>
              {onRefreshProviders && (
                <IconButton
                  label="Refresh providers and usage"
                  title="Check provider status & usage"
                  disabled={refreshingProviders}
                  onClick={async () => {
                    setRefreshingProviders(true)
                    try {
                      await onRefreshProviders()
                    } finally {
                      setRefreshingProviders(false)
                    }
                  }}
                >
                  <RefreshCw
                    size={14}
                    strokeWidth={ICON_STROKE}
                    className={refreshingProviders ? 'gb-spin' : undefined}
                    aria-hidden="true"
                  />
                </IconButton>
              )}
            </div>

            {runtimeSnapshot && runtimeSnapshot.usageWindows.length > 0 && (
              <div className="gb-notif-section">
                <div className="gb-section-label" style={{ marginBottom: 4 }}>
                  Codex / ChatGPT Quota
                </div>
                {runtimeSnapshot.usageWindows.map((win) => (
                  <div key={win.label} className="gb-notif-row">
                    <span>{win.label}</span>
                    <span className="gb-badge">
                      {win.usedPercent !== null ? `${Math.round(win.usedPercent)}% used` : 'Unknown'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="gb-notif-section">
              <div className="gb-section-label" style={{ marginBottom: 4 }}>
                Providers ({connectedCount}/{providerRows.length} ready)
              </div>
              <div className="gb-notif-providers">
                {providerRows.map((p) => (
                  <div key={p.runtimeId} className="gb-notif-row" title={p.detail}>
                    <span className="gb-icon-inline" style={{ gap: 6 }}>
                      <span className={`gb-provider-status-dot${p.ready ? ' ready' : ''}`} aria-hidden="true" />
                      <span>{p.label}</span>
                    </span>
                    <span className="gb-muted" style={{ fontSize: 11 }}>{p.statusText}</span>
                  </div>
                ))}
              </div>
            </div>

            {onOpenAccountsSettings && (
              <button
                type="button"
                className="gb-btn-outline"
                style={{ width: '100%', fontSize: 12, marginTop: 6 }}
                onClick={() => {
                  setNotifOpen(false)
                  onOpenAccountsSettings()
                }}
              >
                Manage accounts &amp; models
              </button>
            )}
          </div>
        )}
      </div>

      <IconButton
        label={rightCollapsed ? 'Open context panel' : 'Close context panel'}
        onClick={onToggleRight}
        active={!rightCollapsed}
        pressed={!rightCollapsed}
      >
        <PanelRight size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </IconButton>
    </header>
  )
}
