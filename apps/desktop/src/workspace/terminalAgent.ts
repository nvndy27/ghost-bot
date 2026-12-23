/** Ghost Chat sending a prompt to an agent in a Ghost Terminal pane and waiting for it to finish. */
import { findTerminal, lastActivity, paneById, readTerminalOutput, busyTerminals, pasteData, watchBusy, hasHiddenSecret, HIDDEN_SECRET_REFUSAL } from './terminalLink.ts'

/** Replies a chat may send by itself before it has to ask again. */
export const MAX_AUTO = 5

export type AgentState = { phase: 'ready' | 'sent' | 'working' | 'password' | 'question' | 'done' | 'stopped' | 'error'; detail: string }

/** What the last lines are waiting for. The chat never answers either one itself. */
export function waitingFor(output: string): 'password' | 'question' | null {
  const lines = output.split('\n').filter(line => line.trim())
  if (/(password|passphrase|mật khẩu|verification code|one-time code|\botp\b|\btoken\b)[^\n]{0,40}[:?]\s*$/i.test(lines.slice(-2).join('\n'))) return 'password'
  return /\(y\/n\)|\[y\/n\]|\(yes\/no[^)]*\)|do you want to\b|❯\s*1\.|press enter to (continue|confirm)|trust (this|the files)/i
    .test(lines.slice(-8).join('\n')) ? 'question' : null
}

/** Lines that say nothing about the work: tips, an empty input line, rules and the mode line. */
const NOISE = /^[^\p{L}\p{N}]*tip:|^\s*[>❯]+\s*$|^\s*[-=_*─━═]{3,}\s*$|^[^\p{L}\p{N}]*(auto mode|accept edits|bypass permissions|plan mode) on\b/iu
/** The last lines worth showing. Only for the eye: what the pane is waiting for is read from the whole output. */
export const previewLines = (output: string) => output.split('\n').filter(line => line.trim() && !NOISE.test(line)).slice(-3).join('\n')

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
  if (waitingFor(readTerminalOutput(id, 12))) return set(key, { phase: 'error', detail: `${pane.label} is waiting for your answer. Answer it there first.` })
  if (hasHiddenSecret(prompt)) return set(key, { phase: 'error', detail: HIDDEN_SECRET_REFUSAL })
  const data = pasteData(prompt, pane.terminal()?.modes.bracketedPasteMode ?? false)
  if (data === null) return set(key, { phase: 'error', detail: 'This prompt is too long for the terminal.' })
  stops.delete(key)
  set(key, { phase: 'working', detail: pane.label })
  try {
    await pane.send(data)
    await pause(timing.poll)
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
