import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ChevronDown, SquareTerminal } from 'lucide-react'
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
  const status = {
    ready: reply.latest ? 'Waiting for you' : 'Not sent', sent: 'Sent', working: 'Working…', password: 'Needs a password',
    question: 'Asking you', done: 'Finished', stopped: 'Stopped', error: 'Not sent',
  }[phase]

  // One line by default. It opens by itself while it waits for the person: to confirm the newest one, answer, or read an error.
  const expanded = open ?? (editing || (phase === 'ready' && reply.latest) || phase === 'password' || phase === 'question' || phase === 'error')
  return <section className="gb-terminal-card" data-phase={phase} aria-label="Terminal prompt">
    <button type="button" className="gb-terminal-toggle" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
      <SquareTerminal size={16} aria-hidden="true" />
      <strong>Prompt for {target}</strong>
      <span>{expanded ? '' : prompt.split('\n')[0]}</span>
      <em role="status">{status}</em>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    {expanded && <>
      {editing ? <textarea className="gb-input" aria-label="Prompt" value={prompt} rows={Math.min(16, Math.max(4, prompt.split('\n').length + 1))} onChange={event => setPrompt(event.target.value)} />
        : <PromptText text={prompt} />}
      {state?.detail && <pre>{state.detail}</pre>}
      {phase === 'password' && <small>Answer in the terminal. Chat continues afterwards.</small>}
      {phase === 'question' && <small>Answer above the message box or in the terminal. Chat continues afterwards.</small>}
    </>}
    {/* Buttons only while there is something to do. A prompt is never sent from a folded old card. */}
    {(expanded || running || (phase === 'ready' && reply.latest)) && <footer>
      {!running && <button type="button" className="gb-btn gb-btn-primary" onClick={() => { setEditing(false); run() }}>{phase === 'ready' ? 'Send' : 'Send again'}</button>}
      {!running && <button type="button" className="gb-btn gb-btn-outline" onClick={() => { setEditing(!editing); setOpen(true) }}>{editing ? 'Done editing' : 'Edit'}</button>}
      {running && <button type="button" className="gb-btn gb-btn-outline" onClick={() => stopPrompt(key)}>Stop</button>}
      {chat.open && <button type="button" className="gb-btn gb-terminal-open" onClick={chat.open}>Open terminal</button>}
    </footer>}
  </section>
}

/** A long prompt shows its start and says how much is left; opened, it is part of the page, not a box that scrolls inside it. */
function PromptText({ text }: { text: string }) {
  const box = useRef<HTMLParagraphElement>(null)
  const [all, setAll] = useState(false)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (!element || all) return
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [text, all])
  return <div className="gb-prompt-text" data-cut={cut && !all}>
    <p ref={box} data-all={all}>{text}</p>
    {(cut || all) && <button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? 'Show less' : `Show the whole prompt (${text.length.toLocaleString()} characters)`}</button>}
  </div>
}
