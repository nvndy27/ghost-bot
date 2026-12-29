import { SearchResults, type SearchController } from './ChatSearch.tsx'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TeamAvatar } from './TeamAvatar.tsx'
import type { PrivateTaskChatRecord, SidebarOrganization, TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry, WorktreeEntry } from '@ghost-bot/shared-types/project-registry'
import { projectsChanged } from '../workspace/projectRegistryEvents.ts'
import { requestWorkspace } from '../workspace/workspaceEvents.ts'
import { isGitHubProject, ProjectIcon } from '../workspace/ProjectIcon.tsx'
import { UpdateNotice } from '../workspace/UpdateNotice.tsx'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import { Archive, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Copy, Ellipsis, Folder, FolderPlus, GitBranch, ListFilter, MessageCircle, PanelLeftClose, PanelLeftOpen, Pin, PinOff, Plus, Search, Settings, Settings2, SquarePen, Trash2, TriangleAlert, Users, X } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { orderSidebarItems } from '../state/sidebarOrder.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ProviderMark } from './ModelPicker.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { ArchivedPanel, type ArchivedDelete, type ArchivedSource } from './ArchivedPanel.tsx'
import { AskDialog } from './AskDialog.tsx'
import { DeleteBotAsk } from './EditorParts.tsx'
import { MenuButton, MenuItem } from './Menu.tsx'
import { foldSearch } from '../state/userText.ts'
import { runShortcut } from '../state/shortcuts.ts'
import { isTaskFinished, readClearedTasks, taskStatusLabel, writeClearedTasks } from '../state/taskStatus'

export interface LeftSidebarProps {
  countConversations?: (botId: string) => Promise<number>
  width: number
  bots: WorkspaceBot[]
  activeBotId: string | null
  teams: TeamRecordDto[]
  activeTeamId: string | null
  projects?: ProjectEntry[]
  privateTasks?: PrivateTaskChatRecord[]
  activePrivateTaskId?: string | null
  organization?: SidebarOrganization
  unreadCountByBot?: Record<string, number>
  waitingBotIds?: ReadonlySet<string>
  teamsLoading?: boolean
  teamsError?: string | null
  chatSearch?: SearchController
  searchQuery: string
  onSearchChange?: (value: string) => void
  onSelectBot: (botId: string) => void
  onSelectTeam: (teamId: string) => void
  onSelectPrivateTask?: (task: PrivateTaskChatRecord) => void
  /** The bot a project's New chat opens with: the one used last there. */
  chatBotOf?: (projectId: string) => WorkspaceBot | undefined
  onNewChat?: (botId: string) => void
  onTogglePinBot?: (botId: string) => void
  onMoveBot?: (botId: string, direction: 'up' | 'down') => void
  onEditBot?: (botId: string) => void
  onDuplicateBot?: (botId: string) => Promise<void> | void
  /** Rejects when it could not be deleted; the dialog shows why. */
  onDeleteBot?: (botId: string) => Promise<void> | void
  onTogglePinTeam?: (teamId: string) => void
  onMoveTeam?: (teamId: string, direction: 'up' | 'down') => void
  onEditTeam?: (teamId: string) => void
  onArchiveTeam?: (teamId: string) => Promise<void> | void
  archive?: ArchivedSource
  /** Rejects when it could not be deleted; the dialog shows why. */
  onDeleteArchived?: (what: ArchivedDelete) => Promise<void>
  onShowArchivedChats?: (botId: string) => void
  onCreateBot: (projectId?: string | null) => void
  onCreateTeam: (projectId?: string | null) => void
  onAddProject?: () => void
  onRenameProject?: (projectId: string, name: string) => Promise<void> | void
  onRemoveProject?: (projectId: string) => Promise<void> | void
  onOpenSettings: () => void
  onToggle: () => void
}

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const
const sources = ['All', 'GitHub', 'Local'] as const
export type ProjectSource = typeof sources[number]
export const inSource = (projectId: string, source: ProjectSource) => source === 'All' || isGitHubProject(projectId) === (source === 'GitHub')

