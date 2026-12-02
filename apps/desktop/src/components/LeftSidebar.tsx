import { useEffect, useRef, useState } from 'react'
import { TeamAvatar } from './TeamAvatar.tsx'
import type { PrivateTaskChatRecord, SidebarOrganization, TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Folder,
  FolderPlus,
  PanelLeft,
  Pin,
  Plus,
  Search,
  Settings,
  Users,
} from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { orderSidebarItems } from '../state/sidebarOrder.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export { orderSidebarItems }

export type ConversationFilter = 'all' | 'bots' | 'groups'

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
  onTogglePinTeam?: (teamId: string) => void
  onMoveTeam?: (teamId: string, direction: 'up' | 'down') => void
  onCreateBot: (projectId?: string | null) => void
  onCreateTeam: (projectId?: string | null) => void
  onAddProject?: () => void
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
  onTogglePinTeam,
  onMoveTeam,
  onCreateBot,
  onCreateTeam,
  onAddProject,
  onOpenSettings,
  onCollapse,
  showSettingsButton = true,
}: LeftSidebarProps) {
  const [filter, setFilter] = useState<ConversationFilter>('all')
  const [createMenuOpen, setCreateMenuOpen] = useState(false)
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({})
  const [collapsedSections, setCollapsedSections] = useState<{
    projects: boolean
    conversations: boolean
    teams: boolean
  }>({ projects: false, conversations: false, teams: false })
  const createMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!createMenuOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (createMenuRef.current && !createMenuRef.current.contains(e.target as Node)) {
        setCreateMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCreateMenuOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [createMenuOpen])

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

  const renderBotRow = (
    bot: WorkspaceBot,
    idx: number,
    list: WorkspaceBot[],
    compact = false,
  ) => {
    const active = bot.id === activeBotId
    const isPinned = pinnedBotSet.has(bot.id)
    const unreadCount = unreadCountByBot[bot.id] ?? 0
    const providerLabel = formatProviderLabel(bot.runtimeId)
    const canReorder = !q && Boolean(onMoveBot)
    const groupSamePinnedPrev = idx > 0 && pinnedBotSet.has(list[idx - 1].id) === isPinned
    const groupSamePinnedNext = idx < list.length - 1 && pinnedBotSet.has(list[idx + 1].id) === isPinned

    return (
      <div
        key={bot.id}
        className={`gb-sidebar-row${isPinned ? ' pinned' : ''}`}
        data-bot-id={bot.id}
      >
        <button
          type="button"
          role="option"
          aria-selected={active}
          className={`gb-bot-item${compact ? ' gb-bot-item--compact' : ''}${active ? ' active' : ''}`}
          onClick={() => onSelectBot(bot.id)}
        >
          <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={compact ? 22 : 26} />
          <span className={`gb-bot-meta${compact ? ' gb-bot-meta--inline' : ''}`}>
            <span className="gb-bot-name">{bot.name}</span>
            <span className="gb-bot-status">{providerLabel}</span>
          </span>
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
        {(onTogglePinBot || onMoveBot) && (
          <div className="gb-row-actions">
            {canReorder && (
              <>
                <button
                  type="button"
                  className="gb-row-action-btn"
                  aria-label={`Move ${bot.name} up`}
                  title="Move up"
                  disabled={!groupSamePinnedPrev}
                  onClick={() => onMoveBot?.(bot.id, 'up')}
                >
                  <ChevronUp size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="gb-row-action-btn"
                  aria-label={`Move ${bot.name} down`}
                  title="Move down"
                  disabled={!groupSamePinnedNext}
                  onClick={() => onMoveBot?.(bot.id, 'down')}
                >
                  <ChevronDown size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </button>
              </>
            )}
            {onTogglePinBot && (
              <button
                type="button"
                className="gb-row-action-btn"
                aria-label={isPinned ? `Unpin ${bot.name}` : `Pin ${bot.name}`}
                aria-pressed={isPinned}
                title={isPinned ? 'Unpin bot' : 'Pin bot'}
                onClick={() => onTogglePinBot(bot.id)}
              >
                <Pin size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const renderTeamRow = (team: TeamRecordDto, idx: number, list: TeamRecordDto[], isProjectScoped = false) => {
    const isActive = team.id === activeTeamId
    const isPinned = pinnedTeamSet.has(team.id)
    const canReorder = !q && Boolean(onMoveTeam)
    const groupSamePinnedPrev = idx > 0 && pinnedTeamSet.has(list[idx - 1].id) === isPinned
    const groupSamePinnedNext = idx < list.length - 1 && pinnedTeamSet.has(list[idx + 1].id) === isPinned

    return (
      <div
        key={team.id}
        className={`gb-sidebar-row${isPinned ? ' pinned' : ''}`}
        data-team-id={team.id}
      >
        <button
          type="button"
          className={`gb-team-item${isActive ? ' active' : ''}`}
          style={{
            width: '100%',
            textAlign: 'left',
            background: isActive ? 'var(--gb-surface-elevated)' : 'transparent',
            border: isActive ? '1px solid var(--gb-border)' : '1px solid transparent',
            cursor: 'pointer',
            font: 'inherit',
            color: 'inherit',
          }}
          onClick={() => onSelectTeam(team.id)}
        >
          <span
            className="gb-icon-inline"
            style={{ minWidth: 0, overflow: 'hidden', gap: '7px' }}
          >
            <TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {team.name}
            </span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
            {isProjectScoped && <span className="gb-badge">Team</span>}
            <small className="gb-muted gb-team-count">{team.memberBotIds.length}</small>
          </span>
        </button>
        {(onTogglePinTeam || onMoveTeam) && (
          <div className="gb-row-actions">
            {canReorder && (
              <>
                <button
                  type="button"
                  className="gb-row-action-btn"
                  aria-label={`Move ${team.name} up`}
                  title="Move up"
                  disabled={!groupSamePinnedPrev}
                  onClick={() => onMoveTeam?.(team.id, 'up')}
                >
                  <ChevronUp size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="gb-row-action-btn"
                  aria-label={`Move ${team.name} down`}
                  title="Move down"
                  disabled={!groupSamePinnedNext}
                  onClick={() => onMoveTeam?.(team.id, 'down')}
                >
                  <ChevronDown size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </button>
              </>
            )}
            {onTogglePinTeam && (
              <button
                type="button"
                className="gb-row-action-btn"
                aria-label={isPinned ? `Unpin ${team.name}` : `Pin ${team.name}`}
                aria-pressed={isPinned}
                title={isPinned ? 'Unpin team' : 'Pin team'}
                onClick={() => onTogglePinTeam(team.id)}
              >
                <Pin size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <aside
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

      {/* Tier 1: Projects (with Project Bots & Project Teams) */}
      <div className="gb-project-section" data-testid="sidebar-projects">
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
            <div className="gb-muted" style={{ fontSize: 12, padding: '2px 6px 4px' }}>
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

                return (
                  <div
                    key={proj.projectId}
                    className={`gb-project-block${isSelectedProject ? ' selected' : ''}`}
                    data-project-id={proj.projectId}
                    data-collapsed={isCollapsed ? 'true' : 'false'}
                  >
                    <div className="gb-project-header">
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
                          aria-label={`Add team to ${proj.name}`}
                          title="Create project team (Design, Dev, Test...)"
                          onClick={() => onCreateTeam(proj.projectId)}
                        >
                          <Users size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div className="gb-project-children" role="group" aria-label={`${proj.name} conversations`}>
                        {filter !== 'groups' && projBots.map((bot, idx) => renderBotRow(bot, idx, projBots, true))}
                        {filter !== 'bots' && projTeams.map((team, idx) => renderTeamRow(team, idx, projTeams, true))}
                        {((filter === 'all' && projBots.length === 0 && projTeams.length === 0) ||
                          (filter === 'bots' && projBots.length === 0) ||
                          (filter === 'groups' && projTeams.length === 0)) &&
                          !q && (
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
      </div>

      {/* Tier 2: Conversations (Personal Bots outside projects) */}
      {filter !== 'groups' && (
        <>
          <hr className="gb-divider" />
          <div>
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
          </div>
        </>
      )}

      {/* Tier 3: Personal Teams (outside projects) */}
      {filter !== 'bots' && (
        <>
          <hr className="gb-divider" />
          <div>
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
                <div className="gb-muted" style={{ fontSize: 12, padding: '4px 8px' }}>
                  Loading teams...
                </div>
              ) : teamsError ? (
                <div style={{ color: 'var(--gb-danger)', fontSize: 12, padding: '4px 8px' }}>
                  {teamsError}
                </div>
              ) : personalTeams.length === 0 ? (
                <div className="gb-muted" style={{ fontSize: 12, padding: '4px 8px' }}>
                  {q ? 'No matching personal teams' : 'No personal teams yet'}
                </div>
              ) : (
                personalTeams.map((team, idx) => renderTeamRow(team, idx, personalTeams, false))
              )
            )}
          </div>
        </>
      )}

      {filter !== 'bots' && privateTasks.length > 0 && onSelectPrivateTask && (
        <>
          <hr className="gb-divider" />
          <div>
            <div className="gb-section-label">
              <span>Private Tasks</span>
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
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    background: isActive ? 'var(--gb-surface-elevated)' : 'transparent',
                    border: isActive ? '1px solid var(--gb-border)' : '1px solid transparent',
                    cursor: 'pointer',
                    font: 'inherit',
                    color: 'inherit',
                  }}
                  onClick={() => onSelectPrivateTask(task)}
                >
                  <span className="gb-icon-inline" style={{ minWidth: 0, overflow: 'hidden', gap: '6px' }}>
                    {bot && <BotAvatar config={bot.avatar} status="idle" size={18} />}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 }}>
                      {bot?.name ?? task.assignedBotId}: {task.objective}
                    </span>
                  </span>
                  <span className="gb-badge">{task.status}</span>
                </button>
              )
            })}
          </div>
        </>
      )}

      <div style={{ flex: 1 }} />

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
