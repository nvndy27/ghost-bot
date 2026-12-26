import type { ChatSearchHitDto } from '@ghost-bot/shared-types/ipc'
import { Fragment, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { PrivateTaskChatRecord, TeamDiscussionTurn, TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { ArrowUpRight } from 'lucide-react'
import { useComposerTextareaHeight } from '../hooks/useComposerTextareaHeight.ts'
import { PinnedApprovals } from './PinnedApprovals.tsx'
import { QueuedMessages } from './QueuedMessages.tsx'
import { ComposerSendButton } from './ComposerSendButton.tsx'
import { GroupDecisionCard } from './GroupDecisionCard.tsx'
import { GroupComposerControls } from './GroupComposerControls.tsx'
import type { WorkspaceBot } from '../types/workspace.ts'
import { elapsed, errorText } from '../state/userText.ts'
import { useKept } from '../state/keptText.ts'
import { followsEnd } from '../state/followEnd.ts'
import { displayName, matchMembers, mentionIds, mentionNames, mentionQuery } from '../state/mentions.ts'
import { AssistantMessage, CopyMessage, ReplyText, SaveNote, Timer, UserMessage } from './MessageList.tsx'
import { EmptyTeam } from './TeamAvatar.tsx'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'
import { plainRunNote, taskStatusLabel } from '../state/taskStatus'

const approvalKey = (approval: Record<string, unknown>) => approval.approvalId ?? approval.id
const asText = (value: unknown) => typeof value === 'string' ? value : ''

const ACTIVE_TASK_STATUSES = new Set(['pending', 'queued', 'running', 'awaiting_approval', 'cancelling'])

export function TeamDiscussionView({
  team,
  discussionId, searchHit, conflictBanner,
  bots,
  isMockMode,
  onOpenPrivateTask,
  onTasksChanged,
  runApprovals = [],
  onApprovalAnswered,
  onSaveNote,
}: {
  /** What the group run on screen waits on; what private tasks wait on is read here. */
  conflictBanner?: React.ReactNode
  runApprovals?: Array<Record<string, unknown>>
  onApprovalAnswered?: () => void
  /** Saves a reply to the memory of the bot that wrote it. */
  onSaveNote?: (botId: string, text: string) => Promise<void>
  team: TeamRecordDto
  /** Without one, the group's first discussion. The view is keyed by it. */
  searchHit?: ChatSearchHitDto
  discussionId?: string | undefined
  bots: WorkspaceBot[]
  isMockMode: boolean
  onOpenPrivateTask?: (task: PrivateTaskChatRecord) => void
  onTasksChanged?: () => void
}) {
  const place = team.id + (discussionId ? `:${discussionId}` : '')
  const [turns, setTurns] = useState<TeamDiscussionTurn[]>([])
  const [loaded, setLoaded] = useState(!window.ghostBot)
  const [beforeSeq, setBeforeSeq] = useState<number | null>(null)
  const [draft, setDraft] = useKept(`draft:${place}`, '')
  const textareaRef = useComposerTextareaHeight(draft)
  const [rounds, setRounds] = useState<1 | 2>(1)
  const [caret, setCaret] = useState(0)
  const [highlight, setHighlight] = useState(0)
  const [focused, setFocused] = useState(false)
  /** Where the "@" closed with Escape sits, so its list stays closed. */
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  /** Messages typed while the group replies, sent in order once it is done. */
  const [queued, setQueued] = useKept<{ id: string; text: string }[]>(`queue:${place}`, [])
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const [pending, setPending] = useState<{ operationId: string; text: string; botIds: string[]; startedAt?: string } | null>(null)
  const [writing, setWriting] = useState<{ botId: string; round: number; text: string }[]>([])
  const writingRef = useRef(writing)
  writingRef.current = writing
  /** The turn that ended in this view and what was already shown of it, so its last words flow in too. */
  const settled = useRef<{ id: string; writing: typeof writing } | null>(null)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [decisionOpen,setDecisionOpen]=useState(false)
  const [delegateOpen, setDelegateOpen] = useState(false)
  const [delegateBotId, setDelegateBotId] = useState<string>(team.memberBotIds[0] ?? team.leadBotId)
  const [delegateObjective, setDelegateObjective] = useState('')
  const [delegating, setDelegating] = useState(false)
  const [privateTasks, setPrivateTasks] = useState<PrivateTaskChatRecord[]>([])
  /** What private tasks of this group wait on, answered here without opening the task. */
  const [taskApprovals, setTaskApprovals] = useState<Array<Record<string, unknown>>>([])
  const [answering, setAnswering] = useState<Record<string, boolean>>({})
  const requestRef = useRef<{ text: string; operationId: string } | null>(null)
  const delegateOpRef = useRef<{ key: string; operationId: string } | null>(null)
  const sendingRef = useRef(false)
  const endRef = useRef<HTMLDivElement>(null)
  const bridge = window.ghostBot
  const available = Boolean(bridge)

  useEffect(() => {
    setDelegateBotId((cur) => (team.memberBotIds.includes(cur) ? cur : (team.memberBotIds[0] ?? team.leadBotId)))
  }, [team.id, team.leadBotId, team.memberBotIds])

  useEffect(() => {
    if (!bridge) return
    let active = true
    void bridge.listTeamDiscussion({ teamId: team.id, discussionId, ...(searchHit && (searchHit.discussionId??null)===(discussionId??null)?{beforeSeq:searchHit.seq+4}:{}) }).then((result) => {
      if (!active) return
      setTurns((previous) => {
        const known = new Set(result.turns.map((turn) => turn.id))
        return [...result.turns, ...previous.filter((turn) => !known.has(turn.id))]
      })
      setBeforeSeq(result.nextBeforeSeq)
      // A turn started before this view was opened is still running in the daemon.
      if (result.active && !sendingRef.current) {
        setPending(result.active)
        setBusy(true)
      }
    }).catch((err: unknown) => {
      if (active) setError(errorText(err, 'Group discussion history unavailable'))
    }).finally(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [searchHit,bridge, team.id])

  const hasActiveTasks = privateTasks.some((t) => ACTIVE_TASK_STATUSES.has(t.status))
  const missingSummary = privateTasks.some(
    (t) =>
      t.discussionId === discussionId &&
      !ACTIVE_TASK_STATUSES.has(t.status) &&
      !turns.some((turn) => turn.taskSummary?.teamRunId === t.teamRunId),
  )
  const shouldPollTasks = hasActiveTasks || missingSummary

  useEffect(() => {
    if (!bridge) return
    let cancelled = false
    const loadTasks = async () => {
      try {
        const res = await bridge.listPrivateTaskChats({ teamId: team.id })
        const disc = await bridge.listTeamDiscussion({ teamId: team.id, discussionId })
        const waiting = await Promise.all(res.tasks.filter((task) => task.status === 'awaiting_approval').map(async (task) =>
          (await bridge.listTeamRunApprovals(task.teamRunId)).approvals.map((approval) => ({ workerBotId: task.assignedBotId, ...approval, title: `${asText(approval.title) || 'Action approval'} · ${task.objective}` }))))
        if (!cancelled) {
          setPrivateTasks(res.tasks)
          setTaskApprovals((previous) => previous.length || waiting.length ? waiting.flat() : previous)
          setTurns((previous) => {
            const byId = new Map(previous.map((t) => [t.id, t]))
            for (const t of disc.turns) byId.set(t.id, t)
            return [...byId.values()].sort((a, b) => a.seq - b.seq)
          })
        }
      } catch {
        // ignore transient refresh failure
      }
    }
    void loadTasks()
    if (!shouldPollTasks) {
      return () => { cancelled = true }
    }
    const timer = window.setInterval(() => {
      void loadTasks()
    }, 150)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [bridge, team.id, shouldPollTasks])

  async function answerTask(runId: string, approvalId: string, decision: 'approved' | 'denied') {
    if (!bridge || answering[approvalId]) return
    setAnswering((previous) => ({ ...previous, [approvalId]: true }))
    setError(null)
    try {
      await bridge.resolveApproval({ runId, approvalId, decision })
      setTaskApprovals((previous) => previous.filter((entry) => approvalKey(entry) !== approvalId))
      onApprovalAnswered?.()
    } catch (err) {
      setError(errorText(err, 'Could not answer the approval'))
    } finally {
      setAnswering(({ [approvalId]: _, ...rest }) => rest)
    }
  }

  // Shows what the members are writing, and settles a turn this view did not send; its own send() settles by itself.
  useEffect(() => {
    setWriting([])
    if (!bridge || !pending) return
    let current = true
    const timer = window.setInterval(() => {
      void bridge.listTeamDiscussion({ teamId: team.id, discussionId }).then((result) => {
        if (!current) return
        if (result.active) { setWriting(result.active.writing ?? []); return }
        if (sendingRef.current) return
        const last = result.turns.at(-1)
        if (last) settled.current = { id: last.id, writing: writingRef.current }
        setTurns((previous) => {
          const known = new Set(result.turns.map((turn) => turn.id))
          return [...previous.filter((turn) => !known.has(turn.id)), ...result.turns].sort((a, b) => a.seq - b.seq)
        })
        setPending(null)
        setStopping(false)
        setBusy(false)
      }).catch(() => {})
    }, 400)
    return () => { current = false; window.clearInterval(timer) }
  }, [bridge, team.id, pending])

  const lastTurnId = turns.at(-1)?.id
  const empty = turns.length === 0 && !pending
  // The end stays in view while the reader is there; scrolling up stops it, sending goes back.
  const follow = useRef(true)
  const toEnd = () => {
    // Only the message list moves; scrollIntoView would also shift the window around it.
    const list = endRef.current?.closest('.gb-messages')
    if (!searchHit && list) list.scrollTop = list.scrollHeight
  }
  useEffect(() => {
    const list = endRef.current?.closest('.gb-messages')
    if (!list || !endRef.current?.parentElement) return
    follow.current = true
    let lastTop = list.scrollTop
    const onScroll = () => { follow.current = followsEnd(list, lastTop, follow.current); lastTop = list.scrollTop }
    const observer = new ResizeObserver(() => { if (follow.current) toEnd() })
    list.addEventListener('scroll', onScroll)
    observer.observe(endRef.current.parentElement)
    return () => { observer.disconnect(); list.removeEventListener('scroll', onScroll) }
  }, [team.id, empty])
  useEffect(() => { if (pending) { follow.current = true; toEnd() } }, [pending])
  useEffect(() => { if (follow.current) toEnd() }, [lastTurnId, error])

  const unheard = pending?.botIds.filter((id) => !writing.some((entry) => entry.botId === id && entry.text)) ?? []

  const typing = !available || !focused ? null : mentionQuery(draft, caret)
  const suggestions = typing && typing.start !== dismissed
    ? matchMembers(team.memberBotIds.map((id) => {
        const bot = bots.find((entry) => entry.id === id)
        return { id, name: bot ? displayName(bot, bots) : 'Removed bot', bot }
      }), typing.query)
    : []
  const active = Math.min(highlight, suggestions.length - 1)

  /** Puts "@Name " over what was typed from `start` to the caret. */
  function insertMention(memberId: string, start: number, end: number) {
    const tail = draft.slice(end)
    const head = `${draft.slice(0, start)}${mentionNames(`@${memberId}`, bots)} `
    const next = head + tail.replace(/^ /, '')
    if (next.length > 4000) return
    // At once, not a frame later: letters typed in between would land on both sides of the cursor.
    flushSync(() => { setDraft(next); setCaret(head.length); setDismissed(start) })
    textareaRef.current?.focus()
    textareaRef.current?.setSelectionRange(head.length, head.length)
  }

  async function send(raw = draft) {
    if (busy && raw === draft && raw.trim()) {
      setQueued((previous) => [...previous, { id: crypto.randomUUID(), text: raw.trim() }])
      setDraft('')
      return
    }
    const text = mentionIds(raw.trim(), team.memberBotIds, bots)
    if (!bridge || !available || !text || busy) return
    const request = requestRef.current?.text === text ? requestRef.current : { text, operationId: crypto.randomUUID() }
    requestRef.current = request
    const typed = raw
    const mentioned = team.memberBotIds.filter((id) => text.includes(`@${id}`))
    sendingRef.current = true
    setBusy(true)
    if (raw === draft) setDraft('')
    setPending({ ...request, botIds: mentioned.length ? mentioned : team.memberBotIds, startedAt: new Date().toISOString() })
    setError(null)
    try {
      const turn = await bridge.sendTeamDiscussion({ teamId: team.id, discussionId, rounds, ...request })
      settled.current = { id: turn.id, writing: writingRef.current }
      setTurns((previous) => previous.some((entry) => entry.id === turn.id) ? previous : [...previous, turn])
      requestRef.current = null
    } catch (err) {
      setDraft((current) => current || typed)
      setError(errorText(err, 'Could not send group message'))
    } finally {
      sendingRef.current = false
      setPending(null)
      setStopping(false)
      setBusy(false)
    }
  }

  // The next queued message goes once the group is done; a failed send puts it back in the box.
  useEffect(() => {
    // Not before the history says whether the group is still replying.
    if (busy || !loaded || !available || !queued.length) return
    const [next, ...rest] = queued
    setQueued(rest)
    void send(next.text)
  }, [busy, loaded, available, queued])

  async function confirmDelegation() {
    const objective = delegateObjective.trim()
    if (!bridge || !objective || delegating) return
    const opKey = `${delegateBotId}:${objective}`
    const op = delegateOpRef.current?.key === opKey
      ? delegateOpRef.current
      : { key: opKey, operationId: crypto.randomUUID() }
    delegateOpRef.current = op
    setDelegating(true)
    setError(null)
    try {
      const created = await bridge.delegateTeamTask({
        teamId: team.id,
        discussionId,
        assignedBotId: delegateBotId,
        objective,
        operationId: op.operationId,
      })
      setPrivateTasks((prev) => [created, ...prev.filter((t) => t.teamRunId !== created.teamRunId)])
      setDelegateObjective('')
      setDelegateOpen(false)
      delegateOpRef.current = null
      onTasksChanged?.()
    } catch (err) {
      setError(errorText(err, 'Could not delegate task'))
    } finally {
      setDelegating(false)
    }
  }

  async function cancelDiscussion() {
    if (!bridge || !busy) return
    const operationId = pending?.operationId
    setStopping(true)
    try {
      await bridge.cancelTeamDiscussion({ teamId: team.id, operationId })
    } catch {
      // Best-effort cancel; send() will settle.
    }
  }

  async function loadEarlier() {
    if (!bridge || beforeSeq === null || busy || loadingEarlier) return
    setLoadingEarlier(true)
    setError(null)
    try {
      const result = await bridge.listTeamDiscussion({ teamId: team.id, discussionId, beforeSeq })
      setTurns((previous) => [...result.turns, ...previous])
      setBeforeSeq(result.nextBeforeSeq)
    } catch (err) {
      setError(errorText(err, 'Could not load earlier messages'))
    } finally {
      setLoadingEarlier(false)
    }
  }

  const shownTasks = privateTasks.filter((task) => ACTIVE_TASK_STATUSES.has(task.status) || task.status === 'uncertain')

  return (
    <>
      <div className="gb-messages" role="log" aria-label={`${team.name} conversation`}>
        {!decisionOpen && loaded && turns.length === 0 && !pending && !error && shownTasks.length === 0 && <EmptyTeam team={team} bots={bots}
          text={`Everyone replies unless you mention someone with @.${isMockMode ? '' : ' Replies are text only; a private task works with that bot’s own permission. Both use your plan limits.'}`} />}
        <div className="gb-messages-inner">
          {shownTasks.length > 0 && (
            <section className="gb-task-strip" aria-label="Delegated private tasks">
              <strong style={{ fontSize: 12.5 }}>Tasks in progress</strong>
              {shownTasks.map((task) => {
                const bot = bots.find((b) => b.id === task.assignedBotId)
                const active = ACTIVE_TASK_STATUSES.has(task.status)
                return (
                  <div
                    key={task.teamRunId}
                    data-private-task-id={task.teamRunId}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 12,
                      padding: '4px 0',
                      borderTop: '1px solid var(--gb-border)',
                    }}
                  >
                    <div className="gb-icon-inline" style={{ minWidth: 0, gap: 6, flex: '1 1 220px' }}>
                      {bot && <BotAvatar config={bot.avatar} status={task.status === 'awaiting_approval' ? 'approval' : active ? 'working' : 'idle'} size={24} />}
                      <span style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>{bot?.name ?? task.assignedBotId}</span>
                      <span className="gb-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {task.objective}
                      </span>
                    </div>
                    <span className="gb-badge">{taskStatusLabel(task.status)}</span>
                    {onOpenPrivateTask && (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        style={{ fontSize: 11.5, padding: '2px 8px' }}
                        onClick={() => onOpenPrivateTask(task)}
                      >
                        Open task chat
                      </button>
                    )}
                    {active && bridge && (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        style={{ fontSize: 11.5, padding: '2px 8px' }}
                        onClick={() => void bridge.cancelPrivateTaskChat({ teamId: team.id, teamRunId: task.teamRunId, taskId: task.taskId }).then(() => {
                          onTasksChanged?.()
                          return bridge.listPrivateTaskChats({ teamId: team.id }).then((r) => setPrivateTasks(r.tasks))
                        }).catch((err: unknown) => setError(errorText(err, 'Could not cancel task')))}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                )
              })}
            </section>
          )}
          {beforeSeq !== null && <button className="gb-btn-outline" disabled={busy || loadingEarlier} onClick={() => void loadEarlier()}>Load earlier messages</button>}
          {turns.map((turn) => {
            const summary = turn.taskSummary
            if (summary) {
              const bot = bots.find((entry) => entry.id === summary.assignedBotId)
              const linkedTask = privateTasks.find((t) => t.teamRunId === summary.teamRunId)
              return (
                <section className="gb-assistant-turn" key={turn.id} data-task-summary={summary.teamRunId}>
                  <div className="gb-assistant-author">
                    {bot && <BotAvatar config={bot.avatar} status="idle" size={24} />}
                    <span>{bot?.name ?? summary.assignedBotId}</span>
                    <small className="gb-muted">Task {taskStatusLabel(summary.status)}</small>
                  </div>
                  <div className="gb-card gb-team-summary">
                    <strong data-search-message-id={turn.id} data-search-reply-index="">{summary.objective}</strong>
                    {turn.replies.map((reply, idx) => <div key={`${reply.botId}-${idx}`} data-search-message-id={turn.id} data-search-reply-index={idx}><AssistantMessage text={plainRunNote(reply.text)} /></div>)}
                    {summary.blocker && <p className="gb-team-problem">Blocker: {summary.blocker}</p>}
                    {onOpenPrivateTask && linkedTask && (
                      <button type="button" className="gb-task-summary-link" onClick={() => onOpenPrivateTask(linkedTask)}>
                        View task chat <ArrowUpRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </section>
              )
            }
            return (
              <Fragment key={turn.id}>
                <div data-search-message-id={turn.id} data-search-reply-index=""><UserMessage text={mentionNames(turn.text, bots)} time={new Date(turn.createdAt).toLocaleString()} /></div>
                {turn.replies.map((reply, idx) => {
                  const bot = bots.find((entry) => entry.id === reply.botId)
                  const text = mentionNames(reply.text, bots)
                  return <div className="gb-assistant-turn" data-search-message-id={turn.id} data-search-reply-index={idx} key={`${reply.botId}-${reply.round ?? 1}-${idx}`}>
                    <div className="gb-assistant-author">
                      {bot && <BotAvatar config={bot.avatar} status="idle" size={24} />}
                      <span>{bot ? displayName(bot, bots) : 'Removed bot'}</span>
                      <small className="gb-muted">{reply.routing.modelId}{reply.round === 2 ? ' · Round 2' : ''}</small>
                      <time className="gb-muted" dateTime={turn.createdAt} title={new Date(turn.createdAt).toLocaleString()}>
                        {new Date(turn.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                    </div>
                    {reply.workedMs !== undefined && reply.workedMs >= 1000 && <p className="gb-run-progress">Worked for {elapsed(new Date(0).toISOString(), reply.workedMs)}</p>}
                    <ReplyText text={text} streaming={false} from={settled.current?.id === turn.id
                      ? mentionNames(settled.current.writing.find((entry) => entry.botId === reply.botId && entry.round === (reply.round ?? 1))?.text ?? '', bots).length : undefined} />
                    {reply.failed ? <div className="gb-message-actions">
                      {/* Asks only this bot again, with the same message. */}
                      <button type="button" className="gb-btn-outline" disabled={busy || !available || !bot}
                        onClick={() => void send(`@${reply.botId} ${team.memberBotIds.reduce((t, id) => t.split(`@${id}`).join(''), turn.text).trim()}`)}>
                        Retry
                      </button>
                    </div> : text.trim() && <div className="gb-message-actions">
                      <CopyMessage text={text.trim()} />
                      {onSaveNote && <SaveNote text={text.trim()} onSave={(note) => onSaveNote(reply.botId, note)} />}
                    </div>}
                  </div>
                })}
              </Fragment>
            )
          })}
          {pending && <>
            <UserMessage text={mentionNames(pending.text, bots)} />
            {writing.map((entry) => {
              const bot = bots.find((b) => b.id === entry.botId)
              return <div className="gb-assistant-turn" key={`${entry.botId}-${entry.round}`} style={entry.text ? undefined : { display: 'none' }}>
                <div className="gb-assistant-author">
                  {bot && <BotAvatar config={bot.avatar} status="working" size={24} />}
                  <span>{bot?.name ?? entry.botId}</span>
                  {entry.round === 2 && <small className="gb-muted">Round 2</small>}
                </div>
                <ReplyText text={mentionNames(entry.text, bots)} streaming />
              </div>
            })}
            <p className="gb-run-progress" style={{ marginLeft: 'var(--gb-chat-indent)' }}>
              <span role="status">{stopping ? 'Stopping…' : !unheard.length ? 'Writing' : `Discussing, waiting for ${unheard.map((id) => bots.find((b) => b.id === id)?.name ?? id).join(', ')}`}</span>
              <Timer since={pending.startedAt} />
            </p>
          </>}
          {error && <div role="alert" className="gb-card gb-team-problem">{error}</div>}
          {decisionOpen&&<GroupDecisionCard key={JSON.stringify([team.id,team.projectId,team.leadBotId,team.memberBotIds,discussionId,isMockMode])} team={team} discussionId={discussionId??null} bots={bots} isMockMode={isMockMode} onClose={()=>setDecisionOpen(false)} />}
          <div ref={endRef} />
        </div>
      </div>
      {delegateOpen && (
        <div className="gb-composer-wrap gb-team-delegate">
          <div className="gb-card" role="region" aria-label="Delegate private task">
            <div className="gb-card-head">
              <strong>Give one member a task</strong>
              <button type="button" className="gb-btn-outline" onClick={() => setDelegateOpen(false)}>Close</button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                aria-label="Delegate member"
                value={delegateBotId}
                disabled={delegating}
                onChange={(e) => setDelegateBotId(e.target.value)}
              >
                {team.memberBotIds.map((id) => (
                  <option key={id} value={id}>
                    {bots.find((b) => b.id === id)?.name ?? id}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label="Task objective"
                placeholder="What should they do?"
                value={delegateObjective}
                maxLength={2000}
                disabled={delegating}
                onChange={(e) => setDelegateObjective(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 200,
                  height: 30,
                  padding: '0 8px',
                  borderRadius: 6,
                  border: '1px solid var(--gb-border)',
                  background: 'var(--gb-surface-elevated)',
                  color: 'var(--gb-text)',
                }}
              />
              <button
                type="button"
                className="gb-btn-accent"
                aria-label="Confirm task delegation"
                disabled={delegating || !delegateObjective.trim()}
                onClick={() => void confirmDelegation()}
              >
                {delegating ? 'Starting…' : 'Start task'}
              </button>
            </div>
          </div>
        </div>
      )}
      {conflictBanner}
      <div className="gb-composer-wrap">
        <PinnedApprovals approvals={[...taskApprovals, ...runApprovals.filter((entry) => !taskApprovals.some((task) => approvalKey(task) === approvalKey(entry)))]}
          bots={bots} busy={answering} onResolve={answerTask} />
        <form className="gb-composer gb-composer--floating gb-group-composer" onSubmit={(event) => { event.preventDefault(); void send() }}>
          <QueuedMessages label="Queued group messages" note={`Queued (${queued.length}), sent when the group is done`} items={queued}
            onClear={() => setQueued([])}
            onEdit={(id, text) => setQueued((previous) => previous.flatMap((item) => item.id !== id ? [item] : text.trim() ? [{ id, text: text.trim() }] : []))}
            onRemove={(id) => setQueued((previous) => previous.filter((item) => item.id !== id))}
            onEditLeft={(text) => setDraft((current) => current.trim() ? `${current.trimEnd()}\n${text}` : text)} />
          {typing && suggestions.length > 0 && (
            <div id="gb-mention-list" className="gb-mention-list" role="listbox" aria-label="Members to mention">
              {suggestions.map((member, index) => (
                <button type="button" role="option" key={member.id} id={`gb-mention-${member.id}`} tabIndex={-1}
                  aria-selected={index === active} title={member.name}
                  ref={index === active ? (node) => node?.scrollIntoView({ block: 'nearest' }) : undefined}
                  // The box keeps the focus and the caret.
                  onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setHighlight(index)}
                  onClick={() => insertMention(member.id, typing.start, caret)}>
                  {member.bot && <BotAvatar config={member.bot.avatar} status="idle" size={24} />}
                  <span>{member.name}</span>
                  {index === active && <kbd>Tab</kbd>}
                </button>
              ))}
            </div>
          )}
          <textarea ref={textareaRef} rows={1} aria-label="Group discussion message" placeholder="Message the group"
            maxLength={4000} disabled={!available} value={draft}
            aria-controls={suggestions.length ? 'gb-mention-list' : undefined}
            aria-activedescendant={suggestions.length ? `gb-mention-${suggestions[active].id}` : undefined}
            onChange={(event) => {
              setDraft(event.target.value)
              setCaret(event.target.selectionStart)
              setHighlight(0)
              setDismissed(null)
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return
              if (typing && suggestions.length > 0) {
                const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
                if (step) {
                  event.preventDefault()
                  setHighlight((active + step + suggestions.length) % suggestions.length)
                  return
                }
                if ((event.key === 'Tab' || event.key === 'Enter') && !event.shiftKey) {
                  event.preventDefault()
                  insertMention(suggestions[active].id, typing.start, caret)
                  return
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  setDismissed(typing.start)
                  return
                }
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void send()
              }
            }} />
          <div className="gb-composer-footer">
            <GroupComposerControls leadId={team.leadBotId} memberIds={team.memberBotIds} bots={bots} rounds={rounds}
              disabled={!available} delegationOpen={delegateOpen} onRounds={setRounds}
              onDelegate={() => setDelegateOpen(!delegateOpen)}
              onMention={(memberId) => {
                setDraft((previous) => {
                  const text = previous.trimEnd()
                  const next = `${text}${text ? ' ' : ''}${mentionNames(`@${memberId}`, bots)} `
                  return next.length <= 4000 ? next : previous
                })
                textareaRef.current?.focus()
              }} />
            <button type="button" className="gb-btn-outline" disabled={!available||!team.projectId||busy||team.memberBotIds.length<2||team.memberBotIds.length>8} aria-pressed={decisionOpen} onClick={()=>setDecisionOpen(true)}>Decision</button>
            <ComposerSendButton canSend={available && !busy && Boolean(draft.trim())} stopping={busy}
              canQueue={available && Boolean(draft.trim())} queueLabel="Queue for when the group is done"
              onStop={() => void cancelDiscussion()} sendLabel="Send to group" stopLabel="Stop"
              disabledTitle="Enter a group message" />
          </div>
        </form>
      </div>
    </>
  )
}