/** All, GitHub or Local: the same filter in Chat's and Terminal's project lists. */
export function ProjectFilter({ projectIds, value, onChange }: { projectIds: string[]; value: ProjectSource; onChange: (value: ProjectSource) => void }) {
  return <MenuButton label="Show: All, GitHub or Local" title={value === 'All' ? 'All · GitHub · Local' : `Showing ${value}`} width={200}
    className={`gb-icon-btn${value === 'All' ? '' : ' active'}`} icon={<ListFilter {...icon} />}>
    {close => sources.map(item => <button key={item} type="button" role="menuitemradio" aria-checked={value === item} aria-selected={value === item} className="gb-list-row"
      onClick={() => { onChange(item); close() }}>
      <span className="gb-grow">{item}</span><small>{projectIds.filter(id => inSource(id, item)).length}</small>
      <span className="gb-menu-check">{value === item && <Check {...icon} />}</span></button>)}
  </MenuButton>
}

export function SidebarSearch({ label, value, onChange }: { label: string; value: string; onChange?: (value: string) => void }) {
  return <label className="gb-find"><Search {...icon} />
    <input value={value} onChange={event => onChange?.(event.target.value)} aria-label={label} placeholder="Search" data-sidebar-search />
    {value ? <button type="button" aria-label="Clear search" title="Clear search" onClick={() => onChange?.('')}><X size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /></button>
      : <kbd>Ctrl K</kbd>}
  </label>
}

/** A bot in the list. One that waits in any of its chats needs you, whatever the chat on screen does. */
const ListAvatar = ({ bot, waiting }: { bot: WorkspaceBot; waiting?: boolean }) =>
  <BotAvatar config={bot.avatar} status={waiting ? 'approval' : bot.avatarStatus} size={22} motion={{ id: `list:${bot.id}`, as: 'list' }} />

/** Opens and folds the panel, beside Settings. Folded, the two stand one over the other, and the button is where it was. */
export function SidebarFoot({ onOpenSettings, collapsed, onToggle, label }: { onOpenSettings: () => void; collapsed: boolean; onToggle: () => void; label: string }) {
  const Fold = collapsed ? PanelLeftOpen : PanelLeftClose
  return <footer className="gb-side-foot" data-collapsed={collapsed || undefined}>
    <IconButton label={label} title={`${collapsed ? 'Show' : 'Hide'} sidebar (Ctrl+B)`} aria-expanded={!collapsed} onClick={onToggle}><Fold {...icon} /></IconButton>
    <IconButton label="Open Settings" title="Settings (Ctrl+,)" onClick={onOpenSettings}><Settings {...icon} /></IconButton>
    {!collapsed && <><span className="gb-side-space" /><UpdateNotice /></>}
  </footer>
}

/** Search in the folded column: opens the panel with the cursor in its box, as Ctrl+K does. */
export const RailSearch = () => <IconButton label="Search" title="Search (Ctrl+K)" onClick={() => runShortcut('search')}><Search {...icon} /></IconButton>

