import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { Check, ChevronRight, SquareTerminal } from 'lucide-react'
import { agentState, parsePrompt, runPrompt, stopPrompt, takeAuto, watchAgents } from '../workspace/terminalAgent.ts'
import { findTerminal } from '../workspace/terminalLink.ts'

/** The chat a reply belongs to. Without it a ghost-prompt block is only text. */
export const TerminalChat = createContext<{
  sessionId: string
  projectId: string | undefined
  /** Skip permissions: send to agent terminals without asking. */
  skip: boolean
  report: (label: string, output: string) => void
  open: (() => void) | undefined
} | null>(null)
export const ReplyContext = createContext<{ id: string; latest: boolean }>({ id: '', latest: false })

export function TerminalPromptCard({ block, index }: { block: string; index: number }) {
  const chat = useContext(TerminalChat)
  const reply = useContext(ReplyContext)
  const parsed = parsePrompt(block)
  const [prompt, setPrompt] = useState(parsed.prompt)
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState<boolean | null>(null)
  const key = `${reply.id}:${index}`
  const state = useSyncExternalStore(watchAgents, () => agentState(key))
  const run = () => { if (chat) void runPrompt(key, parsed.to, prompt, chat.projectId, chat.report) }

  useEffect(() => {
    // Only a fresh reply, only into an agent (a shell would run the text as a command).
    if (chat?.skip && reply.latest && !agentState(key) && findTerminal(parsed.to, chat.projectId)?.pane.agent && takeAuto(chat.sessionId)) run()
  }, [])

  if (!chat) return <pre className="gb-md-pre"><code>{block}</code></pre>
  const phase = state?.phase ?? 'ready'
  const running = phase === 'working' || phase === 'password' || phase === 'question'
  const target = findTerminal(parsed.to, chat.projectId)?.pane.label ?? (parsed.to || 'terminal')
  const title = {
    ready: `Send to ${target}`, sent: `Sent to ${target}`, working: `${target} is working…`, password: `${target} needs a password`,
    question: `${target} is asking you`, done: `${target} finished`, stopped: 'Stopped', error: 'Not sent',
  }[phase]

  // One line by default. It opens by itself while it waits for the person: to confirm the newest one, answer, or read an error.
  const expanded = open ?? (editing || (phase === 'ready' && reply.latest) || phase === 'password' || phase === 'question' || phase === 'error')
  return <section className="gb-terminal-card" data-phase={phase} aria-label="Terminal prompt">
    <header><button type="button" className="gb-terminal-toggle" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
      <ChevronRight size={14} aria-hidden="true" />
      {phase === 'sent' || phase === 'done' ? <Check size={14} aria-hidden="true" /> : <SquareTerminal size={14} aria-hidden="true" />}<strong role="status">{title}</strong>
      {!expanded && <span>{prompt.split('\n')[0]}</span>}
    </button></header>
    {expanded && <>
      {editing ? <textarea aria-label="Prompt" value={prompt} rows={4} onChange={event => setPrompt(event.target.value)} />
        : <p>{prompt}</p>}
      {state?.detail && <pre>{state.detail}</pre>}
      {(phase === 'password' || phase === 'question') && <small>Answer in the terminal. Chat continues afterwards.</small>}
    </>}
    {/* Buttons only while there is something to do. A prompt is never sent from a folded old card. */}
    {(expanded || running || (phase === 'ready' && reply.latest)) && <footer>
      {!running && <button type="button" className="gb-btn gb-btn-primary" onClick={() => { setEditing(false); run() }}>{phase === 'ready' ? 'Send' : 'Send again'}</button>}
      {!running && <button type="button" className="gb-btn" onClick={() => { setEditing(!editing); setOpen(true) }}>{editing ? 'Cancel' : 'Edit'}</button>}
      {running && <button type="button" className="gb-btn" onClick={() => stopPrompt(key)}>Stop</button>}
      {chat.open && <button type="button" className="gb-btn" onClick={chat.open}>Open terminal</button>}
    </footer>}
  </section>
}
