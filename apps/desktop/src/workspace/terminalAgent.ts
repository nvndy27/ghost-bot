/** Ghost Chat sending a prompt to an agent in a Ghost Terminal pane and waiting for it to finish. */
import { findTerminal, lastActivity, paneById, projectTerminals, readTerminalOutput, readTerminalScreen, busyTerminals, pasteData, watchBusy, hasHiddenSecret, HIDDEN_SECRET_REFUSAL } from './terminalLink.ts'
import { asksSecret, hasBox, readChoice, waitingFor, type Choice } from './terminalQuestion.ts'
export { waitingFor }

/** Replies a chat may send by itself before it has to ask again. */
export const MAX_AUTO = 5

export type AgentState = { phase: 'ready' | 'sent' | 'working' | 'password' | 'question' | 'done' | 'stopped' | 'error'; detail: string }

/** Lines that say nothing about the work: tips, an empty input line, rules and the mode line. */
const NOISE = /^[^\p{L}\p{N}]*tip:|^\s*[>❯]+\s*$|^\s*[-=_*─━═]{3,}\s*$|^[^\p{L}\p{N}]*(auto mode|accept edits|bypass permissions|plan mode) on\b/iu
/** The last lines worth showing. Only for the eye: what the pane is waiting for is read from the whole output. */
export const previewLines = (output: string) => output.split('\n').filter(line => line.trim() && !NOISE.test(line)).slice(-3).join('\n')

/** What a waiting pane asks. Without a choice it could not be read for certain, or it is a secret. */
export type PaneQuestion = { kind: 'password' | 'question'; text: string; choice: Choice | null }
export function paneQuestion(id: string): PaneQuestion | null {
  const output = readTerminalOutput(id, 40)
  const choice = readChoice(readTerminalScreen(id))
  const kind = choice && asksSecret(choice) ? 'password' : waitingFor(output) ?? (choice && 'question')
  return kind && { kind, text: previewLines(output), choice }
}

/** The one place that decides who answers a waiting pane and where. Today that is always the person, here if the
 *  question was read for certain, else in the terminal. A mode that answers by itself would be a third result. */
export const answerIn = (question: PaneQuestion): 'chat' | 'terminal' =>
  question.kind === 'question' && question.choice ? 'chat' : 'terminal'

/** The question in one line, for the bell and the panel. */
export const questionLine = (question: PaneQuestion) => question.kind === 'password' ? 'It wants a password or a code'
  : question.choice?.parts.filter(part => !part.code).at(-1)?.text.trim() || question.text.trimEnd().split('\n').at(-1)!.trim() || 'Needs you'

/** The project's agent panes that wait for the person. A shell counts only while an agent's question is on its screen. */
export const waitingPanes = (projectId: string) => projectTerminals(projectId).flatMap(pane => {
  const question = paneQuestion(pane.id)
  return question && (question.choice || paneById(pane.id)?.agent) ? [{ ...pane, question }] : []
})

const answering = new Set<string>()
/** Marks the chosen option with the arrow keys and presses Enter only once the same question shows it marked.
 *  Returns what to tell the person when nothing was confirmed. */
export async function answerPane(id: string, key: string, option: number, timing = { poll: 50, limit: 2000 }): Promise<string> {
  const pane = paneById(id)
  if (!pane) return 'This terminal is closed.'
  if (answering.has(id)) return ''
  const now = () => {
    const question = paneQuestion(id)
    return question && answerIn(question) === 'chat' && question.choice?.key === key ? question.choice : null
  }
  const changed = 'The question changed. Nothing was sent.'
  answering.add(id)
  try {
    let choice = now()
    if (!choice?.options[option]) return changed
    const steps = option - choice.selected
    if (steps) await pane.send((steps > 0 ? '\x1b[B' : '\x1b[A').repeat(Math.abs(steps)))
    for (const started = Date.now(); choice?.selected !== option; choice = now()) {
      if (Date.now() - started > timing.limit) return choice ? 'The terminal did not take the choice. Answer it there.' : changed
      await pause(timing.poll)
    }
    await pane.send('\r')
    return ''
  } catch { return `${pane.label} did not accept the answer.` }
  finally { answering.delete(id) }
}

/** Reads the `to: <terminal>` line of a ghost-prompt block. */
export function parsePrompt(block: string): { to: string; prompt: string } {
  const match = /^\s*to:[ \t]*(.+)\n/i.exec(block)
  return { to: match?.[1]?.trim() ?? '', prompt: (match ? block.slice(match[0].length) : block).trim() }
}