export function LeftSidebar(props: LeftSidebarProps) {
  const { bots, teams, projects = [], privateTasks = [], organization, unreadCountByBot = {}, waitingBotIds, searchQuery } = props
  const [source, setSource] = useState<ProjectSource>('All')
  const [clearedTasks, setClearedTasks] = useState(readClearedTasks)
  const shownTasks = privateTasks.filter((task) => !clearedTasks.has(task.teamRunId))
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null)
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const [deletingBot, setDeletingBot] = useState<{ bot: WorkspaceBot; chats: number | null } | null>(null)
  const [deleting, setDeleting] = useState<ArchivedDelete | null>(null)
  // The chosen bot, such as a new one, is never left inside a closed project.
  const currentProjectId = teams.find((team) => team.id === props.activeTeamId)?.projectId ?? bots.find((bot) => bot.id === props.activeBotId)?.projectId
  const activeProjectId = bots.find((bot) => bot.id === props.activeBotId)?.projectId
  useEffect(() => {
    if (activeProjectId) setFolded((prev) => ({ ...prev, [activeProjectId]: false }))
  }, [props.activeBotId, activeProjectId])

  const pinnedBots = new Set(organization?.pinnedBotIds ?? [])
  const pinnedTeams = new Set(organization?.pinnedTeamIds ?? [])
  const q = foldSearch(searchQuery.trim())
  const shownBots = orderSidebarItems(bots, organization?.pinnedBotIds ?? [], organization?.botOrder ?? [])
    .filter((bot) => !q || foldSearch(bot.name).includes(q) || foldSearch(formatProviderLabel(bot.runtimeId)).includes(q))
  const shownTeams = orderSidebarItems(teams, organization?.pinnedTeamIds ?? [], organization?.teamOrder ?? [])
    .filter((team) => !q || foldSearch(team.name).includes(q))
  const known = new Set(projects.map((project) => project.projectId))
  const inProject = (item: { projectId?: string | null }, id: string | null) => id ? item.projectId === id : !item.projectId || !known.has(item.projectId)
  const nameOf = (id: string) => bots.find((bot) => bot.id === id)?.name ?? 'Removed bot'

  const commitRename = () => {
    const name = renaming?.draft.trim()
    if (renaming && name) void props.onRenameProject?.(renaming.id, name)
    setRenaming(null)
  }
  // Pinned rows move among pinned ones, the rest among the rest.
  const moves = (id: string, index: number, list: { id: string }[], pinned: ReadonlySet<string>, move: LeftSidebarProps['onMoveBot'], close: () => void) => {
    const can = (at: number) => !q && move && list[at] && pinned.has(list[at].id) === pinned.has(id)
    return <>
      {can(index - 1) && <MenuItem icon={ArrowUp} label="Move up" onSelect={() => { close(); move!(id, 'up') }} />}
      {can(index + 1) && <MenuItem icon={ArrowDown} label="Move down" onSelect={() => { close(); move!(id, 'down') }} />}
    </>
  }

  const botRow = (bot: WorkspaceBot, index: number, list: WorkspaceBot[]) => {
    const active = bot.id === props.activeBotId
    const pinned = pinnedBots.has(bot.id)
    const unread = unreadCountByBot[bot.id] ?? 0
    return <div key={bot.id} className="gb-side-row" data-bot-id={bot.id}>
      <button type="button" className="gb-list-row gb-bot-item" data-gaze-area aria-current={active || undefined} onClick={() => props.onSelectBot(bot.id)}>
        <ListAvatar bot={bot} waiting={waitingBotIds?.has(bot.id)} />
        <span className="gb-grow" title={bot.name}>{bot.name}</span>
        {waitingBotIds?.has(bot.id) && <span className="gb-side-waiting" role="img" title="Approval needed" aria-label="Approval needed"><TriangleAlert {...icon} /></span>}
        {unread > 0 && <span className="gb-unread-pill" title={`${unread} unread`} aria-label={`${unread} unread conversation${unread === 1 ? '' : 's'}`}>{unread}</span>}
        <span className="gb-side-end">
          {pinned && <Pin size={12} strokeWidth={ICON_STROKE} aria-label="Pinned" />}
          {bot.runtimeId && bot.runtimeId !== 'mock-offline' && <span title={formatProviderLabel(bot.runtimeId)}><ProviderMark runtimeId={bot.runtimeId} /></span>}
        </span>
      </button>
      <BotMenu bot={bot} pinned={pinned} props={props} moves={close => moves(bot.id, index, list, pinnedBots, props.onMoveBot, close)}
        onDelete={() => {
          setDeletingBot({ bot, chats: null })
          void props.countConversations?.(bot.id).then((chats) => setDeletingBot((now) => now?.bot.id === bot.id ? { bot, chats } : now)).catch(() => {})
        }} />
    </div>
  }

  const teamRow = (team: TeamRecordDto, index: number, list: TeamRecordDto[]) => {
    const pinned = pinnedTeams.has(team.id)
    const members = team.memberBotIds.map(nameOf)
    const only = team.memberBotIds.length === 1 ? bots.find((bot) => bot.id === team.memberBotIds[0]) : undefined
    return <div key={team.id} className="gb-side-row" data-team-id={team.id}>
      <button type="button" className="gb-list-row gb-team-item" aria-current={team.id === props.activeTeamId || undefined} onClick={() => props.onSelectTeam(team.id)}>
        <TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} size={22} />
        <span className="gb-grow" title={team.name}>{team.name}</span>
        <span className="gb-side-end" title={`Members: ${members.join(', ')}`}>
          {pinned && <Pin size={12} strokeWidth={ICON_STROKE} aria-label="Pinned" />}
          {only ? <BotAvatar config={only.avatar} status="idle" size={16} label={`Members: ${only.name}`} /> : members.length}
        </span>
      </button>
      <MenuButton label={`More actions for ${team.name}`} title="More" width={240} className="gb-icon-btn gb-side-more" icon={<Ellipsis {...icon} />}>{close => <>
        {props.onEditTeam && <MenuItem icon={Settings2} label="Edit group" onSelect={() => { close(); props.onEditTeam!(team.id) }} />}
        {props.onTogglePinTeam && <MenuItem icon={pinned ? PinOff : Pin} label={pinned ? 'Unpin group' : 'Pin group'} onSelect={() => { close(); props.onTogglePinTeam!(team.id) }} />}
        {moves(team.id, index, list, pinnedTeams, props.onMoveTeam, close)}
        {props.onArchiveTeam && <><hr /><MenuItem icon={Archive} label="Archive group" onSelect={() => { close(); void props.onArchiveTeam!(team.id) }} /></>}
      </>}</MenuButton>
    </div>
  }

  const archived = (projectId: string | null, close: () => void) => props.archive && <ArchivedPanel source={props.archive} allBots={bots}
    bots={bots.filter((bot) => inProject(bot, projectId))} inScope={(team) => inProject(team, projectId)}
    onDelete={(what) => { close(); setDeleting(what) }} />

  const personalBots = shownBots.filter((bot) => inProject(bot, null))
  const personalTeams = shownTeams.filter((team) => inProject(team, null))
  const shownProjects = projects.filter((project) => inSource(project.projectId, source) && (!q || foldSearch(project.name).includes(q)
    || shownBots.some((bot) => bot.projectId === project.projectId) || shownTeams.some((team) => team.projectId === project.projectId)))
  const countArchived = async (projectId: string) => {
    const [chats, groups] = await Promise.all([props.archive!.chats(bots.filter((bot) => inProject(bot, projectId)).map((bot) => bot.id)), props.archive!.groups()])
    return chats.length + groups.filter((team) => inProject(team, projectId)).length
  }
  const create = (projectId: string | null, close: () => void) => <>
    <MenuItem icon={MessageCircle} label="New bot" onSelect={() => { close(); props.onCreateBot(projectId) }} />
    <MenuItem icon={Users} label="New group" onSelect={() => { close(); props.onCreateTeam(projectId) }} />
  </>

  return (
    <aside className="gb-left-sidebar" style={{ width: `${props.width}px` }} aria-label="Conversations sidebar">
      <div className="gb-side-top">
        <SidebarSearch label="Search bots, groups and projects" value={searchQuery} onChange={props.onSearchChange} />
        <ProjectFilter projectIds={projects.map((project) => project.projectId)} value={source} onChange={setSource} />
        <MenuButton label="New bot, group or project" width={200} icon={<Plus {...icon} />}>{close => <>
          {create(activeProjectId ?? null, close)}
          {props.onAddProject && <MenuItem icon={Folder} label="Add project" onSelect={() => { close(); props.onAddProject!() }} />}
        </>}</MenuButton>
      </div>

      <div className="gb-side-scroll">
        {props.chatSearch?.active && <SearchResults state={props.chatSearch}/>}
        {(!props.chatSearch?.active || Boolean(shownProjects.length || personalBots.length || personalTeams.length)) && <>
        <section data-testid="sidebar-projects">
          <div className="gb-side-label"><span>Projects</span></div>
          {shownProjects.map((project) => {
            const id = project.projectId
            const open = Boolean(q) || !folded[id]
            const projectBots = shownBots.filter((bot) => bot.projectId === id)
            const projectTeams = shownTeams.filter((team) => team.projectId === id)
            return <section key={id} className="gb-side-project" data-project-id={id} data-collapsed={!open}>
              {renaming?.id === id ? <div className="gb-side-rename">
                <input value={renaming.draft} maxLength={100} autoFocus aria-label="Project name" onChange={(event) => setRenaming({ id, draft: event.target.value })}
                  onKeyDown={(event) => { if (event.key === 'Enter') commitRename(); if (event.key === 'Escape') { event.preventDefault(); setRenaming(null) } }} />
                <IconButton label="Save project name" onClick={commitRename}><Check {...icon} /></IconButton>
                <IconButton label="Cancel rename" onClick={() => setRenaming(null)}><X {...icon} /></IconButton>
              </div> : <div className="gb-side-head">
                <button type="button" className="gb-list-row gb-list-row--sm" aria-expanded={open} title={project.path} onClick={() => setFolded((prev) => ({ ...prev, [id]: open }))}>
                  <ProjectIcon projectId={id} name={project.name} />
                  <strong className="gb-grow">{project.name}</strong>
                  {project.availability !== 'available' && <span className="gb-side-waiting" title="Reconnect folder in Terminal" aria-label="Reconnect folder" role="img"><TriangleAlert size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /><b>Reconnect</b></span>}
                </button>
                <span className="gb-side-tools">
                  <IconButton label={`New chat in ${project.name}`} onClick={() => { const bot = props.chatBotOf?.(id); if (bot) props.onNewChat?.(bot.id); else props.onCreateBot(id) }}><SquarePen {...icon} /></IconButton>
                  <ProjectMenu project={project} props={props} create={(close) => create(id, close)} archived={(close) => archived(id, close)} countArchived={() => countArchived(id)}
                    rename={() => setRenaming({ id, draft: project.name })} />
                </span>
                <ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-side-chevron" data-open={open || undefined} aria-hidden="true" />
              </div>}
              {open && <div className="gb-side-children" role="group" aria-label={`${project.name} conversations`}>
                <ProjectWorktrees projectId={id} current={id === currentProjectId} />
                {projectBots.length > 0 && <div className="gb-side-sub">Bots</div>}
                {projectBots.map(botRow)}
                {projectTeams.length > 0 && <div className="gb-side-sub">Groups</div>}
                {projectTeams.map(teamRow)}
                {!projectBots.length && !projectTeams.length && !q && <button type="button" className="gb-list-row gb-side-empty" onClick={() => props.onCreateBot(id)}><Plus {...icon} />New bot</button>}
              </div>}
            </section>
          })}
          {!shownProjects.length && (projects.length > 0 ? <p className="gb-side-note">{q ? 'No matching projects' : `No ${source} projects`}</p>
            : props.onAddProject ? <button type="button" className="gb-list-row gb-side-empty" onClick={props.onAddProject}><FolderPlus {...icon} />Add project</button>
              : <p className="gb-side-note">No projects connected</p>)}
        </section>

        <section className="gb-side-personal" aria-label="Personal">
          <div className="gb-side-label"><span>Personal</span>
            {props.archive && <MenuButton label="Archived" kind="dialog" width={340} icon={<Archive {...icon} />}>{(close) => archived(null, close)}</MenuButton>}
            <MenuButton label="New personal bot or group" width={200} icon={<Plus {...icon} />}>{(close) => create(null, close)}</MenuButton>
          </div>
          {personalBots.map(botRow)}
          {props.teamsLoading ? <p className="gb-side-note">Loading groups…</p> : props.teamsError ? <p className="gb-side-note" role="alert" data-error>{props.teamsError}</p> : personalTeams.map(teamRow)}
          {q && !personalBots.length && !personalTeams.length && <p className="gb-side-note">No matching personal bots or groups</p>}
        </section>

        {shownTasks.length > 0 && props.onSelectPrivateTask && <section className="gb-side-personal" aria-label="Private tasks">
          <div className="gb-side-label"><span>Private tasks</span>
            {shownTasks.some((task) => isTaskFinished(task.status)) && <button type="button" className="gb-section-action" title="Hide finished tasks here; their chats stay in the group"
              onClick={() => {
                const next = new Set(clearedTasks)
                shownTasks.filter((task) => isTaskFinished(task.status) && task.teamRunId !== props.activePrivateTaskId).forEach((task) => next.add(task.teamRunId))
                writeClearedTasks(next)
                setClearedTasks(next)
              }}>Clear finished</button>}
          </div>
          {shownTasks.slice(0, 8).map((task) => {
            const bot = bots.find((item) => item.id === task.assignedBotId)
            const label = `${bot?.name ?? task.assignedBotId}: ${task.objective}`
            return <button key={task.teamRunId} type="button" data-sidebar-private-task={task.teamRunId} className="gb-list-row" title={label}
              aria-current={task.teamRunId === props.activePrivateTaskId || undefined} onClick={() => props.onSelectPrivateTask!(task)}>
              {bot && <BotAvatar config={bot.avatar} status="idle" size={22} />}<span className="gb-grow">{label}</span><small>{taskStatusLabel(task.status)}</small></button>
          })}
        </section>}
        </>}
      </div>

      <SidebarFoot label="Hide left sidebar" collapsed={false} onToggle={props.onToggle} onOpenSettings={props.onOpenSettings} />

      {deletingBot && createPortal(<DeleteBotAsk name={deletingBot.bot.name} conversations={deletingBot.chats}
        groups={teams.filter((team) => team.memberBotIds.includes(deletingBot.bot.id)).map((team) => team.name)}
        onDelete={() => props.onDeleteBot?.(deletingBot.bot.id)} onClose={() => setDeletingBot(null)} />, document.body)}
      {deleting && createPortal(<AskDialog
        title={deleting.kind === 'chat' ? `Delete "${deleting.session.title}"?` : deleting.kind === 'group' ? `Delete ${deleting.team.name} for good?` : `Delete ${deleting.sessions.length} archived ${deleting.sessions.length === 1 ? 'chat' : 'chats'}?`}
        text={deleting.kind === 'group' ? 'Its runs and messages go too.' : "You can't undo this."}
        note={deleting.kind === 'group' ? 'This cannot be undone.' : 'Files in the project are not touched.'}
        confirm={deleting.kind === 'group' ? 'Delete forever' : 'Delete'} failed="It could not be deleted"
        onConfirm={() => props.onDeleteArchived?.(deleting)} onClose={() => setDeleting(null)} />, document.body)}
    </aside>
  )
}

