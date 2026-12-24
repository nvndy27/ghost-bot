import type { AppInfoResponse, RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import { ArrowLeft, ArrowRight, Ellipsis, PanelLeft, PanelRight, SquarePen } from 'lucide-react'
import { EMPTY_PROVIDER_CATALOG, type LiveProviderCatalog } from '../state/providerCatalog.ts'
import type { BackgroundActivityItem } from '../state/promptQueue.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ConversationMenu, type ConversationMenuProps } from './ConversationMenu.tsx'
import { ActivityPill, CreateMenu, ProviderBell } from './HeaderTools.tsx'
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
  onArchivedShown,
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

        {bot && onNewChat && (
          <IconButton label={`New chat with ${bot.name}`} title="New chat (Ctrl+N)" onClick={onNewChat}>
            <SquarePen size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        )}
        {(onCreateBot || onCreateTeam || onAddProject) && (
          <CreateMenu projectId={bot?.projectId} projectName={projectName} onCreateBot={onCreateBot} onCreateTeam={onCreateTeam} onAddProject={onAddProject} />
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
                onArchivedShown={onArchivedShown}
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
        <ActivityPill items={backgroundActivities} onSelect={onSelectBackgroundActivity} />

        {bot && (
          <IconButton
            label="Edit bot"
            title="Edit bot configuration"
            onClick={onEditBot}
          >
            <Ellipsis size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        )}

        <ProviderBell isMockMode={isMockMode} runtimeSnapshot={runtimeSnapshot} providerCatalog={providerCatalog} appInfo={appInfo}
          onRefreshProviders={onRefreshProviders} onOpenAccountsSettings={onOpenAccountsSettings} />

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