const states = new Map<string, AgentState>()
const stops = new Set<string>()
const watchers = new Set<() => void>()
const set = (key: string, state: AgentState) => { states.set(key, state); for (const watcher of watchers) watcher() }
/** Which prompts were delivered survives a restart, so a sent card never offers Send as if new. */
const SENT_KEY = 'ghost-terminal-sent'
const SENT: AgentState = { phase: 'sent', detail: '' }
function sentKeys(): string[] {
  try { return JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]') as string[] } catch { return [] }
}
function rememberSent(key: string): void {
  try { localStorage.setItem(SENT_KEY, JSON.stringify([...sentKeys().filter(item => item !== key), key].slice(-500))) } catch { /* known for this run only */ }
}
export const agentState = (key: string) => states.get(key) ?? (sentKeys().includes(key) ? SENT : undefined)
export function watchAgents(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => { watchers.delete(watcher) }
}
export function stopPrompt(key: string): void { stops.add(key) }

/** A message the user typed lets the next reply send by itself and restarts the count. */
const armed = new Map<string, { ready: boolean; used: number }>()
export function armAuto(sessionId: string, typed: boolean): void {
  armed.set(sessionId, { ready: true, used: typed ? 0 : armed.get(sessionId)?.used ?? 0 })
}
export function takeAuto(sessionId: string): boolean {
  const state = armed.get(sessionId)
  if (!state?.ready || state.used >= MAX_AUTO) return false
  armed.set(sessionId, { ready: false, used: state.used + 1 })
  return true
}

const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

/** Pastes, presses Enter, then watches until the agent goes quiet. `report` gets what the pane shows then. */
export async function runPrompt(key: string, to: string, prompt: string, projectId: string | undefined,
  report: (label: string, output: string) => void, timing = { poll: 500, quiet: 6000, limit: 20 * 60_000 }): Promise<void> {
  const current = states.get(key)?.phase
  if (current === 'working' || current === 'password' || current === 'question') return
  const found = findTerminal(to, projectId)
  if (!found) return set(key, { phase: 'error', detail: `No open terminal ${to ? `named ${to} ` : ''}in this project.` })
  const { id, pane } = found
  // Enter would answer whatever the pane is asking, so nothing is sent while it asks.
  if (waitingFor(readTerminalOutput(id, 12))) return set(key, { phase: 'error', detail: `${pane.label} is waiting for your answer. Answer it first.` })
  if (hasHiddenSecret(prompt)) return set(key, { phase: 'error', detail: HIDDEN_SECRET_REFUSAL })
  const data = pasteData(prompt, pane.terminal()?.modes.bracketedPasteMode ?? false)
  if (data === null) return set(key, { phase: 'error', detail: 'This prompt is too long for the terminal.' })
  stops.delete(key)
  set(key, { phase: 'working', detail: pane.label })
  try {
    await pane.send(data)
    await pause(timing.poll)
    // A question that came up in the meantime would take this Enter as its answer.
    if (hasBox(readTerminalOutput(id, 12))) return set(key, { phase: 'error', detail: `${pane.label} asked a question before the prompt was sent. Answer it, then send again.` })
    await pane.send('\r')
    rememberSent(key)
  } catch { return set(key, { phase: 'error', detail: `${pane.label} did not accept the text.` }) }
  const started = Date.now()
  let seen = '', changed = started
  while (Date.now() - started < timing.limit) {
    await pause(timing.poll)
    if (stops.delete(key)) return set(key, { phase: 'stopped', detail: `Stopped watching ${pane.label}. It may still be working.` })
    const output = readTerminalOutput(id, 40)
    if (output !== seen) { seen = output; changed = Date.now() }
    const waiting = waitingFor(output)
    const last = previewLines(output)
    if (waiting) { set(key, { phase: waiting, detail: `${pane.label}\n${last}` }); changed = Date.now(); continue }
    set(key, { phase: 'working', detail: `${pane.label}\n${last}` })
    if (busyTerminals().has(id) || /esc to interrupt/i.test(output) || Date.now() - changed < timing.quiet) continue
    set(key, { phase: 'done', detail: `${pane.label}\n${last}` })
    return report(pane.label, output)
  }
  set(key, { phase: 'error', detail: `${pane.label} is still working after 20 minutes.` })
}

/** Desktop notification when an agent pane stops after working a while and nobody is looking at it. */
export function notifyFinished(minimum = 8000, show = (title: string, body: string) => {
  const notice = new Notification(title, { body })
  notice.onclick = () => window.focus()
}): () => void {
  const since = new Map<string, number>()
  return watchBusy(() => {
    const busy = busyTerminals()
    for (const id of busy) if (!since.has(id)) since.set(id, Date.now())
    for (const [id, start] of since) {
      if (busy.has(id)) continue
      since.delete(id)
      const pane = paneById(id)
      if (!pane?.agent || Date.now() - start < minimum) continue
      if (typeof document !== 'undefined' && document.hasFocus() && pane.terminal()?.element?.offsetParent) continue
      const output = readTerminalOutput(id, 12)
      show(`${pane.label} ${waitingFor(output) ? 'needs you' : 'finished'}`, lastActivity(output).slice(0, 160))
    }
  })
}