type RailProps = Pick<LeftSidebarProps, 'bots' | 'teams' | 'projects' | 'organization' | 'activeBotId' | 'activeTeamId' | 'unreadCountByBot' | 'waitingBotIds'
  | 'onSelectBot' | 'onSelectTeam' | 'chatBotOf' | 'onCreateBot' | 'onCreateTeam' | 'onAddProject' | 'onOpenSettings' | 'onToggle'>
/** The folded panel: a column of 48 with the projects, then the bots and groups of no project. A project opens the bot used there last. */
export function LeftRail(props: RailProps) {
  const { bots, teams, projects = [], organization, unreadCountByBot = {}, waitingBotIds } = props
  const known = new Set(projects.map((project) => project.projectId))
  const personal = (item: { projectId?: string | null }) => !item.projectId || !known.has(item.projectId)
  const current = props.activeTeamId ? teams.find((team) => team.id === props.activeTeamId)?.projectId : bots.find((bot) => bot.id === props.activeBotId)?.projectId
  const note = (of: WorkspaceBot[]) => of.some((bot) => waitingBotIds?.has(bot.id)) ? 'waiting' : of.some((bot) => (unreadCountByBot[bot.id] ?? 0) > 0) ? 'unread' : undefined
  const cell = (id: string, name: string, mark: ReactNode, active: boolean, onClick: () => void, news?: 'waiting' | 'unread') =>
    <button key={id} type="button" className="gb-rail-cell" data-gaze-area aria-current={active || undefined} aria-label={news ? `${name}, ${news === 'waiting' ? 'approval needed' : 'unread'}` : name}
      title={news ? `${name}\n${news === 'waiting' ? 'Approval needed' : 'Unread'}` : name} onClick={onClick}>{mark}{news && <i data-news={news} aria-hidden="true" />}</button>
  const ownBots = orderSidebarItems(bots, organization?.pinnedBotIds ?? [], organization?.botOrder ?? []).filter(personal)
  const ownTeams = orderSidebarItems(teams, organization?.pinnedTeamIds ?? [], organization?.teamOrder ?? []).filter(personal)
  return <aside className="gb-left-sidebar gb-side-rail" aria-label="Conversations sidebar, folded">
    <RailSearch />
    <MenuButton label="New bot, group or project" width={200} icon={<Plus {...icon} />}>{close => <>
      <MenuItem icon={MessageCircle} label="New bot" onSelect={() => { close(); props.onCreateBot(current ?? null) }} />
      <MenuItem icon={Users} label="New group" onSelect={() => { close(); props.onCreateTeam(current ?? null) }} />
      {props.onAddProject && <MenuItem icon={Folder} label="Add project" onSelect={() => { close(); props.onAddProject!() }} />}
    </>}</MenuButton>
    <div className="gb-rail-list">
      {projects.map((project) => cell(project.projectId, project.name, <ProjectIcon projectId={project.projectId} name={project.name} />, project.projectId === current, () => {
        const bot = props.chatBotOf?.(project.projectId)
        // Nothing to open there yet: the whole panel shows what the project offers.
        if (bot) props.onSelectBot(bot.id); else props.onToggle()
      }, note(bots.filter((bot) => bot.projectId === project.projectId))))}
      {projects.length > 0 && ownBots.length + ownTeams.length > 0 && <hr />}
      {ownBots.map((bot) => cell(bot.id, bot.name, <ListAvatar bot={bot} waiting={waitingBotIds?.has(bot.id)} />, bot.id === props.activeBotId, () => props.onSelectBot(bot.id), note([bot])))}
      {ownTeams.map((team) => cell(team.id, team.name, <TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} size={22} />, team.id === props.activeTeamId, () => props.onSelectTeam(team.id)))}
    </div>
    <SidebarFoot label="Show left sidebar" collapsed onToggle={props.onToggle} onOpenSettings={props.onOpenSettings} />
  </aside>
}

