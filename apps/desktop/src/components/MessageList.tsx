import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, Bookmark, BookmarkCheck, Check, ChevronRight, Copy, Loader2, Minus, ShieldCheck } from 'lucide-react'
import type {
  ChatMessage,
  PendingApproval,
  ToolStep,
  WorkspaceBot,
} from '../types/workspace.ts'
import { AttachmentList } from './Attachments.tsx'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE } from './IconButton.tsx'
import { SafeMarkdown } from './SafeMarkdown.tsx'
import { RememberCorrection } from './RememberCorrection.tsx'
import { ReplyContext } from './TerminalPromptCard.tsx'
import { followsEnd } from '../state/followEnd.ts'
import { elapsed, errorText } from '../state/userText.ts'
import { TERMINAL_MARK } from '../workspace/terminalLink.ts'

/** How the app starts the message it sends when a terminal agent finishes. */
const AUTO_REPORT = 'Automatic message from Ghost Bot: '

function dayLabel(at: string | undefined): string {
  if (!at) return ''
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ''
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function UserMessage({ text, time }: { text: string; time?: string }) {
  const at = text.lastIndexOf(TERMINAL_MARK)
  if (at < 0) return <div className="gb-user-bubble" title={time}>{text}</div>
  const attached = text.slice(at + TERMINAL_MARK.length)
  const end = attached.indexOf(']\n')
  const label = attached.slice(0, end)
  // A result the app sent back is one line until opened.
  if (text.startsWith(AUTO_REPORT)) return <details className="gb-terminal-result" title={time}>
    <summary>Terminal result: {label}</summary><pre>{attached.slice(end + 2)}</pre>
  </details>
  // Terminal context the app added to a typed message stays out of the conversation.
  return <div className="gb-user-bubble" title={[time, `Sent with recent output of ${label}`].filter(Boolean).join(' · ')}>{text.slice(0, at)}</div>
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

function ToolRow({ step }: { step: ToolStep }) {
  const head = <>
    <span className={step.status === 'done' ? 'gb-tool-dot-done' : 'gb-tool-dot-running'} aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
      {step.status === 'done' ? <Check size={ICON_SIZE.xs} strokeWidth={2.2} />
        : step.status === 'stopped' ? <Minus size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} />
        : step.status === 'failed' ? <AlertCircle size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} style={{ color: 'var(--gb-danger)' }} />
          : <Loader2 size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-spin" />}
    </span>
    <span className="gb-tool-label" title={step.label}>{step.label}</span>
    {step.detail && <code className="gb-tool-detail" title={step.detail}>{step.detail}</code>}
    {step.status === 'failed' && <span className="gb-tool-failed">failed</span>}
    {step.status === 'stopped' && <span className="gb-muted">no result</span>}
    {step.output && <ChevronRight size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-tool-open" aria-hidden="true" />}
  </>
  // A step that returned something opens to show it; a failure shows why.
  return step.output
    ? <details className="gb-tool-row gb-tool-row-open" open={step.status === 'failed' || undefined}>
        <summary>{head}</summary>
        <pre className="gb-tool-output">{step.output}</pre>
      </details>
    : <div className="gb-tool-row">{head}</div>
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

/** What the bot is doing now and for how long, so a slow reply does not look stuck. */
export function RunProgress({ since, writing, tools, stopping, waitingFor, awaitingApproval, reconnecting, sending }: { since: string | undefined; writing: boolean; tools: ToolStep[] | undefined; stopping: boolean; waitingFor: string | undefined; awaitingApproval?: boolean; reconnecting?: string; sending?: boolean }) {
  const step = tools?.filter(item => item.status === 'running').at(-1)
  return <p className="gb-run-progress">
    <span role="status">{stopping ? 'Stopping…' : sending ? 'Sending…' : awaitingApproval ? 'Waiting for approval' : reconnecting ? reconnecting : waitingFor ? `Waiting for ${waitingFor}. Antigravity answers one conversation at a time.` : step ? `Running ${step.label}` : writing || tools?.length ? 'Working' : 'Thinking'}</span>
    <Timer since={since} />
  </p>
}

/** Finished steps fold into one line; what is running or failed stays in sight. */
export function ToolActivityCard({ tools }: { tools: ToolStep[] }) {
  const over = (step: ToolStep) => step.status === 'done' || step.status === 'stopped'
  const done = tools.filter(over)
  const open = tools.filter(step => !over(step))
  return (
    <div className="gb-card gb-tool-card" role="region" aria-label="Tool activity">
      {done.length > 0 && <details className="gb-tool-fold">
        <summary><Check size={ICON_SIZE.xs} strokeWidth={2.2} aria-hidden="true" /><span>Ran {done.length} {done.length === 1 ? 'step' : 'steps'}</span></summary>
        <div className="gb-tool-list">{done.map(step => <ToolRow key={step.id} step={step} />)}</div>
      </details>}
      {open.length > 0 && <div className="gb-tool-list">{open.map(step => <ToolRow key={step.id} step={step} />)}</div>}
    </div>
  )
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
        <BotAvatar config={bot.avatar} status={bot.avatarStatus} size={68} />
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
  bot: WorkspaceBot
  messages: ChatMessage[]
  isMockMode: boolean
  onReviewDiff: (approval: PendingApproval) => void
  onResolveApproval: (approvalId: string, decision: 'approved' | 'denied') => void
  onUsePrompt: (text: string) => void
  /** Keeps a message as a note this bot can reuse. */
  rememberSessionId?: string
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
  rememberSessionId,
  footer,
  afterMessages,
  stopping = false,
  waitingFor,
  awaitingApproval, searchFocused = false,
}: MessageListProps) {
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
    <div className="gb-messages" role="log" aria-label={`${bot.name} conversation`} ref={box} onScroll={() => {
      const element = box.current!
      follow.current = followsEnd(element, lastTop.current, follow.current)
      lastTop.current = element.scrollTop
      setAway(!follow.current)
    }}>
      {messages.length === 0 ? (
        <><EmptyConversation bot={bot} isMockMode={isMockMode} onUsePrompt={onUsePrompt} />{footer}{afterMessages}</>
      ) : (
        <div className="gb-messages-inner" ref={inner}>
          {beforeReply(messages).map((msg, index, shown) => {
            const day = dayLabel(msg.createdAt)
            const heading = day && day !== dayLabel(shown[index - 1]?.createdAt)
              ? <div className="gb-timestamp">{day}</div> : null
            if (msg.role === 'user') {
              // Attached terminal output is not part of the note.
              const said = msg.text.split(TERMINAL_MARK)[0]!.trim()
              return <Fragment key={msg.id}>{heading}<div className="gb-user-turn" data-search-message-id={msg.id} data-search-reply-index="">
                {msg.steered && <small className="gb-muted">Added while working</small>}
                {msg.files && <AttachmentList files={msg.files} />}<UserMessage text={msg.text} time={msg.timestamp} />
                {said && <div className="gb-message-actions"><small>{msg.timestamp}</small><CopyMessage text={said} />
                  {onSaveNote && <SaveNote text={said} onSave={onSaveNote} />}</div>}
              </div></Fragment>
            }
            return (
              <Fragment key={msg.id}>{heading}<ReplyContext.Provider value={{ id: msg.id, latest: index === shown.length - 1 }}><div className="gb-assistant-turn" data-search-message-id={msg.id} data-search-reply-index="">
                <div className="gb-assistant-author">
                  <BotAvatar config={bot.avatar} status={msg.streaming ? 'working' : 'idle'} size={24} />
                  <span>{bot.name}</span>
                  <small className="gb-muted">{msg.timestamp}</small>
                </div>
                {!msg.streaming && msg.endedAt && elapsed(msg.createdAt, Date.parse(msg.endedAt)) && <p className="gb-run-progress">Worked for {elapsed(msg.createdAt, Date.parse(msg.endedAt))}</p>}
                {/* What it did comes before what it says. */}
                {msg.tools && msg.tools.length > 0 && <ToolActivityCard tools={msg.streaming ? msg.tools
                  : msg.tools.map(step => step.status === 'running' ? { ...step, status: 'stopped' } : step)} />}
                {!msg.streaming && !msg.text.trim() && !msg.approval && !msg.error && <p className="gb-muted">No reply.</p>}
                <ReplyText text={msg.text} streaming={Boolean(msg.streaming)} />
                {msg.streaming && msg.approval?.decision !== 'pending' && <RunProgress since={msg.createdAt} writing={Boolean(msg.text.trim())} tools={msg.tools} stopping={stopping} waitingFor={waitingFor} awaitingApproval={awaitingApproval} reconnecting={msg.reconnecting} sending={msg.sending} />}
                {/* Under the last message the footer says it, with Retry. */}
                {msg.error && !(footer && index === shown.length - 1) && <p className="gb-run-error">Failed: {msg.error}</p>}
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
                  <CopyMessage text={msg.text.trim()} />{onSaveNote && <SaveNote text={msg.text.trim()} onSave={onSaveNote} />}
                </div>}
              </div></ReplyContext.Provider></Fragment>
            )
          })}
          {footer}
          {afterMessages}
        </div>
      )}
      {away && messages.length > 0 && <button type="button" className="gb-jump-latest" onClick={toEnd}>Jump to latest</button>}
    </div>
  )
}
