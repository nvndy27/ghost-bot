import { useEffect,useState } from 'react'
import type { TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { ListChecks, MessagesSquare, RefreshCw, Settings2, Plus, Users } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { elapsed } from '../state/userText.ts'
import { usePanelCell, type PanelMode } from '../workspace/panelCell.ts'
import { ICON_SIZE, IconButton } from './IconButton.tsx'
import { ChatTerminal, PanelProject, TerminalOverview, TerminalRows } from './PanelParts.tsx'
import { PanelShell, TERMINAL_SECTIONS, TerminalSection, usePanelSection } from './PanelShell.tsx'
import { TeamAvatar } from './TeamAvatar.tsx'
import { TeamMemberCard, type MemberProviders } from './TeamMemberCard.tsx'
import {groupDecisionsChanged} from '../state/groupDecisionEvents.ts'
import { WorkspaceBrowserTab } from './workspace/WorkspaceBrowserTab.tsx'

export interface TeamRightPanelProps extends MemberProviders {
  mode?: PanelMode
  collapsed?: boolean
  onToggle?: () => void
  filesInUse?: React.ReactNode
  width: number
  team: TeamRecordDto
  bots: WorkspaceBot[]
  isMockMode: boolean
  activeRun: Record<string, unknown> | null
  tasks: Array<Record<string, unknown>>
  diagnostics: Record<string, unknown> | null
  aggregateUsage: Record<string, unknown> | null
  onEditTeam: () => void
  onRefresh: () => void
  /** Only given when the team has a registered project. */
  projectName?: string
  onOpenTerminal?: () => void
}

const asNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null
const asString = (value: unknown) => typeof value === 'string' ? value : ''

export function TeamRightPanel({
  filesInUse, mode = 'chat', collapsed = false, onToggle = () => {}, width, team, bots, isMockMode, activeRun, tasks, diagnostics, aggregateUsage,
  onEditTeam, onRefresh, projectName, onOpenTerminal, runtimeSnapshot, providerCatalog, onPermissionChange,
}: TeamRightPanelProps) {
  const decisionKey=JSON.stringify([team.id,team.projectId,team.updatedAt,team.memberBotIds,team.leadBotId,isMockMode,team.memberBotIds.map(id=>{const bot=bots.find(row=>row.id===id);return [bot?.id,bot?.projectId,bot?.workspacePath,bot?.updatedAt]})])
  const [decisionState,setDecisionState]=useState<{key:string;rows:{memoryId:string;choice:string;createdAt:string;recipientBotIds?:string[]}[]}>({key:'',rows:[]})
  const decisions=decisionState.key===decisionKey?decisionState.rows:[]
  useEffect(()=>{
    if(!team.projectId||!window.ghostBot)return
    let active=true,serial=0
    const refresh=()=>{
      const request=++serial
      setDecisionState({key:decisionKey,rows:[]})
      void window.ghostBot!.groupDecision({action:'list',teamId:team.id,discussionId:null}).then(result=>{
        if(active&&serial===request&&result.action==='list')setDecisionState({key:decisionKey,rows:result.decisions})
      }).catch(()=>{if(active&&serial===request)setDecisionState({key:decisionKey,rows:[]})})
    }
    refresh();window.addEventListener(groupDecisionsChanged,refresh);window.addEventListener('focus',refresh)
    return ()=>{active=false;window.removeEventListener(groupDecisionsChanged,refresh);window.removeEventListener('focus',refresh)}
  },[decisionKey])
  const [openMember, setOpenMember] = useState<string | null>(null)
  const [section, setSection] = usePanelSection()
  const { terminals, all, terminal } = usePanelCell(team.projectId, mode)
  const live = mode === 'chat' && terminal
  const [reload, setReload] = useState(0)
  const [gitPath, setGitPath] = useState<string>()
  const openGit = window.ghostBot?.listWorkspaceRuntimes ? (path?: string) => { setGitPath(path); setSection('git') } : undefined
  const providers = { isMockMode, runtimeSnapshot, providerCatalog, onPermissionChange }
  // The run's own first step is bookkeeping, not one of the plan's steps.
  const steps = tasks.filter(task => task.planKey !== '__root__')
  const done = steps.filter(task => task.status === 'completed').length
  const uncertain = steps.filter(task => task.status === 'uncertain').length
  const spent = elapsed(new Date(0).toISOString(), asNumber(aggregateUsage?.totalDurationMs) ?? 0)
  const tokens = asNumber(aggregateUsage?.totalTokens) ?? 0
  const quarantineReason = asString(diagnostics?.quarantineReason)
  const cancellationState = asString(diagnostics?.cancellationState)
  const projectId = terminal?.projectId ?? team.projectId
  /** What a member does in the run: the step that needs someone first, then the one at work, then the last. */
  const stepOf = (botId: string) => {
    const own = steps.filter(task => task.assignedBotId === botId)
    return own.find(task => task.status === 'awaiting_approval') ?? own.find(task => task.status === 'running') ?? own.find(task => task.status !== 'completed') ?? own.at(-1)
  }

  return (
    <PanelShell label="Group context panel" testId="team-context-panel" width={width} collapsed={collapsed} onToggle={onToggle} mode={mode}
      section={section} onSelect={next => { setGitPath(undefined); setSection(next) }} terminals={terminals} terminal={terminal}
      chat={{ name: team.name, mark: <span className="gb-group-tile"><TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} size={18} /></span> }}>
      {TERMINAL_SECTIONS.map(item => section === item.id && <TerminalSection key={item.id} tab={item.tab} projectId={projectId} focusPath={item.id === 'git' ? gitPath : undefined} />)}
      {section === 'browser' && <div className="gb-browser-drawer-wrap"><WorkspaceBrowserTab visible isMockMode={isMockMode} bots={bots.filter(bot => team.memberBotIds.includes(bot.id))} /></div>}
      {section === 'preview' && live && <ChatTerminal terminal={terminal} />}
      {section === 'preview' && !live && <>
        <section className="gb-panel-body" aria-label="Team activity panel">
          {terminal ? <TerminalOverview terminal={terminal} mode={mode} /> : <>
            <header className="gb-panel-title">
              <h1 title={team.name}>{team.name}</h1>
              {steps.length ? <>
                <p className="gb-panel-meta">
                  <span title="Steps done"><ListChecks size={13} aria-hidden="true" />{done}/{steps.length}</span>
                  {spent && <span title="Time spent">{spent}</span>}
                  {tokens > 0 && <span>{tokens.toLocaleString()} tokens</span>}
                </p>
                <div className="gb-panel-steps" role="img" aria-label={`${done} of ${steps.length} tasks done`}>
                  {steps.map((task, at) => <i key={asString(task.id) || at} data-status={asString(task.status)} />)}</div>
              </> : <p className="gb-panel-meta"><span><MessagesSquare size={13} aria-hidden="true" />Discussion</span></p>}
            </header>
            {(quarantineReason || cancellationState || uncertain > 0) && <section className="gb-panel-review" aria-label="Needs review">
              <strong>Needs review</strong>
              {cancellationState && <p>Cancellation: {cancellationState}</p>}
              {quarantineReason && <p>Quarantine: {quarantineReason}</p>}
              {uncertain > 0 && <p>{uncertain} {uncertain === 1 ? 'task' : 'tasks'} ended without a clear result and will not be run again automatically.</p>}
            </section>}
            <section className="gb-panel-members" aria-label="Members">
              <h2><Users size={13} aria-hidden="true" />Members<span>{team.memberBotIds.length}</span>
                <IconButton label="Add member" onClick={onEditTeam}><Plus size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></h2>
              {team.memberBotIds.map(memberId => <TeamMemberCard key={memberId} team={team} memberId={memberId} bot={bots.find(entry => entry.id === memberId)}
                step={activeRun ? stepOf(memberId) : undefined}
                decisionReceipts={decisions.filter(row=>row.recipientBotIds?.includes(memberId))}
                open={openMember === memberId} onToggle={() => setOpenMember(openMember === memberId ? null : memberId)} providers={providers} />)}
            </section>
          </>}
          {!terminal && filesInUse}
          {!terminal&&team.projectId&&<section className="gb-panel-members" aria-label="Decisions">
            <h2>Decisions<span>{decisions.length}</span></h2>
            {decisions.length===0?<p className="gb-muted">No decisions yet</p>:decisions.map(row=><p key={row.memoryId} data-memory-id={row.memoryId} title={row.recipientBotIds?row.choice+' · Local receipt available to: '+row.recipientBotIds.map(id=>bots.find(bot=>bot.id===id)?.name??id).join(', '):row.choice} className="gb-decision-panel-row">{row.choice}</p>)}
          </section>}
          {projectId && <PanelProject projectId={projectId} clean={Boolean(terminal)} refresh={done} reload={reload}
            onOpenGit={openGit} name={terminal ? terminal.place : projectName} onOpenTerminal={onOpenTerminal} />}
          {terminal && mode === 'split' && <TerminalRows title="Other terminals" terminals={all.filter(item => item.id !== terminal.id)} mode={mode} />}
        </section>
        {!terminal && <footer className="gb-panel-foot">
          <IconButton label="Refresh group activity" title="Refresh" onClick={() => { setReload(count => count + 1); onRefresh() }}><RefreshCw size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
          <IconButton className="gb-panel-configure" label="Edit group" title="Configure" onClick={onEditTeam}><Settings2 size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
        </footer>}
      </>}
    </PanelShell>
  )
}