function BotMenu({ bot, pinned, props, moves, onDelete }: { bot: WorkspaceBot; pinned: boolean; props: LeftSidebarProps; moves: (close: () => void) => ReactNode; onDelete: () => void }) {
  const [archived, setArchived] = useState<number>()
  return <MenuButton label={`More actions for ${bot.name}`} title="More" width={240} className="gb-icon-btn gb-side-more" icon={<Ellipsis {...icon} />}
    onOpen={() => { setArchived(undefined); void props.archive?.chats([bot.id]).then((list) => setArchived(list.length)).catch(() => {}) }}>{close => <>
    {props.onNewChat && <MenuItem icon={SquarePen} label="New chat" onSelect={() => { close(); props.onNewChat!(bot.id) }} />}
    {props.onShowArchivedChats && <MenuItem icon={Archive} label="Archived chats" note={archived} onSelect={() => { close(); props.onShowArchivedChats!(bot.id) }} />}
    <hr />
    {props.onEditBot && <MenuItem icon={Settings2} label="Edit bot" onSelect={() => { close(); props.onEditBot!(bot.id) }} />}
    {props.onDuplicateBot && <MenuItem icon={Copy} label="Duplicate" onSelect={() => { close(); void props.onDuplicateBot!(bot.id) }} />}
    {props.onTogglePinBot && <MenuItem icon={pinned ? PinOff : Pin} label={pinned ? 'Unpin bot' : 'Pin bot'} onSelect={() => { close(); props.onTogglePinBot!(bot.id) }} />}
    {moves(close)}
    {props.onDeleteBot && <><hr /><MenuItem icon={Trash2} label="Delete bot" danger onSelect={() => { close(); onDelete() }} /></>}
  </>}</MenuButton>
}

