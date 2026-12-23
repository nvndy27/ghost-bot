import { useEffect, useRef, useState } from 'react'
import type { AppInfoResponse, RuntimeSnapshot, SessionRecord } from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Activity,
  Archive,
  ArrowLeft,
  ArrowRight,
  Bell,
  Bot,
  Check,
  CheckCheck,
  ChevronDown,
  Ellipsis,
  FolderPlus,
  ListTodo,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  SquarePen,
  Terminal,
  Users,
  X,
} from 'lucide-react'
import {
  EMPTY_PROVIDER_CATALOG,
  formatUsageWindowLabel,
  listProviderNotifications,
  type LiveProviderCatalog,
} from '../state/providerCatalog.ts'
import type { BackgroundActivityItem } from '../state/promptQueue.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface ChatHeaderProps {
  bot: WorkspaceBot | null
  projectName?: string | null
  leftCollapsed: boolean
  rightCollapsed: boolean
  isMockMode: boolean
  runtimeSnapshot?: RuntimeSnapshot | null
  providerCatalog?: LiveProviderCatalog
  appInfo?: AppInfoResponse | null
  canGoBack?: boolean
  canGoForward?: boolean
  onGoBack?: () => void
  onGoForward?: () => void
  onCreateBot?: (projectId?: string | null) => void
  onCreateTeam?: (projectId?: string | null) => void
  onAddProject?: () => void
  sessions?: SessionRecord[]
  activeSessionId?: string | null
  onSelectSession?: (sessionId: string) => void
  onNewChat?: () => void
  onRenameSession?: (sessionId: string, title: string) => Promise<void> | void
  onArchiveSession?: (sessionId: string) => Promise<void> | void
  onMarkSessionRead?: (sessionId: string) => Promise<void> | void
  onRefreshProviders?: () => Promise<void> | void
  onOpenAccountsSettings?: () => void
  backgroundActivities?: BackgroundActivityItem[]
  onSelectBackgroundActivity?: (item: BackgroundActivityItem) => void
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
  projectName = null,
  leftCollapsed,
  rightCollapsed,
  isMockMode,
  runtimeSnapshot = null,
  providerCatalog = EMPTY_PROVIDER_CATALOG,
  appInfo = null,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  onCreateBot,
  onCreateTeam,
  onAddProject,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onRenameSession,
  onArchiveSession,
  onMarkSessionRead,
  onRefreshProviders,
  onOpenAccountsSettings,
  backgroundActivities = [],
  onSelectBackgroundActivity,
  onEditBot,
  onToggleLeft,
  onToggleRight,
}: ChatHeaderProps) {
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [refreshingProviders, setRefreshingProviders] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const createRef = useRef<HTMLDivElement | null>(null)
  const notifRef = useRef<HTMLDivElement | null>(null)
  const activityRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setPopoverOpen(false)
    setEditingId(null)
  }, [bot?.id])

  useEffect(() => {
    if (!popoverOpen && !notifOpen && !createMenuOpen && !activityOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingId) {
          setEditingId(null)
        } else {
          setPopoverOpen(false)
          setCreateMenuOpen(false)
          setNotifOpen(false)
          setActivityOpen(false)
        }
      }
    }
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPopoverOpen(false)
        setEditingId(null)
      }
      if (createRef.current && !createRef.current.contains(e.target as Node)) {
        setCreateMenuOpen(false)
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false)
      }
      if (activityRef.current && !activityRef.current.contains(e.target as Node)) {
        setActivityOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [popoverOpen, notifOpen, createMenuOpen, activityOpen, editingId])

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

  const providerRows = listProviderNotifications(isMockMode, runtimeSnapshot, providerCatalog)
  const connectedCount = providerRows.filter((p) => p.ready).length

  return (
    <header className="gb-chat-header gb-chat-header--antigravity">
      {/* Left navigation & create cluster */}
      <div className="gb-header-left">
        <IconButton
          label={leftCollapsed ? 'Show left sidebar' : 'Hide left sidebar'}
          title={leftCollapsed ? 'Show sidebar' : 'Hide sidebar'}
          onClick={onToggleLeft}
          pressed={!leftCollapsed}
        >
          <PanelLeft size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </IconButton>

        <div className="gb-header-nav-arrows">
          <IconButton
            label="Previous conversation"
            title="Back"
            disabled={!canGoBack}
            onClick={() => onGoBack?.()}
          >
            <ArrowLeft size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
          <IconButton
            label="Next conversation"
            title="Forward"
            disabled={!canGoForward}
            onClick={() => onGoForward?.()}
          >
            <ArrowRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        </div>

        {(onCreateBot || onCreateTeam || onNewChat || onAddProject) && (
          <div className="gb-header-create-wrap" ref={createRef}>
            <IconButton
              label="New conversation"
              title="New conversation or bot"
              pressed={createMenuOpen}
              active={createMenuOpen}
              onClick={() => setCreateMenuOpen((prev) => !prev)}
            >
              <Plus size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </IconButton>
            {createMenuOpen && (
              <div className="gb-popover-menu gb-popover-menu--left" role="menu" aria-label="Create">
                {bot && onNewChat && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCreateMenuOpen(false)
                      onNewChat()
                    }}
                  >
                    <SquarePen size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>New thread with {bot.name}</span>
                  </button>
                )}
                {onCreateBot && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCreateMenuOpen(false)
                      onCreateBot(bot?.projectId ?? null)
                    }}
                  >
                    <Bot size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>{bot?.projectId && projectName ? `New bot in ${projectName}` : 'New personal bot'}</span>
                  </button>
                )}
                {onCreateTeam && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCreateMenuOpen(false)
                      onCreateTeam(bot?.projectId ?? null)
                    }}
                  >
                    <Users size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>{bot?.projectId && projectName ? `New team in ${projectName}` : 'New personal team'}</span>
                  </button>
                )}
                {onAddProject && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setCreateMenuOpen(false)
                      onAddProject()
                    }}
                  >
                    <FolderPlus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Add project folder</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Centered Breadcrumb / Bot Title */}
      <div className="gb-header-center">
        {bot ? (
          <div className="gb-header-title-group">
            <button
              type="button"
              className="gb-chat-header-bot"
              onClick={onEditBot}
              title={`${bot.name} (${formatProviderLabel(bot.runtimeId)})`}
            >
              <BotAvatar
                config={bot.avatar}
                status={bot.avatarStatus}
                size={26}
                label={`${bot.name} avatar`}
              />
              {projectName && (
                <>
                  <span className="gb-header-project-crumb">{projectName}</span>
                  <span className="gb-header-slash" aria-hidden="true">/</span>
                </>
              )}
              <strong className="gb-chat-header-title">{bot.name}</strong>
            </button>

            {sessions && sessions.length > 1 && onSelectSession && (
              <div className="gb-conv-popover-wrap" ref={wrapRef}>
                <IconButton
                  label="Manage conversations"
                  title="Switch thread"
                  pressed={popoverOpen}
                  active={popoverOpen}
                  onClick={() => setPopoverOpen((v) => !v)}
                >
                  <ChevronDown size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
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
                      <span>Threads ({sessions.length})</span>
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
                          <MessageSquare size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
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
                                  <small className="gb-muted" style={{ fontSize: 10, flex: 'none' }}>
                                    {new Date(s.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                                  </small>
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
          </div>
        ) : (
          <strong className="gb-chat-header-title">Ghost Chat</strong>
        )}
      </div>

      {/* Right controls + single PanelRight toggle when collapsed */}
      <div className="gb-header-right">
        {backgroundActivities.length > 0 && (() => {
          const termCount = backgroundActivities.filter(
            (a) => a.kind === 'terminal',
          ).length
          const taskCount = backgroundActivities.length - termCount
          const summaryParts: string[] = []
          if (taskCount > 0) summaryParts.push(`${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}`)
          if (termCount > 0) {
            summaryParts.push(`${termCount} ${termCount === 1 ? 'terminal' : 'terminals'}`)
          }
          const summaryText = summaryParts.join(' · ')
          return (
            <div className="gb-activity-wrap" ref={activityRef}>
              <button
                type="button"
                className={`gb-activity-pill${activityOpen ? ' active' : ''}`}
                data-testid="background-activity-pill"
                aria-expanded={activityOpen}
                aria-haspopup="dialog"
                title={`${summaryText} running in background`}
                onClick={() => setActivityOpen((prev) => !prev)}
              >
                <span className="gb-activity-dot" aria-hidden="true" />
                <span className="gb-activity-text">{summaryText}</span>
                <span className="gb-activity-count" aria-hidden="true">{backgroundActivities.length}</span>
              </button>
              {activityOpen && (
                <div
                  className="gb-notif-popover gb-activity-popover"
                  role="dialog"
                  aria-label="Running background tasks and terminals"
                >
                  <div className="gb-notif-head">
                    <strong>Active in background</strong>
                    <span className="gb-badge">{backgroundActivities.length} running</span>
                  </div>
                  <div className="gb-activity-list">
                    {backgroundActivities.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="gb-activity-row"
                        onClick={() => {
                          setActivityOpen(false)
                          onSelectBackgroundActivity?.(item)
                        }}
                      >
                        <span className="gb-activity-row-icon" aria-hidden="true">
                          {item.kind === 'terminal' || item.kind === 'command' ? (
                            <Terminal size={13} strokeWidth={ICON_STROKE} />
                          ) : item.kind === 'task' ? (
                            <ListTodo size={13} strokeWidth={ICON_STROKE} />
                          ) : (
                            <Activity size={13} strokeWidth={ICON_STROKE} />
                          )}
                        </span>
                        <span className="gb-activity-row-body">
                          <span className="gb-activity-row-title">{item.title}</span>
                          <span className="gb-activity-row-detail">{item.detail}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })()}

        {bot && (
          <IconButton
            label="Edit bot"
            title="Edit bot configuration"
            onClick={onEditBot}
          >
            <Ellipsis size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        )}

        <div className="gb-notif-wrap" ref={notifRef}>
          <IconButton
            label="Provider status and updates"
            title="Providers and usage"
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
                      <span>{formatUsageWindowLabel(win.label)}</span>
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

        {rightCollapsed && (
          <IconButton
            label="Open context panel"
            title="Show panel"
            onClick={onToggleRight}
            pressed={false}
          >
            <PanelRight size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </header>
  )
}
