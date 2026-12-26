import type { PreparedLiveTeamPlan } from '@ghost-bot/shared-types/ipc'
import type { ChatSearchHitDto } from '@ghost-bot/shared-types/ipc'
import { EmptyTeam, TeamAvatar } from './TeamAvatar.tsx'
import { addPlanStep, partPrompt, planStepLimit, removePlanStep, movePlanStep, movePlanStepTo, renamePlanStep, stepNames, updatePlanStep, type TeamPlan, type TeamPlanDraft } from '../state/teamPlan.ts'
import { useKept } from '../state/keptText.ts'
import { mentionNames } from '../state/mentions.ts'
import { shortDate } from '../state/userText.ts'
import { TeamDiscussionView } from './TeamDiscussionView.tsx'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { PrivateTaskChatRecord, TeamDiscussionPage, TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { AlertCircle, Check, ChevronDown, Circle, GripVertical, Loader2, MessageCircle, ListTodo, Settings2, ShieldCheck, SquarePen } from 'lucide-react'
import type { WorkspaceBot } from '../types/workspace.ts'
import { useComposerTextareaHeight } from '../hooks/useComposerTextareaHeight.ts'
import { plainRunNote, taskStatusLabel } from '../state/taskStatus.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { PinnedApprovals } from './PinnedApprovals.tsx'
import { ComposerSendButton } from './ComposerSendButton.tsx'
import { ChatBar, ProjectCrumb, type ChatNav } from './HeaderTools.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { MenuButton, MenuItem } from './Menu.tsx'
import { AssistantMessage, CopyMessage, UserMessage } from './MessageList.tsx'

export interface TeamWorkspaceViewProps {
  searchHit?: ChatSearchHitDto
  searchControls?: React.ReactNode
  onLeaveSearch?: () => void
  conflictBanner?: ReactNode
  team: TeamRecordDto
  bots: WorkspaceBot[]
  runs: Array<Record<string, unknown>>
  /** Explicit initial view for a validated daily-summary Group run target. */
  openAdvanced?: boolean
  activeRun: Record<string, unknown> | null
  tasks: Array<Record<string, unknown>>
  approvals: Array<Record<string, unknown>>
  messages: Array<Record<string, unknown>>
  diagnostics: Record<string, unknown> | null
  planPreview: Record<string, unknown> | null
  planPreviewError: string | null
  /** The plan Preview plan shows, editable; Start runs it for the same goal. */
  planDraft?: TeamPlanDraft | null
  writingPlan?: boolean
  livePlannerPreview?: (PreparedLiveTeamPlan&{goal:string})|null
  livePlannerRunning?: boolean
  onRunLivePlanner: (goal:string)=>Promise<void>
  runError: string | null
  isMockMode: boolean
  startingRun: boolean
  cancellingRun: boolean
  /** The bar's sidebar, Back and Forward buttons and its bell, the same as in a bot's chat. */
  nav: ChatNav
  bell?: ReactNode
  project?: { projectId: string; name: string } | null
  /** The groups of the same place, to switch between. */
  teams: TeamRecordDto[]
  onSelectTeam: (teamId: string) => void
  onSelectBot: (botId: string) => void
  onSaveNote?: (botId: string, text: string) => Promise<void>
  onSelectRun: (teamRunId: string) => void
  onPreviewPlan: (goal: string, plan?: TeamPlan) => Promise<void>
  onGeneratePlan: (goal: string) => Promise<void>
  onDiscardPlan: () => void
  onStartRun: (goal: string) => Promise<boolean>
  onCancelRun: (teamRunId: string) => Promise<void>
  onResolveApproval: (runId: string, approvalId: string, decision: 'approved' | 'denied') => Promise<void>
  /** An approval was answered in the discussion: read the run on screen again. */
  onApprovalAnswered?: () => void
  onEditTeam: () => void
  onOpenPrivateTask?: (task: PrivateTaskChatRecord) => void
  onTasksChanged?: () => void
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

/** Preview plan's steps: who does each and what they are asked, with add and remove. Changes are checked again by the daemon. */
function PlanEditor({ draft, team, bots, onChange }: {
  draft: TeamPlanDraft
  team: TeamRecordDto
  bots: WorkspaceBot[]
  onChange: (plan: TeamPlan) => void
}) {
  const { plan } = draft
  const [editName, setEditName] = useState<{key:string; name:string}|null>(null)
  const [renameError,setRenameError] = useState(false)
  const [undo,setUndo] = useState<{before:TeamPlan; after:TeamPlan}|null>(null)
  const drag = useRef<string|null>(null)
  const stepName = stepNames(plan.tasks.map((task) => task.planKey))
  const name = (id: string) => bots.find((bot) => bot.id === id)?.name ?? id
  const full = plan.tasks.length + 1 >= planStepLimit(team.bounds)
  const nextMember = team.memberBotIds.find((id) => id !== team.leadBotId && !plan.tasks.some((task) => task.assignedBotId === id))
    ?? team.memberBotIds.find((id) => id !== team.leadBotId) ?? team.leadBotId
  const change = (next: TeamPlan) => { if (next!==plan) {setUndo(null);onChange(next)} }
  const remove = (key:string) => {
    const next=removePlanStep(plan,key)
    if(next!==plan){setUndo({before:plan,after:next});onChange(next)}
  }
  const canUndo=undo!==null && JSON.stringify(undo.after)===JSON.stringify(plan)
  const edit = (key:string) => {
    if(key==='lead_synthesis')return
    setRenameError(false);setEditName({key,name:stepName(key)})
  }
  const saveName = () => {
    if(!editName)return
    if(editName.name.trim()===stepName(editName.key)){setEditName(null);setRenameError(false);return}
    const next=renamePlanStep(plan,editName.key,editName.name)
    if(next===plan){setRenameError(true);return}
    setEditName(null);setRenameError(false);change(next)
  }
  return <>
    <ol className="gb-plan-steps">
      {plan.tasks.map((task) => <li key={task.planKey} className="gb-plan-step" tabIndex={0}
        onDragOver={event=>{if(drag.current && task.planKey!=='lead_synthesis'){event.preventDefault();event.dataTransfer.dropEffect='move'}}}
        onDrop={event=>{event.preventDefault();const from=drag.current;drag.current=null;if(from)change(movePlanStepTo(plan,from,task.planKey))}}
        onKeyDown={(event) => {
          if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            event.preventDefault(); onChange(movePlanStep(plan, task.planKey, event.key === 'ArrowUp' ? -1 : 1));setUndo(null)
          }
          if (event.target === event.currentTarget && event.key === 'Delete') {
            event.preventDefault(); remove(task.planKey)
          }
          if (event.target === event.currentTarget && event.key === 'Enter' && !event.ctrlKey) {
            event.preventDefault(); edit(task.planKey)
          }
        }}>
        <div className="gb-plan-step-head">
          {task.planKey!=='lead_synthesis' && <button type="button" className="gb-plan-drag" draggable
            aria-label={`Drag ${stepName(task.planKey)} to reorder`}
            onDragStart={event=>{drag.current=task.planKey;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain','gb-plan-step')}}
            onDragEnd={()=>{drag.current=null}}><GripVertical size={16} aria-hidden="true"/></button>}
          {editName?.key===task.planKey
            ? <input className="gb-input gb-plan-name-edit" aria-label="Step name" autoFocus maxLength={48} value={editName.name}
                onChange={e=>{setEditName({key:task.planKey,name:e.target.value});setRenameError(false)}}
                onKeyDown={e=>{if(e.key==='Enter'&&!e.ctrlKey){e.preventDefault();e.stopPropagation();saveName()}else if(e.key==='Escape'){e.preventDefault();setEditName(null);setRenameError(false)}}}/>
            : <button type="button" className="gb-plan-step-name gb-plan-name" disabled={task.planKey==='lead_synthesis'} onClick={()=>edit(task.planKey)}
                aria-label={`Rename ${stepName(task.planKey)}`}>{stepName(task.planKey)}</button>}
          <select disabled={task.planKey === 'lead_synthesis'} aria-label={`Who does ${stepName(task.planKey)}`} value={task.assignedBotId}
            onChange={(event) => change(updatePlanStep(plan, task.planKey, { assignedBotId: event.target.value }))}>
            {team.memberBotIds.map((id) => <option key={id} value={id}>{name(id)}{id === team.leadBotId ? ' (lead)' : ''}</option>)}
          </select>
          {draft.generated && <select className="gb-plan-reply-limit" aria-label={`Reply limit for ${stepName(task.planKey)}`} value={task.replyBudget ?? 1}
            onChange={event=>change({...plan,tasks:plan.tasks.map(step=>step.planKey===task.planKey?{...step,replyBudget:Number(event.target.value)}:step)})}>
            {Array.from({length:team.bounds.maxAttempts??2},(_,i)=>i+1).map(n=><option key={n} value={n}>{n}</option>)}
          </select>}
          {task.dependsOn?.length ? <span className="gb-muted">after {task.dependsOn.length === plan.tasks.length - 1 && plan.tasks.length > 2 ? 'all parts' : task.dependsOn.map(stepName).join(', ')}</span> : null}
          <button type="button" className="gb-btn-outline gb-plan-remove" disabled={task.planKey === 'lead_synthesis' || removePlanStep(plan, task.planKey) === plan}
            aria-label={`Remove ${stepName(task.planKey)}`} onClick={() => remove(task.planKey)}>Remove</button>
        </div>
        {editName?.key===task.planKey&&renameError&&<p role="alert" className="gb-team-problem">Use a unique, safe step name.</p>}
        <textarea className="gb-input" aria-label={`What ${stepName(task.planKey)} asks`} rows={2} maxLength={16_384}
          value={task.prompt} readOnly={task.planKey === 'lead_synthesis'}
          onChange={(event) => change(updatePlanStep(plan, task.planKey, { prompt: event.target.value }))} />
      </li>)}
    </ol>
    <div className="gb-plan-editor-footer">
      <button type="button" className="gb-btn-outline" disabled={full}
        title={full ? `Steps per run is ${planStepLimit(team.bounds)}; raise it in the group's settings for more.` : 'Add a step before the summary'}
        onClick={() => change(addPlanStep(plan, nextMember, partPrompt(draft.goal, 1, 1)))}>Add step</button>
      {canUndo&&<button type="button" className="gb-btn-outline" onClick={()=>{setUndo(null);onChange(undo.before)}}>Undo</button>}
      <span className="gb-muted">{plan.tasks.length} replies estimated, first attempts{draft.generated? ` · max ${plan.tasks.reduce((sum, step)=>sum+(step.replyBudget??1),0)} worker attempts` : ''}</span>
    </div>
  </>
}

function StepIcon({ status }: { status: string }) {
  if (status === 'completed') return <Check size={ICON_SIZE.xs} strokeWidth={2.2} className="gb-tool-dot-done" aria-hidden="true" />
  if (status === 'running') return <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" aria-hidden="true" />
  if (status === 'awaiting_approval') return <ShieldCheck size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} style={{ color: 'var(--gb-accent)' }} aria-hidden="true" />
  if (['failed', 'blocked', 'denied', 'uncertain'].includes(status)) return <AlertCircle size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} style={{ color: 'var(--gb-danger)' }} aria-hidden="true" />
  return <Circle size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
}

function isRunActive(status: string): boolean {
  return (
    status === 'pending' ||
    status === 'queued' ||
    status === 'running' ||
    status === 'awaiting_approval' ||
    status === 'cancelling'
  )
}

const readDiscussions = async (teamId: string) => (await window.ghostBot!.listTeamDiscussion({ teamId })).discussions

/** The group's discussions in the menu under its name, the last used first. */
function DiscussionRows({ teamId, current, bots, onPick }: { teamId: string; current: string | null; bots: WorkspaceBot[]; onPick: (id: string | null) => void }) {
  const [rows, setRows] = useState<TeamDiscussionPage['discussions']>([])
  useEffect(() => {
    let live = true
    if (window.ghostBot) void readDiscussions(teamId).then((found) => { if (live) setRows(found) }, () => {})
    return () => { live = false }
  }, [teamId])
  return rows.length > 0 && <><div role="group" aria-label="Discussions" className="gb-discussion-rows">
    {rows.map((row) => <button key={row.id ?? 'first'} type="button" role="menuitemradio" aria-checked={row.id === current} aria-selected={row.id === current} className="gb-list-row"
      title={mentionNames(row.title, bots)} onClick={() => onPick(row.id)}>
      <span className="gb-grow">{mentionNames(row.title, bots)}</span>
      {row.running ? <i className="pp-spin" role="img" title="Running" aria-label="Running" /> : <small>{shortDate(row.updatedAt)}</small>}</button>)}
  </div><hr /></>
}

export function TeamWorkspaceView({
  team,
  conflictBanner,
  bots,
  runs,
  activeRun, searchHit, searchControls, onLeaveSearch,
  openAdvanced=false,
  tasks,
  approvals,
  messages,
  diagnostics,
  planPreview,
  planPreviewError,
  planDraft,
  writingPlan = false,
  livePlannerPreview, livePlannerRunning=false,onRunLivePlanner,
  runError,
  isMockMode,
  startingRun,
  cancellingRun,
  nav,
  bell,
  project,
  teams,
  onSelectTeam,
  onSelectBot,
  onSaveNote,
  onSelectRun,
  onPreviewPlan,
  onGeneratePlan,
  onDiscardPlan,
  onStartRun,
  onCancelRun,
  onResolveApproval,
  onApprovalAnswered,
  onEditTeam,
  onOpenPrivateTask,
  onTasksChanged,
}: TeamWorkspaceViewProps) {
  const [goalInput, setGoalInput] = useKept('goal:' + team.id, '')
  const [advanced, setAdvanced] = useState(openAdvanced)
  /** The discussion on screen: null is the group's first, undefined until the last used one is known. */
  const [discussion, setDiscussion] = useKept<string | null | undefined>('discussion:' + team.id, undefined)
  // A validated exact search result owns the discussion identity immediately,
  // including null (the first discussion). Never render its anchor in the last
  // used discussion while waiting for a state-changing effect.
  const searchDiscussion=searchHit?.kind==='group'&&searchHit.teamId===team.id?searchHit.discussionId??null:undefined
  const effectiveDiscussion=searchDiscussion!==undefined?searchDiscussion:discussion
  const viewAdvanced=searchDiscussion===undefined&&advanced
  const exactRef=useRef(searchDiscussion);exactRef.current=searchDiscussion
  useEffect(() => {
    if (discussion !== undefined || searchDiscussion!==undefined || !window.ghostBot) return
    let live = true
    void readDiscussions(team.id).then((found) => { if (live&&exactRef.current===undefined) setDiscussion(found[0]?.id ?? null) }, () => { if (live&&exactRef.current===undefined) setDiscussion(null) })
    return () => { live = false }
  }, [team.id, discussion,searchDiscussion])
  useEffect(()=>{
    if (searchDiscussion===undefined)return
    setAdvanced(false)
    setDiscussion(searchDiscussion)
  },[searchDiscussion,setDiscussion])
  const newDiscussion = async () => {
    onDiscardPlan()
    onLeaveSearch?.()
    setAdvanced(false)
    // An unused discussion is as good as a new one, and may hold a draft.
    const found = await readDiscussions(team.id).catch(() => [])
    if (found.some((row) => row.id === discussion)) setDiscussion(crypto.randomUUID())
  }
  const textareaRef = useComposerTextareaHeight(goalInput)
  const listRef = useRef<HTMLDivElement>(null)
  const [resolvingIds, setResolvingIds] = useState<Record<string, boolean>>({})

  const botById = new Map(bots.map((b) => [b.id, b]))
  const leadBot = botById.get(team.leadBotId)
  const activeRunId = activeRun ? asString(activeRun.id) : ''
  const activeRunStatus = activeRun ? asString(activeRun.status, 'idle') : 'idle'
  const runIsActive = activeRunId.length > 0 && isRunActive(activeRunStatus)
  const hasUncertain =
    activeRunStatus === 'uncertain' ||
    tasks.some((t) => t.status === 'uncertain') ||
    (typeof diagnostics?.uncertainCount === 'number' && diagnostics.uncertainCount > 0)

  const readyToRun = !writingPlan && !livePlannerPreview && planDraft?.generated?.source!=='manual-live' && !planPreviewError && (!planDraft ||
    (planDraft.goal === goalInput.trim() && planPreview?.valid === true &&
      (!planDraft.generated || Boolean(planDraft.generated.confirmationId))))

  const handleSubmitGoal = async () => {
    const trimmed = goalInput.trim()
    if (!trimmed || startingRun || !readyToRun) return
    if (await onStartRun(trimmed)) setGoalInput('')
  }

  const handleApproval = async (runId: string, approvalId: string, decision: 'approved' | 'denied') => {
    if (resolvingIds[approvalId]) return
    setResolvingIds((prev) => ({ ...prev, [approvalId]: true }))
    try {
      await onResolveApproval(runId, approvalId, decision)
    } finally {
      setResolvingIds((prev) => {
        const next = { ...prev }
        delete next[approvalId]
        return next
      })
    }
  }

  const lastMessageId = asString(messages.at(-1)?.id)
  useLayoutEffect(() => {
    if (!searchHit && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [advanced, activeRunId, lastMessageId, approvals.length])

  const stepName = stepNames([...tasks].map((task) => asString(task.planKey)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))
  // The run's own first step is bookkeeping: it is listed only when it went wrong.
  const steps = tasks.filter((task) => task.planKey !== '__root__' || !['completed', 'running'].includes(asString(task.status)))

  const nothingYet = runs.length === 0 && messages.length === 0 && tasks.length === 0 && !planPreview && !planDraft && !livePlannerPreview && !writingPlan && !planPreviewError && !runError

  const previewLayers = Array.isArray(planPreview?.layers)
    ? (planPreview.layers as Array<Record<string, unknown>>)
    : []

  // Pinned right above the box in both views, so an answer is never a scroll or a tab away.
  const approvalCards = <PinnedApprovals approvals={approvals} bots={bots} busy={resolvingIds} onResolve={handleApproval} />

  return (
    <>
      <ChatBar nav={nav} tools={searchControls ?? <>
        {window.ghostBot && <IconButton label="New discussion" onClick={() => void newDiscussion()}><SquarePen size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" /></IconButton>}
        {bell}
      </>}>
        <MenuButton label={`${team.name}: switch bot or group`} title="Switch discussion, bot or group" className="gb-chat-switch" width={300} icon={<>
          <ProjectCrumb project={project} />
          <TeamAvatar appearance={team.appearance} memberIds={team.memberBotIds} bots={bots} size={20} />
          <strong className="gb-chat-header-title">{team.name}</strong>
          <ChevronDown size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </>}>{(close) => <>
          <DiscussionRows teamId={team.id} current={effectiveDiscussion ?? null} bots={bots} onPick={(id) => { close(); onDiscardPlan(); onLeaveSearch?.(); setAdvanced(false); setDiscussion(id) }} />
          {teams.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === team.id} aria-selected={item.id === team.id} className="gb-list-row"
            onClick={() => { close(); if (item.id !== team.id) onSelectTeam(item.id) }}>
            <TeamAvatar appearance={item.appearance} memberIds={item.memberBotIds} bots={bots} size={20} /><span className="gb-grow">{item.name}</span></button>)}
          {bots.filter((bot) => (bot.projectId ?? null) === (team.projectId ?? null)).map((bot) => <button key={bot.id} type="button" role="menuitemradio" aria-checked={false} className="gb-list-row"
            onClick={() => { close(); onSelectBot(bot.id) }}><BotAvatar config={bot.avatar} status="idle" size={20} /><span className="gb-grow">{bot.name}</span></button>)}
          <hr />
          <MenuItem icon={Settings2} label="Edit group" onSelect={() => { close(); onEditTeam() }} />
        </>}</MenuButton>
        <div className="gb-seg gb-team-modes" role="group" aria-label="Group view">
          <button type="button" aria-pressed={!viewAdvanced} onClick={() => {onDiscardPlan();onLeaveSearch?.();setAdvanced(false)}}><MessageCircle size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />Discussion</button>
          <button type="button" aria-pressed={viewAdvanced} title={runIsActive ? 'Group run: running' : 'Group run'} onClick={() => {onLeaveSearch?.();setAdvanced(true)}}>
            {runIsActive ? <i className="pp-spin" aria-hidden="true" /> : <ListTodo size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />}Group run</button>
        </div>
      </ChatBar>

      {!viewAdvanced && hasUncertain && <button type="button"
        className="gb-btn-outline gb-team-attention" onClick={() => {onLeaveSearch?.();setAdvanced(true)}}>
        Uncertain task outcome
      </button>}
      {!viewAdvanced && effectiveDiscussion === undefined && window.ghostBot ? <div className="gb-messages" /> : !viewAdvanced ? (
        <TeamDiscussionView searchHit={searchHit?.kind==='group' && searchHit.teamId===team.id && (searchHit.discussionId??null)===effectiveDiscussion?searchHit:undefined}
          key={`${team.id}:${effectiveDiscussion ?? ''}`}
          discussionId={effectiveDiscussion ?? undefined}
          team={team}
          bots={bots}
          isMockMode={isMockMode}
          onOpenPrivateTask={onOpenPrivateTask}
          onTasksChanged={onTasksChanged}
          conflictBanner={conflictBanner}
          onSaveNote={onSaveNote}
          runApprovals={approvals}
          onApprovalAnswered={onApprovalAnswered}
        />
      ) : (
        <>
      <div className="gb-messages" role="log" aria-label={`${team.name} group run`} ref={listRef}>
        {nothingYet ? <EmptyTeam team={team} bots={bots}
          text={`Give the group a goal. ${leadBot?.name ?? 'The lead'} splits it into steps and hands them to the members.${isMockMode ? '' : ' Each bot works with its own permission and uses your plan limits.'}`} /> :
        <div className="gb-messages-inner">
          {runs.length > 1 && (
            <select className="gb-team-run-select" aria-label="Select group run" value={activeRunId} onChange={(e) => {onLeaveSearch?.();onSelectRun(e.target.value)}}>
              {runs.map((run) => {
                const id = asString(run.id)
                return <option key={id} value={id}>{asString(run.goal, id).slice(0, 60)} ({taskStatusLabel(asString(run.status, 'unknown'))})</option>
              })}
            </select>
          )}

          {messages.map((msg, idx) => {
            const bot = botById.get(asString(msg.authorBotId))
            const target = botById.get(asString(msg.targetBotId))?.name
            const text = msg.messageType === 'worker_result' && !/^Completed \[/.test(asString(msg.content)) ? asString(msg.content) : plainRunNote(asString(msg.content), stepName, target)
            const at = new Date(asString(msg.createdAt))
            const role = asString(msg.senderType, 'worker')
            const key = asString(msg.id, String(idx))
            if (role === 'user') return <div key={key} data-search-message-id={key} data-search-reply-index=""><UserMessage text={asString(msg.content)} time={at.toLocaleString()} /></div>
            return (
              <div key={key} className="gb-assistant-turn" data-search-message-id={key} data-search-reply-index="">
                <div className="gb-assistant-author">
                  {bot && <BotAvatar config={bot.avatar} status="idle" size={24} />}
                  <span>{bot?.name ?? (asString(msg.authorBotId) || role.replaceAll('_', ' '))}</span>
                  {role === 'chief_of_staff' && <small className="gb-muted">Lead</small>}
                  {msg.untrusted === true && <small className="gb-muted" title="Written by a worker bot. Check it before relying on it.">Unverified</small>}
                  <time className="gb-muted" dateTime={asString(msg.createdAt)} title={at.toLocaleString()}>{at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                  {text.trim() && <CopyMessage text={text.trim()} />}
                </div>
                <AssistantMessage text={text} />
              </div>
            )
          })}

          {steps.length > 0 && (
            <details className="gb-card gb-team-plan" aria-label="Plan steps" open>
              <summary><strong>Plan</strong><span className="gb-muted">{steps.filter((task) => task.status === 'completed').length} of {steps.length} done</span></summary>
              {steps.map((task) => {
                const taskId = asString(task.id)
                const status = asString(task.status, 'pending')
                const botId = asString(task.assignedBotId)
                const failureReason = asString(task.sanitizedFailureReason)
                return (
                  <div key={taskId} className="gb-team-step">
                    <StepIcon status={status} />
                    <span className="gb-team-step-name">{stepName(asString(task.planKey, taskId))}</span>
                    <span className="gb-muted">{botById.get(botId)?.name ?? botId}</span>
                    <span className="gb-muted gb-team-step-status">{taskStatusLabel(status)}{typeof task.tokensUsed === 'number' && task.tokensUsed > 0 ? ` · ${task.tokensUsed.toLocaleString()} tokens` : ''}</span>
                    {failureReason && <p className="gb-team-problem">{failureReason}</p>}
                  </div>
                )
              })}
            </details>
          )}

          {livePlannerPreview&&<section className="gb-card gb-plan-preview" aria-label="Planner cost review">
            <div className="gb-card-head"><strong>Read-only planner</strong></div>
            <p>{livePlannerPreview.providerLabel} · 1 estimated bot reply, maximum 1 planner attempt.</p>
            <p>Read these project code files only:{livePlannerPreview.partial?' Limited source selection.':''}</p>
            <ul>{livePlannerPreview.files.map(file=><li key={file}>{file}</li>)}</ul>
            <p>{livePlannerPreview.workerReady?'No group steps run before you review the editable plan.':'This creates an editable draft only; real worker Run is not verified and is currently unavailable.'}</p>
            <button type="button" className="gb-btn-outline" onClick={onDiscardPlan}>Cancel</button>
            <button type="button" className="gb-btn-accent" disabled={writingPlan||livePlannerPreview.goal!==goalInput.trim()||livePlannerPreview.expiresAt<=Date.now()} onClick={()=>void onRunLivePlanner(goalInput.trim())}>Run planner</button>
          </section>}
          {writingPlan && <div role="status" className="gb-card">{!isMockMode&&!livePlannerRunning?'Preparing planner cost review… No steps are running.':'Writing plan… No steps are running.'} {!isMockMode&&<button type="button" className="gb-btn-outline" onClick={onDiscardPlan}>Cancel planner</button>}</div>}
          {planPreviewError && <div role="alert" className="gb-card gb-team-problem">{planPreviewError}</div>}

          {(planPreview || planDraft) && (
            <section className="gb-card gb-team-plan gb-plan-preview" aria-label="Plan preview" onKeyDown={event=>{if(event.ctrlKey&&event.key==='Enter'&&!event.nativeEvent.isComposing&&!(event.target instanceof HTMLInputElement&&event.target.getAttribute('aria-label')==='Step name')){event.preventDefault();void handleSubmitGoal()}}}>
              <div className="gb-card-head"><strong>Plan preview</strong>
                <button type="button" className="gb-btn-outline" onClick={onDiscardPlan} disabled={startingRun}>Discard</button>
                {planDraft && <span className="gb-muted">{planDraft.generated?.estimatedReplies ?? planDraft.plan.tasks.length} replies estimated{planDraft.generated ? ` · max ${planDraft.generated.maxReplyAttempts} attempts · ${planDraft.generated.source==='offline-mock'?'Offline mock':'Manual live'}` : ''}</span>}
                {typeof planPreview?.estimatedTotalTokens === 'number' && planPreview.estimatedTotalTokens > 0 && <span className="gb-muted">about {planPreview.estimatedTotalTokens.toLocaleString()} tokens</span>}</div>
              {planDraft?.generated&&<p className="gb-muted">{planDraft.plan.summary}</p>}
              {planDraft?.generated?.source==='manual-live'&&<p role="status">Real planner draft only. Native worker account binding is not verified yet; no worker Run is enabled.</p>}
              {planDraft ? <PlanEditor draft={planDraft} team={team} bots={bots} onChange={(plan) => void onPreviewPlan(planDraft.goal, plan)} />
                : <ol>
                {previewLayers.map((layer, idx) => <li key={idx}>
                  {(Array.isArray(layer.planKeys) ? layer.planKeys as string[] : []).map(stepNames(previewLayers.flatMap((entry) => Array.isArray(entry.planKeys) ? entry.planKeys as string[] : []))).join(', ')}</li>)}
              </ol>}
              {planPreview?.valid === false && <div role="alert">{Array.isArray(planPreview.errors) ? planPreview.errors.map((error) => asString((error as Record<string, unknown>).message)).join(' ') : 'Invalid plan'}</div>}
              {planDraft && planDraft.goal !== goalInput.trim() && <p className="gb-muted">This plan is for the goal you previewed. Preview again after changing the goal.</p>}
            </section>
          )}

          {runError && (
            <div
              role="alert"
              className="gb-card gb-team-problem"
            >
              {runError}
            </div>
          )}

          {(activeRunStatus === 'cancelling' || activeRunStatus === 'cancelled' || hasUncertain) && (
            <div
              role="status"
              className="gb-card"
              style={{
                borderColor: hasUncertain ? 'var(--gb-danger)' : 'var(--gb-border)',
                display: 'grid',
                gap: 4,
                fontSize: 13,
              }}
            >
              <strong>
                {hasUncertain
                  ? 'The result is unclear and needs your review'
                  : activeRunStatus === 'cancelling'
                    ? 'Stopping the bots that are still working…'
                    : 'Group run cancelled'}
              </strong>
              <span className="gb-muted" style={{ fontSize: 12 }}>
                {hasUncertain
                  ? 'At least one task ended without a clear result. It will not be run again automatically.'
                  : 'What was finished before the stop is kept above.'}
              </span>
            </div>
          )}


        </div>}
      </div>

      {conflictBanner}
      <div className="gb-composer-wrap">
        {approvalCards}
        <form className="gb-composer gb-composer--floating" onSubmit={(event) => { event.preventDefault(); void handleSubmitGoal() }}>
          <textarea
            ref={textareaRef}
            rows={1}
            value={goalInput}
            onChange={(e) => {if(!isMockMode&&(livePlannerPreview||writingPlan||planDraft?.generated?.source==='manual-live'))onDiscardPlan();setGoalInput(e.target.value)}}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.key === 'Enter' && !event.shiftKey && (!planDraft || event.ctrlKey)) {
                event.preventDefault()
                void handleSubmitGoal()
              }
            }}
            placeholder="Give the group a goal"
            aria-label="Group goal input"
          />
          <div className="gb-composer-footer">
            <button type="button" className="gb-composer-menu-trigger gb-composer-menu-trigger--chip" disabled={!goalInput.trim() || writingPlan || startingRun}
              title="Ask for a draft before starting" onClick={() => void onGeneratePlan(goalInput.trim())}>Write plan</button>
            <button type="button" className="gb-composer-menu-trigger gb-composer-menu-trigger--chip" disabled={!goalInput.trim() || writingPlan || startingRun}
              title="See the local template before starting" onClick={() => void onPreviewPlan(goalInput.trim())}>Use template</button>
            <ComposerSendButton
              canSend={!startingRun && readyToRun && Boolean(goalInput.trim())}
              canQueue={!startingRun && readyToRun && Boolean(goalInput.trim())}
              stopping={runIsActive}
              onStop={() => { if (!cancellingRun) void onCancelRun(activeRunId) }}
              sendLabel={planDraft ? 'Run' : 'Start group run'}
              queueLabel="Start another group run"
              stopLabel={cancellingRun ? 'Stopping group run' : 'Stop group run'}
              disabledTitle={startingRun ? 'Starting…' : 'Type a goal to start'}
            />
          </div>
        </form>
      </div>
      </>
      )}
    </>
  )
}