function ProjectMenu({ project, props, create, archived, countArchived, rename }: {
  project: ProjectEntry; props: LeftSidebarProps; create: (close: () => void) => ReactNode; archived: (close: () => void) => ReactNode; countArchived: () => Promise<number>; rename: () => void
}) {
  const [showArchive, setShowArchive] = useState(false)
  const [count, setCount] = useState<number>()
  const bot = props.chatBotOf?.(project.projectId)
  return <MenuButton label={`Project options for ${project.name}`} title="More: new bot or group, archived, rename, remove" kind={showArchive ? 'dialog' : 'menu'} width={showArchive ? 340 : 240}
    icon={<Ellipsis {...icon} />} onOpen={() => { setShowArchive(false); setCount(undefined); if (props.archive) void countArchived().then(setCount, () => {}) }}>{close => showArchive ? archived(close) : <>
    {bot && props.onNewChat && <MenuItem icon={SquarePen} label="New chat" note={bot.name} onSelect={() => { close(); props.onNewChat!(bot.id) }} />}
    {create(close)}
    <hr />
    {props.archive && <MenuItem icon={Archive} label="Archived" note={count} onSelect={() => setShowArchive(true)} />}
    {props.onRenameProject && <MenuItem icon={Settings2} label="Rename project" onSelect={() => { close(); rename() }} />}
    {props.onRemoveProject && <><hr /><MenuItem icon={Trash2} label="Remove project" danger onSelect={() => { close(); void props.onRemoveProject!(project.projectId) }} /></>}
  </>}</MenuButton>
}

