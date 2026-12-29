import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, Bookmark, BookmarkCheck, Check, ChevronRight, Copy, FileText, Loader2, Minus, ShieldCheck, Square, X } from 'lucide-react'
import type {
  ChatMessage,
  PendingApproval,
  ToolStep,
  WorkspaceBot,
} from '../types/workspace.ts'
import { AttachmentList } from './Attachments.tsx'
import { BotAvatar } from './BotAvatar.tsx'
import { foldCalls } from './call/CallHistory.tsx'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'
import { FileResults } from './LinkedFile.tsx'
import { EditedFiles } from './ReplyResults.tsx'
import { SafeMarkdown } from './SafeMarkdown.tsx'
import { RememberCorrection } from './RememberCorrection.tsx'
import { ReplyContext } from './TerminalPromptCard.tsx'
import { previewKind } from '@ghost-bot/shared-types/file-preview'
import { editedFiles } from '../state/fileCards.ts'
import { followsEnd } from '../state/followEnd.ts'
import { elapsed, errorText } from '../state/userText.ts'
import { continueText, errorUnder, lineText, noAnswer, replyParts, shownSteps, stopWhy, withoutCancelled, type Ended } from '../state/stepGroups.ts'
import { commandText, failedCommand, isCommand, stepOutput, stepTime, stepWord } from '../state/commandOutput.ts'
import { terminalMessage } from '../state/terminalMessage.ts'
import { CommandCard, SentOutput, TerminalReport } from './CommandCard.tsx'

/** Steps on a file have its icon. */
const FILE_STEPS = new Set(['Read', 'Edited', 'Wrote'])

