import { useEffect, useRef, useState } from 'react'
import type { AppInfoResponse, RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bell,
  Bot,
  Ellipsis,
  FolderPlus,
  ListTodo,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  SquarePen,
  Terminal,
  Users,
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
import { ConversationMenu, type ConversationMenuProps } from './ConversationMenu.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface ChatHeaderProps extends Partial<Omit<ConversationMenuProps, 'botId'>> {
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
  onRefreshProviders?: () => Promise<void> | void
  onOpenAccountsSettings?: () => void
  backgroundActivities?: BackgroundActivityItem[]
  onSelectBackgroundActivity?: (item: BackgroundActivityItem) => void
  onEditBot: () => void
  onToggleLeft: () => void
  onToggleRight: () => void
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
  archivedSessions,
  activeSessionId,
  archivedRequest,
  onLoadArchived,
  onSelectSession,
  onNewChat,
  onRenameSession,
  onArchiveSession,
  onRestoreSession,
  onDeleteSession,
  onStopRun,
  onDeleteArchived,
  onMarkSessionRead,
  onRefreshProviders,
  onOpenAccountsSettings,
  backgroundActivities = [],
  onSelectBackgroundActivity,
  onEditBot,
  onToggleLeft,
  onToggleRight,
}: ChatHeaderProps) {
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)
  const [refreshingProviders, setRefreshingProviders] = useState(false)
  const createRef = useRef<HTMLDivElement | null>(null)
  const notifRef = useRef<HTMLDivElement | null>(null)
  const activityRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!notifOpen && !createMenuOpen && !activityOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCreateMenuOpen(false)
        setNotifOpen(false)
        setActivityOpen(false)
      }
    }
    const onPointerDown = (e: MouseEvent) => {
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
  }, [notifOpen, createMenuOpen, activityOpen])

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

            {sessions && onSelectSession && (
              <ConversationMenu
                botId={bot.id}
                sessions={sessions}
                archivedSessions={archivedSessions}
                activeSessionId={activeSessionId}
                archivedRequest={archivedRequest}
                onLoadArchived={onLoadArchived}
                onSelectSession={onSelectSession}
                onNewChat={onNewChat}
                onRenameSession={onRenameSession}
                onArchiveSession={onArchiveSession}
                onRestoreSession={onRestoreSession}
                onDeleteSession={onDeleteSession}
                onStopRun={onStopRun}
                onDeleteArchived={onDeleteArchived}
                onMarkSessionRead={onMarkSessionRead}
              />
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