/** The project's branch, and its other Git worktrees when opened, read from the same registry as Terminal. Pressing one opens it beside the chat. */
function ProjectWorktrees({ projectId, current }: { projectId: string; current: boolean }) {
  const [worktrees, setWorktrees] = useState<WorktreeEntry[]>([])
  useEffect(() => {
    let active = true
    let retry: ReturnType<typeof setTimeout> | undefined
    // The daemon can be slow right after start; a failed read tries again instead of leaving the list empty.
    const load = (attempt = 0) => {
      clearTimeout(retry)
      void window.ghostBot?.listProjectWorktrees?.(projectId)
        .then(value => { if (active) setWorktrees(value.kind === 'git' ? value.worktrees : []) })
        .catch(() => { if (active && attempt < 5) retry = setTimeout(() => load(attempt + 1), 2000 * (attempt + 1)) })
    }
    const reload = () => load()
    load()
    window.addEventListener(projectsChanged, reload)
    return () => { active = false; clearTimeout(retry); window.removeEventListener(projectsChanged, reload) }
  }, [projectId])
  const foldKey = 'ghost-chat-worktrees-open:' + projectId
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(foldKey) === 'true' } catch { return false } })
  if (worktrees.length === 0) return null
  const toggle = () => { setOpen(!open); try { localStorage.setItem(foldKey, String(!open)) } catch { /* optional */ } }
  const labelOf = (entry: WorktreeEntry) => entry.branch ?? (entry.detached ? 'Detached HEAD' : entry.path.split(/[\\/]/).pop() ?? entry.path)
  const primary = worktrees.find(entry => entry.kind === 'primary') ?? worktrees[0]!
  return <div role="group" aria-label="Worktrees">
    <button type="button" className="gb-list-row gb-side-branch" data-current={current || undefined} aria-expanded={open} onClick={toggle} title={`${labelOf(primary)}\n${open ? 'Hide worktrees' : 'Show worktrees'}`}>
      <GitBranch size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /><span className="gb-grow">{labelOf(primary)}</span>
      <span>{worktrees.length}</span><ChevronDown size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} data-open={open || undefined} aria-hidden="true" />
    </button>
    {open && worktrees.slice(0, 8).map(entry => <button key={entry.worktreeId} type="button" className="gb-list-row gb-side-branch gb-side-worktree" title={`${labelOf(entry)}\n${entry.path}\nOpen beside the chat`}
      onClick={() => requestWorkspace({ kind: 'worktree', owner: projectId, projectId: entry.projectId, worktreeId: entry.worktreeId })}>
      <span className="gb-grow">{labelOf(entry)}</span>
      {entry.kind === 'primary' && <em className="gb-side-tag">primary</em>}
      {entry.availability !== 'available' && entry.availability !== 'not-registered' && <span className="gb-side-waiting" role="img" title="Folder not available" aria-label="Folder not available"><TriangleAlert size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /></span>}
    </button>)}
    {open && worktrees.length > 8 && <p className="gb-side-note">{worktrees.length - 8} more in Terminal</p>}
  </div>
}