function dayLabel(at: string | undefined): string {
  if (!at) return ''
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ''
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function UserMessage({ text, time }: { text: string; time?: string }) {
  const message = terminalMessage(text)
  if (message.kind === 'report') return <TerminalReport report={message} time={time} />
  // Terminal output the app added to a typed message is one quiet line under it, until opened.
  return <><div className="gb-user-bubble" title={time}>{message.text}</div>{message.kind === 'sent' && <SentOutput panes={message.panes} />}</>
}

/** Time to work through waiting text, and the slowest pace, in characters per second. */
const CATCH_UP_MS = 400
const SLOWEST = 200

/** One component for a reply being written and a finished one, so the text keeps flowing after the run ends. */
export function ReplyText({ text, streaming, from }: { text: string; streaming: boolean; from?: number }) {
  // A reply that was already there when the chat opened is shown whole. `from` is how much of a new one was seen elsewhere.
  const [shown, setShown] = useState(from ?? text.length)
  const live = useRef(from !== undefined)
  if (streaming) live.current = true
  const length = useRef(text.length)
  length.current = text.length
  const waiting = live.current && shown < text.length
  useEffect(() => {
    if (!waiting) return
    if (document.documentElement.dataset.reducedMotion === 'true' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(text.length); return }
    let last = performance.now()
    let frame = requestAnimationFrame(function next(now) {
      const passed = Math.max(0, now - last)
      last = now
      setShown((at) => {
        const left = length.current - at
        return Math.min(length.current, at + Math.ceil(Math.max(left * passed / CATCH_UP_MS, SLOWEST * passed / 1000)))
      })
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [waiting])
  let end = waiting ? shown : text.length
  // Never cut an emoji in half.
  if (/[\uD800-\uDBFF]/.test(text[end - 1] ?? '')) end -= 1
  return (
    <div className="gb-assistant-prose" aria-live={streaming ? 'polite' : undefined}>
      <SafeMarkdown text={text.slice(0, end)} trailingCursor={streaming || waiting} />
    </div>
  )
}

export function AssistantMessage({ text }: { text: string }) {
  return (
    <div className="gb-assistant-prose">
      <SafeMarkdown text={text} />
    </div>
  )
}

export function SaveNote({ text, onSave }: { text: string; onSave: (text: string) => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'duplicate' | { error: string }>('idle')
  const save = () => {
    setState('busy')
    void onSave(text).then(() => setState('saved'))
      .catch((error: unknown) => {
        const message=errorText(error,'Could not save the note.')
        setState(message.includes('An active memory with identical normalized content already exists in this scope')?'duplicate':{error:message})
      })
  }
  const saved = state === 'saved'
  const Icon = saved ? BookmarkCheck : Bookmark
  return <>
    <button type="button" className="gb-message-action" disabled={state === 'busy' || saved || state==='duplicate'} onClick={save}>
      <Icon size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
      {saved ? (text.length > 4000 ? 'Saved the first 4000 characters' : 'Saved to memory') : 'Save to memory'}
    </button>
    {state==='duplicate'&&<span role="status">Nothing new</span>}
    {typeof state === 'object' && <span role="alert">{state.error}</span>}
  </>
}

export function CopyMessage({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => { void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {}) }
  const Icon = copied ? Check : Copy
  return <button type="button" className="gb-message-action" onClick={copy}>
    <Icon size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />{copied ? 'Copied' : 'Copy'}
  </button>
}

function ToolRow({ step, open }: { step: ToolStep; open?: boolean }) {
  const command = isCommand(step)
  const detail = step.detail && (command ? commandText(step.detail) : step.detail)
  const { text: output } = stepOutput(step)
  const Icon = step.status === 'stopped' ? Minus : step.status === 'failed' ? X : step.status === 'running' ? Loader2 : FILE_STEPS.has(stepWord(step)) ? FileText : Check
  const time = stepTime(step)
  const head = <>
    <span className="gb-tool-icon" data-status={step.status} data-file={Icon === FileText || undefined} aria-hidden="true">
      <Icon size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className={Icon === Loader2 ? 'gb-spin' : undefined} /></span>
    <span className="gb-tool-label" title={step.label}>{stepWord(step)}</span>
    {detail && <code className="gb-tool-detail" title={detail}>{detail}</code>}
    <span className="gb-tool-end">
      {step.status === 'failed' && <span className="gb-tool-failed">failed</span>}
      {step.status === 'stopped' && <span>no result</span>}
      {time && <span>{time}</span>}
      <ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-tool-open" data-none={!output || undefined} aria-hidden="true" />
    </span>
  </>
  // A step that returned something opens to show it; the first failure is open when the list opens.
  return output
    ? <details className="gb-tool-row gb-tool-row-open" open={open || undefined}>
        <summary>{head}</summary>
        <CommandCard step={step} inList />
      </details>
    : <div className="gb-tool-row" tabIndex={-1}>{head}</div>
}

/** Counts the seconds since a moment. */
export function Timer({ since }: { since: string | undefined }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const time = elapsed(since, now)
  return time ? <time>{time}</time> : null
}

/** What the bot waits on while no step runs, and for how long, so a slow reply does not look stuck. */
export function RunProgress({ since, stopping, waitingFor, awaitingApproval, reconnecting, sending }: { since: string | undefined; writing?: boolean; tools?: ToolStep[]; stopping: boolean; waitingFor: string | undefined; awaitingApproval?: boolean; reconnecting?: string; sending?: boolean }) {
  return <p className="gb-step-line gb-step-line-head">
    <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" aria-hidden="true" />
    <span role="status">{stopping ? 'Stopping…' : sending ? 'Sending…' : awaitingApproval ? 'Waiting for approval' : reconnecting ? reconnecting : waitingFor ? `Waiting for ${waitingFor}. Antigravity answers one conversation at a time.` : 'Thinking'}</span>
    <Timer since={since} />
  </p>
}

/** Up, Down, Home and End move between the steps of an open list. */
function stepKeys(event: React.KeyboardEvent<HTMLElement>) {
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(':scope > .gb-tool-row > summary, :scope > .gb-tool-row[tabindex]')]
  const index = rows.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : undefined
  if (next === undefined || !rows.length) return
  event.preventDefault()
  rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus()
}

/** A command has its own card once it has run this long; one that ends at once never flashes. */
const CARD_AFTER_MS = 1000
const hasCard = (step: ToolStep, now: number) => step.status === 'running' && isCommand(step) && now - Date.parse(step.startedAt ?? '') >= CARD_AFTER_MS

/** `carded`: the failed step that stands open in the reply already. `keep`: the bot's face stands on this line.
 *  The steps the bot ran between two pieces of its text: one grey line that opens to them. `status` replaces the sentence while it waits (approval, reconnecting). */
export function StepLine({ steps, live, end, by, status, carded, keep }: { carded?: string | undefined; keep?: boolean; steps: ToolStep[]; live?: boolean; end?: string; by?: 'you'; status?: string }) {
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  const [now, setNow] = useState(Date.now)
  const head = useRef<HTMLButtonElement>(null)
  const running = Boolean(live && steps.some(step => step.status === 'running'))
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  const [lead, facts] = status ? [status] : lineText(steps, { now: running ? now : undefined, end, by, card: hasCard(steps.filter(step => step.status === 'running').at(-1) ?? steps[0]!, now) })
  const failed = steps.find(step => step.status === 'failed')?.id
  const Icon = running || status ? Loader2 : by === 'you' ? Square : Check
  // Its card says all of it.
  if (running && !status && !keep && !open && steps.length === 1 && hasCard(steps[0]!, now)) return null
  return <div className="gb-step-line" onKeyDown={event => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    setOpen(false)
    head.current?.focus()
  }}>
    <button ref={head} type="button" className="gb-step-line-head" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <Icon size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className={running || status ? 'gb-spin' : undefined} aria-hidden="true" />
      <span className="gb-step-line-text" {...(running || status ? { role: 'status' } : {})}>{lead}</span>
      {facts && <span className="gb-step-line-facts">{facts}</span>}
      <ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-step-line-chevron" aria-hidden="true" />
    </button>
    {open && <div className="gb-step-line-body" onKeyDown={stepKeys}>
      {shownSteps(steps, all).map(step => <ToolRow key={step.id} step={step} open={step.id === failed && failed !== carded} />)}
      {!all && steps.length > 10 && <button type="button" className="gb-step-line-more" onClick={() => setAll(true)}>Show all {steps.length}</button>}
    </div>}
  </div>
}

/** A command at work: what it is, for how long, and the end of what it has printed when the provider tells. */
function RunningCommand({ step }: { step: ToolStep }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return hasCard(step, now) ? <CommandCard step={step} now={now} /> : null
}

/** The turn ended before the bot gave its answer and nobody pressed Stop: where it stopped, why (from saved data only), and Continue. */
export function StopCard({ steps, ended, error, runtimeId, createdAt, endedAt, onContinue }: { steps: ToolStep[]; ended?: Ended; error?: string; runtimeId?: string; createdAt?: string; endedAt?: string; onContinue?: (text: string) => void }) {
  const [shown, setShown] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [continuing, setContinuing] = useState(false)
  const last = steps.at(-1)
  const time = elapsed(createdAt, Date.parse(endedAt ?? ''))
  const count = `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`
  if (dismissed) return <div className="gb-step-line"><button type="button" className="gb-step-line-head" aria-expanded={false} onClick={() => setDismissed(false)}>
    <AlertCircle size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
    <span className="gb-step-line-text">Stopped without an answer{time ? ` after ${time}` : ''}{steps.length ? `, ${count}` : ''}</span>
    <ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-step-line-chevron" aria-hidden="true" />
  </button></div>
  return <section className="gb-stop-card" aria-label="Stopped without an answer">
    <div className="gb-stop-card-head">
      <AlertCircle size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
      <strong>Stopped without an answer</strong>
      {time && <span className="gb-stop-card-time">{time}</span>}
    </div>
    <dl className="gb-stop-card-body">
      {last && <><dt>Stopped at</dt><dd><span className="gb-stop-card-step">{steps.length}. {last.label}</span>{last.detail && <code title={last.detail}>{last.detail}</code>}</dd></>}
      {/* A lost connection or a closed app has its own sentence; any other saved error is said as it is. */}
      <dt>Why</dt><dd>{ended === 'closed' || typeof ended === 'object' ? stopWhy(ended, runtimeId) : error ?? stopWhy(ended, runtimeId)}</dd>
    </dl>
    {shown && <div className="gb-step-line-body" onKeyDown={stepKeys}>{steps.map(step => <ToolRow key={step.id} step={step} />)}</div>}
    <div className="gb-stop-card-actions">
      {onContinue && <button type="button" className="gb-btn-primary" disabled={continuing} onClick={() => { setContinuing(true); onContinue(continueText(steps)) }}>{continuing ? 'Continuing…' : 'Continue'}</button>}
      {steps.length > 0 && <button type="button" className="gb-btn-outline" aria-expanded={shown} onClick={() => setShown(value => !value)}>{shown ? 'Hide steps' : 'Show steps'}</button>}
      <button type="button" className="gb-btn-quiet gb-stop-card-dismiss" onClick={() => setDismissed(true)}>Dismiss</button>
    </div>
  </section>
}

const fileName = (path: string) => path.split(/[\\/]/).at(-1)!

/** A reply as it was written: its text, with each group of steps where the bot ran it. */
/** `head`: the bot's face, on the line of the first steps, or alone over the text; `time` stands beside it then. */
export function ReplyParts({ text, steps, streaming, end, by, status, since, error, head, time }: { head?: ReactNode; time?: string | undefined; text: string; steps: ToolStep[]; streaming: boolean; end?: string; by?: 'you'; status?: string; since?: string; error?: string }) {
  const parts = replyParts(by === 'you' ? withoutCancelled(text) : text, streaming ? steps : steps.map(step => step.status === 'running' ? { ...step, status: 'stopped' } : step))
  const last = parts.at(-1)
  const waits = streaming && !(last && 'steps' in last && last.steps.some(step => step.status === 'running')) && (!last || 'steps' in last || Boolean(status))
  const progress = waits && <RunProgress since={last && 'steps' in last ? last.steps.at(-1)?.endedAt ?? since : since} stopping={status === 'Stopping…'} sending={status === 'Sending…'}
    reconnecting={status && status !== 'Stopping…' && status !== 'Sending…' ? status : undefined} waitingFor={undefined} />
  const line = (part: { steps: ToolStep[] }, index: number) => <StepLine key={`s${index}`} steps={part.steps} live={streaming && part === last} end={part === last ? end : undefined} by={part === last ? by : undefined} carded={broken?.id} keep={index === 0 && Boolean(head)}
        status={streaming && part === last && part.steps.some(step => step.status === 'running') ? status : undefined} />
  // The commands of a group with a card of their own: those running now, or the one that failed.
  const broken = streaming ? undefined : failedCommand(steps)
  const cards = (part: { steps: ToolStep[] }, index: number) => part.steps.map(step => streaming && part === last && !status && step.status === 'running' && isCommand(step) ? <RunningCommand key={step.id} step={step} />
    : step.id === broken?.id ? <CommandCard key={`${index}:${step.id}`} step={step} /> : null)
  const first = parts[0]
  const lead = head ? first && 'steps' in first ? line(first, 0) : !first && progress ? progress : null : null
  const made = streaming ? [] : editedFiles(steps)
  const code = made.some(file => !previewKind(file.path))
  // A document it wrote and only named has no card yet; one it linked has.
  const unlinked = code ? [] : made.filter(file => !file.deleted).map(file => file.path).filter(path => text.includes(fileName(path)) && !text.replace(/`/g, '').includes(fileName(path) + ')'))
  return <>
    {head && <div className="gb-assistant-author">{head}{lead ?? (time && <small className="gb-muted">{time}</small>)}</div>}
    {parts.map((part, index) => 'steps' in part
      ? <Fragment key={`s${index}`}>{lead && index === 0 ? null : line(part, index)}{cards(part, index)}</Fragment>
      : <ReplyText key={`t${index}`} text={part.text} streaming={streaming && part === last} />)}
    {!streaming && by === 'you' && !(last && 'steps' in last) && <div className="gb-step-line"><span className="gb-step-line-head">
      <Square size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /><span className="gb-step-line-text">Stopped by you</span></span></div>}
    {code ? <EditedFiles files={made} /> : unlinked.length > 0 && <FileResults paths={unlinked} />}
    {/* No step runs and nothing new is written: say what it waits on. */}
    {!(lead && !first) && progress}
    {/* A reply cut short by an error keeps saying why, under the text it did write. */}
    {error && <p className="gb-run-error" role="alert">Failed: {error}</p>}
  </>
}

export function ApprovalCard({
  approval,
  onReviewDiff,
  onResolve,
}: {
  approval: PendingApproval
  onReviewDiff: (approval: PendingApproval) => void
  onResolve: (approvalId: string, decision: 'approved' | 'denied') => void
}) {
  const isResolving = approval.decision === 'resolving'
  const isPending = approval.decision === 'pending' || isResolving
  const scopeLabel = approval.isMock === false ? 'live' : 'mock'

  const statusText = (() => {
    switch (approval.decision) {
      case 'approved':
        return `Approved once (${scopeLabel})`
      case 'denied':
        return `Denied (${scopeLabel})`
      case 'expired':
        return `Expired (${scopeLabel})`
      case 'revoked':
        return `Revoked (${scopeLabel})`
      case 'resolution_failed':
        return `Delivery failed (${scopeLabel})`
      default:
        return ''
    }
  })()

  return (
    <div className="gb-card" role="region" aria-label="Approval request">
      <div className="gb-approval-title">
        <ShieldCheck size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" style={{ color: 'var(--gb-accent)' }} />
        <span>{approval.title}</span>
        {approval.permissionMode && (
          <span className="gb-badge" style={{ marginLeft: 'auto', fontSize: '11px' }}>
            {approval.permissionMode.replace(/-/g, ' ')}
          </span>
        )}
      </div>
      {approval.actionType && !approval.title.toLowerCase().includes(approval.actionType.toLowerCase()) && (
        <div className="gb-muted" style={{ fontSize: '12px', marginBottom: '4px' }}>
          Action: <code>{approval.actionType}</code>
        </div>
      )}
      <div style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{approval.description}</div>
      {isPending ? (
        <div className="gb-approval-actions">
          <button
            type="button"
            className="gb-btn-accent"
            disabled={isResolving}
            onClick={() => onResolve(approval.id, 'approved')}
          >
            {isResolving ? 'Resolving...' : 'Approve once'}
          </button>
          <button
            type="button"
            className="gb-btn-outline"
            disabled={isResolving}
            onClick={() => onResolve(approval.id, 'denied')}
          >
            {isResolving ? 'Resolving...' : 'Deny'}
          </button>
          <button
            type="button"
            className="gb-btn-outline"
            disabled={isResolving}
            onClick={() => onReviewDiff(approval)}
          >
            {/^(diff|---|\+\+\+|@@)/m.test(approval.diffText ?? '') ? 'Review diff' : 'View command'}
          </button>
        </div>
      ) : (
        <div style={{ marginTop: '8px' }}>
          <span className="gb-badge">{statusText}</span>
        </div>
      )}
    </div>
  )
}

export function EmptyConversation({
  bot,
  isMockMode,
  onUsePrompt,
}: {
  bot: WorkspaceBot
  isMockMode: boolean
  onUsePrompt: (text: string) => void
}) {
  const prompts = isMockMode
    ? ['Summarize workspace status', 'Inspect pending tasks', 'Simulate an approval request']
    : bot.projectId ? ['Explain this project', 'Review my uncommitted changes', 'What should I test?']
    : ['What can you help me with?', 'Help me plan a task']
  return (
    <div
      style={{
        margin: 'auto',
        textAlign: 'center',
        maxWidth: '600px',
        padding: '32px 20px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
        <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={68} motion={{ id: bot.id, as: 'full' }} />
      </div>
      <h2 style={{ margin: '0 0 6px', fontSize: '18px' }}>{bot.name}</h2>
      <p className="gb-muted" style={{ margin: '0 0 16px', fontSize: '13.5px' }}>
        {bot.instructions || bot.description || 'Ask anything to start.'}
      </p>
      {(
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
          {prompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="gb-btn-outline gb-starter-pill"
              onClick={() => onUsePrompt(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export interface MessageListProps {
  searchFocused?: boolean
  /** When the call with this bot began that goes on now. */
  callSince?: number | null
  bot: WorkspaceBot
  messages: ChatMessage[]
  isMockMode: boolean
  onReviewDiff: (approval: PendingApproval) => void
  onResolveApproval: (approvalId: string, decision: 'approved' | 'denied') => void
  onUsePrompt: (text: string) => void
  /** Keeps a message as a note this bot can reuse. */
  rememberSessionId?: string
  /** Sends a message in this chat; the stop card's Continue uses it. */
  onContinue?: (text: string) => void
  onSaveNote?: (text: string) => Promise<void>
  /** Shown after the last message: what went wrong with it, and what to do. */
  footer?: ReactNode
  /** Independent local activity card; never stands in for a last-message recovery action. */
  afterMessages?: ReactNode
  /** Stop was pressed and the reply has not ended yet. */
  stopping?: boolean
  /** The bot whose Antigravity reply has to end first. */
  waitingFor?: string
  /** The run is paused on an approval: the progress line says so instead of Working. */
  awaitingApproval?: boolean
}

/** A message added during a reply is shown above it, so the reply and its progress stay at the bottom. */
function beforeReply(messages: ChatMessage[]): ChatMessage[] {
  const shown: ChatMessage[] = []
  for (const message of messages) {
    let at = shown.length
    if (message.role === 'user' && message.steered) {
      if (at > 0 && shown[at - 1]!.role === 'assistant') at -= 1
    }
    shown.splice(at, 0, message)
  }
  return shown
}

export function MessageList({
  bot,
  messages,
  isMockMode,
  onReviewDiff,
  onResolveApproval,
  onUsePrompt,
  onSaveNote,
  onContinue,
  rememberSessionId,
  footer,
  afterMessages,
  stopping = false,
  waitingFor,
  callSince,
  awaitingApproval, searchFocused = false,
}: MessageListProps) {
  // With the stop card on the last reply, its Continue replaces the Retry bar; without Continue the bar stays.
  const lastReply = messages.at(-1)
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  // Follows the newest text while the reader is at the bottom; scrolling up stops it.
  const follow = useRef(true)
  const lastTop = useRef(0)
  const [away, setAway] = useState(false)
  const focused=useRef(searchFocused); focused.current=searchFocused
  const toEnd = () => {
    if (focused.current) return
    follow.current = true
    setAway(false)
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }
  // Opening another conversation, or sending, goes to the end.
  const first = messages[0]?.id
  const sent = [...messages].reverse().find(message => message.role === 'user')?.id
  useLayoutEffect(toEnd, [first, sent])
  useEffect(() => {
    if (!inner.current) return
    const observer = new ResizeObserver(() => { if (follow.current) toEnd() })
    observer.observe(inner.current)
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [messages.length === 0])
  return (
    <div className="gb-messages" data-gaze-area={messages.length === 0 || undefined} role="log" aria-label={`${bot.name} conversation`} ref={box} onScroll={() => {
      const element = box.current!
      follow.current = followsEnd(element, lastTop.current, follow.current)
      lastTop.current = element.scrollTop
      setAway(!follow.current)
    }}>
      {messages.length === 0 ? (
        <><EmptyConversation bot={bot} isMockMode={isMockMode} onUsePrompt={onUsePrompt} />{footer}{afterMessages}</>
      ) : (
        <div className="gb-messages-inner" ref={inner}>
          {foldCalls(beforeReply(messages), { since: callSince, open: searchFocused, day: dayLabel }, (msg, index, shown, folds) => {
            const day = dayLabel(msg.createdAt)
            const heading = !folds && day && day !== dayLabel(shown[index - 1]?.createdAt)
              ? <div className="gb-timestamp">{day}</div> : null
            if (msg.role === 'user') {
              // Attached terminal output is not part of the note.
              const message = terminalMessage(msg.text)
              const said = message.kind === 'report' ? '' : message.text.trim()
              return <Fragment key={msg.id}>{heading}<div className="gb-user-turn" data-search-message-id={msg.id} data-search-reply-index="">
                {msg.steered && <small className="gb-muted">Added while working</small>}
                {msg.spoken && !msg.call && <small className="gb-muted">Said in a call</small>}
                {msg.files && <AttachmentList files={msg.files} />}<UserMessage text={msg.text} time={msg.timestamp} />
                {said && <div className="gb-message-actions"><small>{msg.timestamp}</small><CopyMessage text={said} />
                  {onSaveNote && <SaveNote text={said} onSave={onSaveNote} />}</div>}
              </div></Fragment>
            }
            return (
              <Fragment key={msg.id}>{heading}<ReplyContext.Provider value={{ id: msg.id, latest: index === shown.length - 1 }}><div className="gb-assistant-turn" data-solo data-search-message-id={msg.id} data-search-reply-index="">
                {/* One bot answers here and the bar over the chat names it, so its face is enough. */}
                <ReplyParts time={msg.timestamp} head={<><BotAvatar config={bot.avatar} size={24} motion={msg.streaming ? { id: `reply:${msg.id}`, as: 'full' } : undefined}
                    status={!msg.streaming ? 'idle' : awaitingApproval || msg.approval?.decision === 'pending' ? 'approval' : msg.text || msg.tools?.length ? 'working' : 'thinking'} />
                  <span className="wt-sr-only">{bot.name}</span></>} text={msg.text} steps={msg.tools ?? []} streaming={Boolean(msg.streaming)} end={msg.endedAt} by={msg.ended === 'you' ? 'you' : undefined} since={msg.createdAt}
                  error={errorUnder(msg, { last: index === shown.length - 1, bar: Boolean(footer) })}
                  status={!msg.streaming ? undefined : stopping ? 'Stopping…' : msg.sending ? 'Sending…' : awaitingApproval || msg.approval?.decision === 'pending' ? 'Waiting for approval'
                    : msg.reconnecting ?? (waitingFor ? `Waiting for ${waitingFor}. Antigravity answers one conversation at a time.` : undefined)} />
                {noAnswer(msg) && !(msg.approval && msg.approval.decision === 'pending') && <StopCard steps={msg.tools ?? []} ended={msg.ended} error={msg.error} runtimeId={bot.runtimeId}
                  createdAt={msg.createdAt} endedAt={msg.endedAt} onContinue={index === shown.length - 1 ? onContinue : undefined} />}
                {msg.references && !msg.streaming && <p className="gb-message-references">
                  Used {[msg.references.notes > 0 && `${msg.references.notes} memory note${msg.references.notes > 1 ? 's' : ''}`,
                    msg.references.documents.length > 0 && `documents: ${msg.references.documents.join(', ')}`].filter(Boolean).join(' · ')}
                </p>}
                {msg.approval && (
                  <ApprovalCard
                    approval={msg.approval}
                    onReviewDiff={onReviewDiff}
                    onResolve={onResolveApproval}
                  />
                )}
                {rememberSessionId && !msg.streaming && !msg.sending && !msg.error &&
                  shown[index-1]?.role==='user' && shown[index-1].text.length<=160 &&
                  /^(?:(?:please )?use .+ instead of .+|không dùng .+, hãy dùng .+)$/iu.test(shown[index-1].text.trim()) &&
                  <RememberCorrection key={rememberSessionId+':'+msg.id} sessionId={rememberSessionId} replyId={msg.id} projectIdentity={bot.projectId?bot.projectId+":"+bot.workspacePath:""} />}
                {!msg.streaming && msg.text.trim() && <div className="gb-message-actions" data-latest={index === shown.length - 1}>
                  <CopyMessage text={msg.text.trim()} />{onSaveNote && <SaveNote text={msg.text.trim()} onSave={onSaveNote} />}{(msg.tools?.length ?? 0) > 0 && <small>{msg.timestamp}</small>}
                </div>}
              </div></ReplyContext.Provider></Fragment>
            )
          })}
          {!(onContinue && lastReply?.role === 'assistant' && noAnswer(lastReply)) && footer}
          {afterMessages}
        </div>
      )}
      {away && messages.length > 0 && <button type="button" className="gb-jump-latest" onClick={toEnd}>Jump to latest</button>}
    </div>
  )
}
