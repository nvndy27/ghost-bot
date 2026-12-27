import { useEffect, useState } from 'react'
import { SquareTerminal } from 'lucide-react'
import { answerIn, answerPane, waitingPanes, type PaneQuestion } from '../workspace/terminalAgent.ts'

/** Draws again every second: what a terminal shows is not React state. */
export function useEverySecond(on = true): void {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!on) return
    const timer = window.setInterval(() => tick(count => count + 1), 1000)
    return () => window.clearInterval(timer)
  }, [on])
}

/** Above the message box: every agent terminal of the bot's project that waits for the person. */
export function TerminalQuestions({ projectId, open }: { projectId: string; open?: (terminalId: string) => void }) {
  useEverySecond()
  const panes = waitingPanes(projectId)
  if (!panes.length) return null
  return <div className="gb-questions">{panes.map(pane => <TerminalQuestionCard key={pane.id} {...pane} open={open} />)}</div>
}

export function TerminalQuestionCard({ id, label, title, question, open }:
  { id: string; label: string; title: string; question: PaneQuestion; open?: ((terminalId: string) => void) | undefined }) {
  const { choice } = question
  const buttons = choice && answerIn(question) === 'chat'
  const [sent, setSent] = useState<{ key: string; error: string }>()
  const sending = sent !== undefined && !sent.error && sent.key === choice?.key
  useEffect(() => {
    if (!sending) return
    // Still there after a while: the agent asked the same thing again.
    const timer = window.setTimeout(() => setSent(undefined), 5000)
    return () => window.clearTimeout(timer)
  }, [sending])
  const answer = (option: number) => {
    if (!choice) return
    setSent({ key: choice.key, error: '' })
    void answerPane(id, choice.key, option).then(error => { if (error) setSent({ key: choice.key, error }) })
  }
  return <section className="gb-terminal-card gb-question-card" data-phase={question.kind} aria-label={`${label} is asking`}>
    <header><SquareTerminal size={16} aria-hidden="true" /><strong>{label} is asking you</strong><span title={title}>{title === label ? '' : title}</span></header>
    {choice ? choice.parts.map((part, at) => part.code ? <pre key={at}>{part.text}</pre> : <p key={at}>{part.text}</p>) : <pre>{question.text}</pre>}
    {buttons && <div className="gb-question-options">{choice.options.map((option, at) =>
      // Typing an own answer needs the terminal.
      option.label !== 'Type something else' && <button key={at} type="button" className="gb-btn gb-btn-outline" disabled={sending} onClick={() => answer(at)}>
        {option.label}{option.detail && <> <span>{option.detail}</span></>}</button>)}</div>}
    <footer>
      <small role="status">{sent?.error || (sending ? 'Sending your answer…' : buttons ? '' : question.kind === 'password'
        ? 'It wants a password or a code. Type it in the terminal, never in chat.' : 'This can only be answered in the terminal.')}</small>
      {open && <button type="button" className={`gb-btn ${buttons ? 'gb-terminal-open' : 'gb-btn-primary'}`} onClick={() => open(id)}>Open terminal</button>}
    </footer>
  </section>
}
