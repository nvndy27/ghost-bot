import { useEffect, useState } from 'react'
import type { PrivateTaskChatRecord } from '@ghost-bot/shared-types/ipc'
import { ComputerTab } from './computer/ComputerTab.tsx'
import { Loader2, Settings2 } from 'lucide-react'
import { openFileRefEvent } from '../state/fileRef.ts'
import type { SessionStats } from '../state/sessionStats.ts'
import type { ChatMessage, ToolStep, WorkspaceBot } from '../types/workspace.ts'
import { pickCell, usePanelCell, type PanelMode } from '../workspace/panelCell.ts'
import { panelTerminalEvent, requestWorkspace } from '../workspace/workspaceEvents.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { ChatTerminal, PanelProject, TerminalOverview, TerminalRows, WorkTimes } from './PanelParts.tsx'
import { PanelShell, TERMINAL_SECTIONS, TerminalSection, usePanelSection } from './PanelShell.tsx'
import { WorkspaceBrowserTab } from './workspace/WorkspaceBrowserTab.tsx'

export interface RightPanelProps {
  mode?: PanelMode
  collapsed?: boolean
  onToggle?: () => void
  stats?: SessionStats
  onCompact?: () => void
  filesInUse?: React.ReactNode
  width: number
  visible?: boolean
  bot: WorkspaceBot | null
  projectName?: string
  conversationTitle?: string
  activeTasks: ToolStep[]
  /** A link was just opened in the Browser. */
  showBrowser?: boolean
  onBrowserShown?: () => void
  delegatedTasks?: PrivateTaskChatRecord[]
  messages?: ChatMessage[]
  isMockMode: boolean
  onSelectPrivateTask?: (task: PrivateTaskChatRecord) => void
  onEditBot?: () => void
  onOpenTerminal?: (terminalId?: string) => void
}

const formatTokens = (value: number) => value >= 1_000_000 ? `${+(value / 1_000_000).toFixed(1)}M` : value >= 1000 ? `${+(value / 1000).toFixed(1)}k` : String(value)

/** How full the conversation is, as a ring; the numbers are its name and tooltip. */
function ContextRing({ stats }: { stats?: SessionStats | undefined }) {
  const used = stats?.contextTokens
  const percent = used && stats.contextWindow ? Math.min(100, Math.round(used * 100 / stats.contextWindow)) : undefined
  const said = `Context window: ${!used ? 'shows after the next reply' : percent === undefined
    ? `${formatTokens(used)} tokens; this provider does not report the window size`
    : `${formatTokens(used)} of ${formatTokens(stats.contextWindow!)} tokens, ${percent}%`}`
  return <span className="gb-context-ring" role="img" aria-label={said} title={said} data-full={(percent ?? 0) >= 80 || undefined}>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" strokeWidth="3.5" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      {percent !== undefined && <circle className="gb-context-ring-used" cx="12" cy="12" r="9" pathLength="100" strokeDasharray={`${percent} 100`} transform="rotate(-90 12 12)" />}
    </svg>{percent !== undefined && <small>{percent}%</small>}
  </span>
}

