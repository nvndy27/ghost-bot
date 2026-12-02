import { useEffect, useRef, useState } from 'react'
import { TeamAvatar } from './TeamAvatar.tsx'
import type { PrivateTaskChatRecord, SidebarOrganization, TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Ellipsis,
  Folder,
  FolderPlus,
  PanelLeft,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { orderSidebarItems } from '../state/sidebarOrder.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export { orderSidebarItems }

export type ConversationFilter = 'all' | 'bots' | 'groups'

type RowMenuState =
  | { kind: 'bot'; id: string }
  | { kind: 'team'; id: string }
  | { kind: 'project'; id: string }
  | null

export interface LeftSidebarProps {
  width: number
  bots: WorkspaceBot[]
  activeBotId: string | null
  teams: TeamRecordDto[]
  activeTeamId: string | null
  projects?: ProjectEntry[]
  selectedProjectId?: string | null
  privateTasks?: PrivateTaskChatRecord[]
  activePrivateTaskId?: string | null
  organization?: SidebarOrganization
  unreadCountByBot?: Record<string, number>
  teamsLoading?: boolean
  teamsError?: string | null
  searchQuery: string
  onSearchChange: (value: string) => void
  onSelectBot: (botId: string) => void
  onSelectTeam: (teamId: string) => void
  onSelectPrivateTask?: (task: PrivateTaskChatRecord) => void
  onTogglePinBot?: (botId: string) => void
  onMoveBot?: (botId: string, direction: 'up' | 'down') => void
  onEditBot?: (botId: string) => void
  onDuplicateBot?: (botId: string) => Promise<void> | void
  onDeleteBot?: (botId: string) => Promise<void> | void
  onTogglePinTeam?: (teamId: string) => void
  onMoveTeam?: (teamId: string, direction: 'up' | 'down') => void
  onEditTeam?: (teamId: string) => void
  onArchiveTeam?: (teamId: string) => Promise<void> | void
  onCreateBot: (projectId?: string | null) => void
  onCreateTeam: (projectId?: string | null) => void
  onAddProject?: () => void
  onRenameProject?: (projectId: string, name: string) => Promise<void> | void
  onRemoveProject?: (projectId: string) => Promise<void> | void
  onOpenSettings: () => void
  onCollapse: () => void
  isMockMode: boolean
  showSettingsButton?: boolean
}

export function LeftSidebar({
  width,
  bots,
  activeBotId,
  teams,
  activeTeamId,
  projects = [],
  selectedProjectId = null,
  privateTasks = [],
  activePrivateTaskId = null,
  organization,
  unreadCountByBot = {},
  teamsLoading = false,
  teamsError = null,
  searchQuery,
  onSearchChange,
  onSelectBot,
  onSelectTeam,
  onSelectPrivateTask,
  onTogglePinBot,
  onMoveBot,
  onEditBot,
  onDuplicateBot,
  onDeleteBot,
  onTogglePinTeam,
  onMoveTeam,
  onEditTeam,
  onArchiveTeam,
  onCreateBot,
  onCreateTeam,
  onAddProject,
  onRenameProject,
  onRemoveProject,
  onOpenSettings,
  onCollapse,
  showSettingsButton = true,
}: LeftSidebarProps) {
  const [filter, setFilter] = useState<ConversationFilter>('all')
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [rowMenu, setRowMenu] = useState<RowMenuState>(null)
  const [confirmDangerKey, setConfirmDangerKey] = useState<string | null>(null)
  const [renamingProject, setRenamingProject] = useState<{ id: string; draft: string } | null>(null)
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({})
  const [collapsedSections, setCollapsedSections] = useState<{
    projects: boolean
    conversations: boolean
    teams: boolean
  }>({ projects: false, conversations: false, teams: false })
  const sidebarRef = useRef<HTMLElement | null>(null)
  const createMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!createMenuOpen && !rowMenu) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (createMenuOpen && createMenuRef.current && !createMenuRef.current.contains(target)) {
        setCreateMenuOpen(false)
      }
      if (rowMenu && !target?.closest('[data-row-menu-root="true"]')) {
        setRowMenu(null)
        setConfirmDangerKey(null)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCreateMenuOpen(false)
        setRowMenu(null)
        setConfirmDangerKey(null)
        setRenamingProject(null)
      }
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [createMenuOpen, rowMenu])

  const pinnedBotSet = new Set(organization?.pinnedBotIds ?? [])
  const pinnedTeamSet = new Set(organization?.pinnedTeamIds ?? [])

  const orderedBots = orderSidebarItems(
    bots,
    organization?.pinnedBotIds ?? [],
    organization?.botOrder ?? [],
  )
  const orderedTeams = orderSidebarItems(
    teams,
    organization?.pinnedTeamIds ?? [],
    organization?.teamOrder ?? [],
  )

  const q = searchQuery.trim().toLowerCase()
  const filteredBots = q
    ? orderedBots.filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          formatProviderLabel(b.runtimeId).toLowerCase().includes(q),
      )
    : orderedBots

  const filteredTeams = q
    ? orderedTeams.filter((t) => t.name.toLowerCase().includes(q))
    : orderedTeams

  const knownProjectIds = new Set(projects.map((p) => p.projectId))
  const personalBots = filteredBots.filter((b) => !b.projectId || !knownProjectIds.has(b.projectId))
  const personalTeams = filteredTeams.filter((t) => !t.projectId || !knownProjectIds.has(t.projectId))

  const toggleProjectCollapsed = (projId: string) => {
    setCollapsedProjects((prev) => ({ ...prev, [projId]: !prev[projId] }))
  }

  const toggleSection = (key: 'projects' | 'conversations' | 'teams') => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const closeRowMenu = () => {
    setRowMenu(null)
    setConfirmDangerKey(null)
  }

  const commitProjectRename = () => {
    if (!renamingProject) return
    const nextName = renamingProject.draft.trim()
    const targetId = renamingProject.id
    setRenamingProject(null)
    if (nextName && onRenameProject) {
      void onRenameProject(targetId, nextName)
    }
  }

  const renderBotRow = (
    bot: WorkspaceBot,
    idx: number,
    list: WorkspaceBot[],
    compact = false,
  ) => {
    const active = bot.id === activeBotId
    const isPinned = pinnedBotSet.has(bot.id)
    const unreadCount = unreadCountByBot[bot.id] ?? 0
    const providerHint =
      bot.runtimeId && bot.runtimeId !== 'mock-offline'
        ? formatProviderLabel(bot.runtimeId)
        : null
    const canReorder = !q && Boolean(onMoveBot)
    const canMoveUp =
      canReorder && idx > 0 && pinnedBotSet.has(list[idx - 1].id) === isPinned
    const canMoveDown =
      canReorder && idx < list.length - 1 && pinnedBotSet.has(list[idx + 1].id) === isPinned
    const menuOpen = rowMenu?.kind === 'bot' && rowMenu.id === bot.id
    const dangerKey = `bot:${bot.id}`
    const confirmDelete = confirmDangerKey === dangerKey

    return (
      <div
        key={bot.id}
        className={`gb-sidebar-row${isPinned ? ' pinned' : ''}${menuOpen ? ' menu-open' : ''}`}
        data-bot-id={bot.id}
        data-row-menu-root={menuOpen ? 'true' : undefined}
      >
        <button
          type="button"
          role="option"
          aria-selected={active}
          className={`gb-bot-item${compact ? ' gb-bot-item--compact' : ''}${active ? ' active' : ''}`}
          onClick={() => onSelectBot(bot.id)}
        >
          <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={compact ? 22 : 24} />
          <span className="gb-bot-meta gb-bot-meta--inline">
            <span className="gb-bot-name">{bot.name}</span>
            {providerHint && <span className="gb-bot-status">{providerHint}</span>}
          </span>
          {isPinned && (
            <Pin
              size={11}
              strokeWidth={ICON_STROKE}
              className="gb-pinned-indicator"
              aria-hidden="true"
            />
          )}
          {unreadCount > 0 && (
            <span
              className="gb-unread-pill"
              aria-label={`${unreadCount} unread conversation${unreadCount === 1 ? '' : 's'}`}
              title={`${unreadCount} unread`}
            >
              {unreadCount}
            </span>
          )}
        </button>

        <div className="gb-row-actions">
          {onTogglePinBot && (
            <button
              type="button"
              className={`gb-row-action-btn${isPinned ? ' is-pinned' : ''}`}
              aria-label={isPinned ? `Unpin ${bot.name}` : `Pin ${bot.name}`}
              aria-pressed={isPinned}
              title={isPinned ? 'Unpin bot' : 'Pin bot'}
              onClick={() => onTogglePinBot(bot.id)}
            >
              <Pin size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="gb-row-action-btn"
            aria-label={`More actions for ${bot.name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="More options"
            onClick={() => {
              setConfirmDangerKey(null)
              setRowMenu(menuOpen ? null : { kind: 'bot', id: bot.id })
            }}
          >
            <Ellipsis size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
        </div>

        {menuOpen && (
          <div className="gb-row-popover" role="menu" aria-label={`${bot.name} actions`}>
            {onEditBot && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onEditBot(bot.id)
                }}
              >
                <Pencil size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Edit bot</span>
              </button>
            )}
            {onDuplicateBot && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  void onDuplicateBot(bot.id)
                }}
              >
                <Copy size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Duplicate</span>
              </button>
            )}
            {onTogglePinBot && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onTogglePinBot(bot.id)
                }}
              >
                {isPinned ? (
                  <PinOff size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                ) : (
                  <Pin size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                )}
                <span>{isPinned ? 'Unpin bot' : 'Pin bot'}</span>
              </button>
            )}
            {canMoveUp && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onMoveBot?.(bot.id, 'up')
                }}
              >
                <ChevronUp size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Move up</span>
              </button>
            )}
            {canMoveDown && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onMoveBot?.(bot.id, 'down')
                }}
              >
                <ChevronDown size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Move down</span>
              </button>
            )}
            {onDeleteBot && (
              <>
                <div className="gb-popover-sep" role="separator" />
                {confirmDelete ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      closeRowMenu()
                      void onDeleteBot(bot.id)
                    }}
                  >
                    <Trash2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Confirm delete</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => setConfirmDangerKey(dangerKey)}
                  >
                    <Trash2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Delete bot</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderTeamRow = (
    team: TeamRecordDto,
    idx: number,
    list: TeamRecordDto[],
    isProjectScoped = false,
  ) => {
    const isActive = team.id === activeTeamId
    const isPinned = pinnedTeamSet.has(team.id)
    const canReorder = !q && Boolean(onMoveTeam)
    const canMoveUp =
      canReorder && idx > 0 && pinnedTeamSet.has(list[idx - 1].id) === isPinned
    const canMoveDown =
      canReorder && idx < list.length - 1 && pinnedTeamSet.has(list[idx + 1].id) === isPinned
    const menuOpen = rowMenu?.kind === 'team' && rowMenu.id === team.id
    const dangerKey = `team:${team.id}`
    const confirmArchive = confirmDangerKey === dangerKey

    return (
      <div
        key={team.id}
        className={`gb-sidebar-row${isPinned ? ' pinned' : ''}${menuOpen ? ' menu-open' : ''}`}
        data-team-id={team.id}
        data-row-menu-root={menuOpen ? 'true' : undefined}
      >
        <button
          type="button"
          className={`gb-team-item${isProjectScoped ? ' gb-team-item--compact' : ''}${isActive ? ' active' : ''}`}
          onClick={() => onSelectTeam(team.id)}
        >
          <span
            className="gb-icon-inline"
            style={{ minWidth: 0, overflow: 'hidden', gap: '8px', flex: 1 }}
          >
            <TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} />
            <span className="gb-bot-name">{team.name}</span>
          </span>
          {isPinned && (
            <Pin
              size={11}
              strokeWidth={ICON_STROKE}
              className="gb-pinned-indicator"
              aria-hidden="true"
            />
          )}
          <small className="gb-muted gb-team-count">{team.memberBotIds.length}</small>
        </button>

        <div className="gb-row-actions">
          {onTogglePinTeam && (
            <button
              type="button"
              className={`gb-row-action-btn${isPinned ? ' is-pinned' : ''}`}
              aria-label={isPinned ? `Unpin ${team.name}` : `Pin ${team.name}`}
              aria-pressed={isPinned}
              title={isPinned ? 'Unpin team' : 'Pin team'}
              onClick={() => onTogglePinTeam(team.id)}
            >
              <Pin size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="gb-row-action-btn"
            aria-label={`More actions for ${team.name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="More options"
            onClick={() => {
              setConfirmDangerKey(null)
              setRowMenu(menuOpen ? null : { kind: 'team', id: team.id })
            }}
          >
            <Ellipsis size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </button>
        </div>

        {menuOpen && (
          <div className="gb-row-popover" role="menu" aria-label={`${team.name} actions`}>
            {onEditTeam && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onEditTeam(team.id)
                }}
              >
                <Pencil size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Edit team</span>
              </button>
            )}
            {onTogglePinTeam && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onTogglePinTeam(team.id)
                }}
              >
                {isPinned ? (
                  <PinOff size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                ) : (
                  <Pin size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                )}
                <span>{isPinned ? 'Unpin team' : 'Pin team'}</span>
              </button>
            )}
            {canMoveUp && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onMoveTeam?.(team.id, 'up')
                }}
              >
                <ChevronUp size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Move up</span>
              </button>
            )}
            {canMoveDown && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeRowMenu()
                  onMoveTeam?.(team.id, 'down')
                }}
              >
                <ChevronDown size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Move down</span>
              </button>
            )}
            {onArchiveTeam && (
              <>
                <div className="gb-popover-sep" role="separator" />
                {confirmArchive ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => {
                      closeRowMenu()
                      void onArchiveTeam(team.id)
                    }}
                  >
                    <Archive size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Confirm archive</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    onClick={() => setConfirmDangerKey(dangerKey)}
                  >
                    <Archive size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Archive team</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <aside
      ref={sidebarRef}
      className="gb-left-sidebar"
      style={{ width: `${width}px` }}
      aria-label="Conversations sidebar"
    >
      <div className="gb-sidebar-head">
        <div className="gb-search-wrap" style={{ flex: 1, margin: 0 }}>
          <Search
            size={ICON_SIZE.sm}
            strokeWidth={ICON_STROKE}
            className="gb-search-icon"
            aria-hidden="true"
          />
          <input
            className="gb-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search"
            aria-label="Search conversations"
          />
        </div>
        <div className="gb-sidebar-head-actions" ref={createMenuRef} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '2px' }}>
          <IconButton
            label="New conversation"
            onClick={() => setCreateMenuOpen((prev) => !prev)}
            pressed={createMenuOpen}
          >
            <Plus size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
          {createMenuOpen && (
            <div className="gb-popover-menu" role="menu" aria-label="Create conversation">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false)
                  onCreateBot(null)
                }}
              >
                New personal bot
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false)
                  onCreateTeam(null)
                }}
              >
                New personal team
              </button>
              {onAddProject && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setCreateMenuOpen(false)
                    onAddProject()
                  }}
                >
                  Add project folder
                </button>
              )}
            </div>
          )}
          <IconButton label="Collapse sidebar" onClick={onCollapse} pressed={false}>
            <PanelLeft size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <div className="gb-conv-filters" role="tablist" aria-label="Conversation filters">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'bots', label: 'Bots' },
            { id: 'groups', label: 'Groups' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            className={`gb-conv-filter-tab${filter === tab.id ? ' active' : ''}`}
            onClick={() => setFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="gb-sidebar-scroll">
        {/* Tier 1: Projects */}
        <section className="gb-sidebar-section" data-testid="sidebar-projects">
          <div className="gb-section-head-row">
            <button
              type="button"
              className="gb-section-toggle"
              aria-expanded={!collapsedSections.projects}
              onClick={() => toggleSection('projects')}
            >
              {collapsedSections.projects && !q ? (
                <ChevronRight size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
              ) : (
                <ChevronDown size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
              )}
              <span>Projects</span>
            </button>
            {onAddProject && (
              <button
                type="button"
                className="gb-row-action-btn"
                onClick={onAddProject}
                aria-label="Add project folder"
                title="Add project folder"
              >
                <FolderPlus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
              </button>
            )}
          </div>

          {(q || !collapsedSections.projects) && (
            projects.length === 0 ? (
              <div className="gb-muted" style={{ fontSize: 12, padding: '4px 6px' }}>
                {onAddProject ? 'No projects added yet' : 'No projects connected'}
              </div>
            ) : (
              <div className="gb-project-list">
                {projects.map((proj) => {
                  const projBots = filteredBots.filter((b) => b.projectId === proj.projectId)
                  const projTeams = filteredTeams.filter((t) => t.projectId === proj.projectId)
                  const projMatchesQuery =
                    !q ||
                    proj.name.toLowerCase().includes(q) ||
                    projBots.length > 0 ||
                    projTeams.length > 0

                  if (!projMatchesQuery) return null

                  const visibleChildCount =
                    (filter !== 'groups' ? projBots.length : 0) +
                    (filter !== 'bots' ? projTeams.length : 0)
                  const isCollapsed = !q && Boolean(collapsedProjects[proj.projectId])
                  const isSelectedProject = proj.projectId === selectedProjectId
                  const projMenuOpen = rowMenu?.kind === 'project' && rowMenu.id === proj.projectId
                  const isRenaming = renamingProject?.id === proj.projectId
                  const confirmRemove = confirmDangerKey === `project:${proj.projectId}`

                  return (
                    <div
                      key={proj.projectId}
                      className={`gb-project-block${isSelectedProject ? ' selected' : ''}${projMenuOpen ? ' menu-open' : ''}`}
                      data-project-id={proj.projectId}
                      data-collapsed={isCollapsed ? 'true' : 'false'}
                      data-row-menu-root={projMenuOpen ? 'true' : undefined}
                    >
                      <div className="gb-project-header">
                        {isRenaming ? (
                          <div className="gb-project-rename-row">
                            <input
                              type="text"
                              className="gb-project-rename-input"
                              value={renamingProject.draft}
                              autoFocus
                              onChange={(e) =>
                                setRenamingProject({ id: proj.projectId, draft: e.target.value })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  commitProjectRename()
                                } else if (e.key === 'Escape') {
                                  setRenamingProject(null)
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="gb-row-action-btn"
                              aria-label="Save project name"
                              onClick={commitProjectRename}
                            >
                              <Check size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="gb-row-action-btn"
                              aria-label="Cancel rename"
                              onClick={() => setRenamingProject(null)}
                            >
                              <X size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="gb-project-toggle"
                              aria-expanded={!isCollapsed}
                              onClick={() => toggleProjectCollapsed(proj.projectId)}
                              title={isCollapsed ? `${proj.name} (${proj.path}) — Click to expand` : `${proj.path} — Click to collapse`}
                            >
                              {isCollapsed ? (
                                <ChevronRight size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              ) : (
                                <ChevronDown size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              )}
                              <Folder size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              <span className="gb-project-name">{proj.name}</span>
                              {isCollapsed && visibleChildCount > 0 && (
                                <span className="gb-project-count">{visibleChildCount}</span>
                              )}
                            </button>
                            <div className="gb-project-actions">
                              <button
                                type="button"
                                className="gb-row-action-btn"
                                aria-label={`Add bot to ${proj.name}`}
                                title="Choose & create project bot"
                                onClick={() => onCreateBot(proj.projectId)}
                              >
                                <Plus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="gb-row-action-btn"
                                aria-label={`Project options for ${proj.name}`}
                                aria-haspopup="menu"
                                aria-expanded={projMenuOpen}
                                title="Project options"
                                onClick={() => {
                                  setConfirmDangerKey(null)
                                  setRowMenu(projMenuOpen ? null : { kind: 'project', id: proj.projectId })
                                }}
                              >
                                <Ellipsis size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              </button>
                            </div>
                          </>
                        )}

                        {projMenuOpen && (
                          <div className="gb-row-popover" role="menu" aria-label={`${proj.name} actions`}>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeRowMenu()
                                onCreateBot(proj.projectId)
                              }}
                            >
                              <Plus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              <span>New bot in project</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                closeRowMenu()
                                onCreateTeam(proj.projectId)
                              }}
                            >
                              <Users size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                              <span>New team in project</span>
                            </button>
                            {onRenameProject && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  closeRowMenu()
                                  setRenamingProject({ id: proj.projectId, draft: proj.name })
                                }}
                              >
                                <Pencil size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                <span>Rename project</span>
                              </button>
                            )}
                            {onRemoveProject && (
                              <>
                                <div className="gb-popover-sep" role="separator" />
                                {confirmRemove ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="danger"
                                    onClick={() => {
                                      closeRowMenu()
                                      void onRemoveProject(proj.projectId)
                                    }}
                                  >
                                    <Trash2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                    <span>Confirm remove</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="danger"
                                    onClick={() => setConfirmDangerKey(`project:${proj.projectId}`)}
                                  >
                                    <Trash2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                    <span>Remove project</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {!isCollapsed && (
                        <div className="gb-project-children" role="group" aria-label={`${proj.name} conversations`}>
                          {filter !== 'groups' && projBots.map((bot, idx) => renderBotRow(bot, idx, projBots, true))}
                          {filter !== 'bots' && projTeams.map((team, idx) => renderTeamRow(team, idx, projTeams, true))}
                          {visibleChildCount === 0 && !q && (
                            <div className="gb-project-empty-actions">
                              {filter !== 'groups' && (
                                <button
                                  type="button"
                                  className="gb-project-inline-add"
                                  onClick={() => onCreateBot(proj.projectId)}
                                >
                                  + Bot
                                </button>
                              )}
                              {filter !== 'bots' && (
                                <button
                                  type="button"
                                  className="gb-project-inline-add"
                                  onClick={() => onCreateTeam(proj.projectId)}
                                >
                                  + Team
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          )}
        </section>

        {/* Tier 2: Conversations (Personal Bots outside projects) */}
        {filter !== 'groups' && (
          <section className="gb-sidebar-section">
            <div className="gb-section-head-row">
              <button
                type="button"
                className="gb-section-toggle"
                aria-expanded={!collapsedSections.conversations}
                onClick={() => toggleSection('conversations')}
              >
                {collapsedSections.conversations && !q ? (
                  <ChevronRight size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                ) : (
                  <ChevronDown size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                )}
                <span>Conversations</span>
              </button>
              <button
                type="button"
                className="gb-row-action-btn"
                onClick={() => onCreateBot(null)}
                aria-label="Create personal bot"
                title="Create personal bot"
              >
                <Plus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
              </button>
            </div>
            {(q || !collapsedSections.conversations) && (
              <div className="gb-bot-list" role="listbox" aria-label="Personal bots">
                {personalBots.length === 0 ? (
                  <p className="gb-muted" style={{ fontSize: '12px', padding: '4px 6px', margin: 0 }}>
                    {q ? 'No matching personal bots.' : 'No personal bots yet.'}
                  </p>
                ) : (
                  personalBots.map((bot, idx) => renderBotRow(bot, idx, personalBots, false))
                )}
              </div>
            )}
          </section>
        )}

        {/* Tier 3: Personal Teams (outside projects) */}
        {filter !== 'bots' && (
          <section className="gb-sidebar-section">
            <div className="gb-section-head-row">
              <button
                type="button"
                className="gb-section-toggle"
                aria-expanded={!collapsedSections.teams}
                onClick={() => toggleSection('teams')}
              >
                {collapsedSections.teams && !q ? (
                  <ChevronRight size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                ) : (
                  <ChevronDown size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                )}
                <span>Personal Teams</span>
              </button>
              <button
                type="button"
                className="gb-row-action-btn"
                onClick={() => onCreateTeam(null)}
                aria-label="Create personal team"
                title="Create personal team"
              >
                <Plus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
              </button>
            </div>
            {(q || !collapsedSections.teams) && (
              teamsLoading ? (
                <div className="gb-muted" style={{ fontSize: 12, padding: '4px 6px' }}>
                  Loading teams...
                </div>
              ) : teamsError ? (
                <div style={{ color: 'var(--gb-danger)', fontSize: 12, padding: '4px 6px' }}>
                  {teamsError}
                </div>
              ) : personalTeams.length === 0 ? (
                <div className="gb-muted" style={{ fontSize: 12, padding: '4px 6px' }}>
                  {q ? 'No matching personal teams' : 'No personal teams yet'}
                </div>
              ) : (
                <div className="gb-bot-list">
                  {personalTeams.map((team, idx) => renderTeamRow(team, idx, personalTeams, false))}
                </div>
              )
            )}
          </section>
        )}

        {filter !== 'bots' && privateTasks.length > 0 && onSelectPrivateTask && (
          <section className="gb-sidebar-section">
            <div className="gb-section-head-row">
              <span className="gb-section-toggle" style={{ cursor: 'default' }}>
                Private Tasks
              </span>
            </div>
            {privateTasks.slice(0, 8).map((task) => {
              const bot = bots.find((b) => b.id === task.assignedBotId)
              const isActive = task.teamRunId === activePrivateTaskId
              return (
                <button
                  key={task.teamRunId}
                  type="button"
                  data-sidebar-private-task={task.teamRunId}
                  className={`gb-team-item${isActive ? ' active' : ''}`}
                  onClick={() => onSelectPrivateTask(task)}
                >
                  <span className="gb-icon-inline" style={{ minWidth: 0, overflow: 'hidden', gap: '6px', flex: 1 }}>
                    {bot && <BotAvatar config={bot.avatar} status="idle" size={18} />}
                    <span className="gb-bot-name" style={{ fontSize: 12 }}>
                      {bot?.name ?? task.assignedBotId}: {task.objective}
                    </span>
                  </span>
                  <span className="gb-badge">{task.status}</span>
                </button>
              )
            })}
          </section>
        )}
      </div>

      {showSettingsButton && (
        <button
          type="button"
          className="gb-settings-btn"
          onClick={onOpenSettings}
          aria-label="Open Settings"
        >
          <Settings
            size={ICON_SIZE.md}
            strokeWidth={ICON_STROKE}
            aria-hidden="true"
            style={{ color: 'var(--gb-muted)', flexShrink: 0 }}
          />
          <span>Settings</span>
        </button>
      )}
    </aside>
  )
}