export function RightPanel({
  mode = 'chat', collapsed = false, onToggle = () => {}, width, visible = true, bot, projectName, conversationTitle,
  filesInUse, activeTasks, delegatedTasks = [], messages = [], isMockMode, onSelectPrivateTask, onEditBot, onOpenTerminal, stats, onCompact,
  showBrowser, onBrowserShown,
}: RightPanelProps) {
  // Kept across remounts: the panel moves between Chat and Split/Terminal.
  const [section, setSection] = usePanelSection()
  const { terminals, all, terminal } = usePanelCell(bot?.projectId, mode)
  const [gitFocus, setGitFocus] = useState<{ path?: string }>({})
  const openGit = window.ghostBot?.listWorkspaceRuntimes ? (path?: string) => { setGitFocus({ path }); setSection('git') } : undefined
  // A file clicked in a reply opens in Files; Terminal's Files body does the opening. It belongs to the chat, not to a pane.
  useEffect(() => {
    const show = () => { pickCell(null); setSection('files') }
    window.addEventListener(openFileRefEvent, show)
    return () => window.removeEventListener(openFileRefEvent, show)
  }, [setSection])
  useEffect(() => {
    const show = () => setSection('preview')
    window.addEventListener(panelTerminalEvent, show)
    return () => window.removeEventListener(panelTerminalEvent, show)
  }, [setSection])
  useEffect(() => {
    if (!showBrowser) return
    setSection('browser')
    onBrowserShown?.()
  }, [showBrowser, onBrowserShown])

  const delegated = bot ? delegatedTasks.filter(task => task.assignedBotId === bot.id &&
    ['queued', 'running', 'pending', 'awaiting_approval', 'cancelling'].includes(task.status)) : []
  const running = activeTasks.filter(task => task.status === 'running')
  const reply = messages.filter(message => message.role === 'assistant').at(-1)
  const since = reply?.createdAt ? Date.parse(reply.createdAt) : undefined
  const ended = reply?.endedAt ? Date.parse(reply.endedAt) : undefined
  // The panel is about the folder of the pane it shows.
  const projectId = terminal?.projectId ?? bot?.projectId
  const folder = bot?.workspacePath.trim()
  // In the chat, a picked terminal is shown itself and can be typed in; elsewhere it is in the centre already.
  const live = mode === 'chat' && terminal
  // Always the chat's project, also while the panel shows a terminal of another one.
  const newTerminal = window.ghostBot?.listWorkspaceRuntimes ? () => requestWorkspace({ kind: 'create', projectId: bot?.projectId }) : undefined

  // Terminal lists its panes on the left; the chat has them here, and Split those that are not the one shown.
  const terminalRows = mode !== 'terminal' && <TerminalRows title={terminal ? 'Other terminals' : 'Terminals'} home={bot?.projectId} mode={mode} onNew={newTerminal}
    terminals={terminal ? all.filter(item => item.id !== terminal.id) : all} />

  return (
    <PanelShell label="Preview and browser panel" testId="chat-context-panel" width={width} collapsed={collapsed} onToggle={onToggle} mode={mode}
      section={section} onSelect={next => { setGitFocus({}); setSection(next) }} terminals={terminals} terminal={terminal}
      chat={{ name: bot?.name ?? 'Chat', mark: bot && <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={20} motion={{ id: bot.id, as: 'list' }} /> }}>
      {section === 'preview' && live && <ChatTerminal terminal={terminal} />}
      {section === 'preview' && !live && <>
        <div className="gb-panel-body">
          {terminal ? <TerminalOverview terminal={terminal} mode={mode} /> : bot && <>
            <header className="gb-panel-title"><h1 title={conversationTitle ?? bot.name}>{conversationTitle ?? bot.name}</h1>
              {reply && (ended || reply.streaming) ? <WorkTimes since={since} ended={ended} /> : null}</header>
            {delegated.length + running.length > 0 && <section className="gb-panel-rows" aria-label="In progress">
              <h2>In progress<span>{delegated.length + running.length}</span></h2>
              {delegated.map(task => <button key={task.teamRunId} type="button" className="gb-list-row gb-list-row--sm" disabled={!onSelectPrivateTask}
                aria-label={`Open task chat: ${task.objective}`} title={`Delegated to this bot: ${task.objective}\nOpen task chat`} onClick={() => onSelectPrivateTask?.(task)}>
                <Loader2 size={15} className="gb-spin" aria-hidden="true" /><span className="gb-grow">{task.objective}</span><small>Task chat</small></button>)}
              {running.map(task => <div key={task.id} className="gb-list-row gb-list-row--sm" title={task.label}>
                <Loader2 size={15} className="gb-spin" aria-hidden="true" /><span className="gb-grow">{task.label}</span></div>)}
            </section>}
          </>}
          {!terminal && filesInUse}
          {(projectId || folder) && <PanelProject projectId={projectId} clean={Boolean(terminal)} refresh={stats?.activity.filter(item => item.done).length ?? 0}
            onOpenGit={openGit} name={terminal ? terminal.place : projectName ?? folder?.split('/').filter(Boolean).at(-1)} folder={terminal ? undefined : folder} onOpenTerminal={onOpenTerminal && (() => onOpenTerminal())}>{terminalRows}</PanelProject>}
          {!projectId && !folder && terminalRows}
        </div>
        {/* The context ring, Compact and Configure are the chat's, not a terminal's. */}
        {bot && !terminal && <footer className="gb-panel-foot">
          <ContextRing stats={stats} />
          {onCompact && stats?.contextTokens ? <button type="button" className="gb-btn gb-btn-sm" onClick={onCompact}>Compact</button> : null}
          {onEditBot && <IconButton className="gb-panel-configure" label="Configure bot" title="Configure" onClick={onEditBot}><Settings2 size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>}
        </footer>}
      </>}
      {TERMINAL_SECTIONS.map(item => section === item.id && <TerminalSection key={item.id} tab={item.tab} projectId={projectId} focusPath={item.id === 'git' ? gitFocus.path : undefined} />)}
      {section === 'browser' && <div className="gb-browser-drawer-wrap"><WorkspaceBrowserTab visible={visible} isMockMode={isMockMode} bots={bot ? [bot] : []} /></div>}
      {section === 'computer' && <ComputerTab bots={bot ? [bot] : []} onBrowser={() => setSection('browser')} />}
    </PanelShell>
  )
}
