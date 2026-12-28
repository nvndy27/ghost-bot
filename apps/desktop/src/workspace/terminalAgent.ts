/** Ghost Chat sending a prompt to an agent in a Ghost Terminal pane and waiting for it to finish. */
import { AGENT_CLI_LABELS, type AgentCli } from '@ghost-bot/shared-types/project-registry'
import { readAgentPanes, type RunChoice } from './agentPanes.ts'
import { atShell, cleanOutput, codexLeft, findTerminal, lastActivity, looksRunning, paneById, PASTE_MAX, projectTerminals, readTerminalOutput, readTerminalScreen, readTypedScreen, shownAgent, busyTerminals, pasteData, watchBusy, hasHiddenSecret, HIDDEN_SECRET_REFUSAL } from './terminalLink.ts'
import { asksSecret, hasBox, readChoice, stillStarting, waitingFor, type Choice } from './terminalQuestion.ts'
export { waitingFor }

/** Replies a chat may send by itself before it has to ask again. */
export const MAX_AUTO = 5

export type AgentState = {
  phase: 'ready' | 'opening' | 'waiting' | 'asking' | 'sent' | 'working' | 'password' | 'question' | 'done' | 'stopped' | 'error'; detail: string
  /** Set for a prompt that opened its agent: which one, its pane, when it was asked for and when the prompt went. */
  cli?: AgentCli; pane?: string; since?: number; at?: number
  /** The terminal was open already, so nothing is being opened for it. */
  found?: boolean
  /** What the card can offer to fix it. */
  reason?: OpenFailure
}
export type OpenFailure = 'missing' | 'folder' | 'denied' | 'long' | 'signin' | 'unknown'

/** Lines that say nothing about the work: tips, an empty input line, rules and the mode line. */
const NOISE = /^[^\p{L}\p{N}]*tip:|^\s*[>❯]+\s*$|^\s*[-=_*─━═]{3,}\s*$|^[^\p{L}\p{N}]*(auto mode|accept edits|bypass permissions|plan mode) on\b/iu
/** The last lines worth showing. Only for the eye: what the pane is waiting for is read from the whole output. */
export const previewLines = (output: string) => output.split('\n').filter(line => line.trim() && !NOISE.test(line)).slice(-3).join('\n')

/** What a waiting pane asks. Without a choice it could not be read for certain, or it is a secret. */
export type PaneQuestion = { kind: 'password' | 'question'; text: string; choice: Choice | null }
export function paneQuestion(id: string): PaneQuestion | null {
  const output = readTerminalOutput(id, 40), rows = readTerminalScreen(id)
  const choice = readChoice(rows)
  const kind = choice && asksSecret(choice) ? 'password' : waitingFor(output) ?? (choice && 'question')
  // From the rows as they stand: after a change of width the joined output mixes in pieces of the old lines.
  return kind && { kind, text: kind === 'question' && !choice ? questionText(cleanOutput(rows.join('\n')) || output) : previewLines(output), choice }
}
/** From the line with the last question mark; in a narrow pane that line can be the end of a sentence: "Trust this / folder?". */
function asksFrom(lines: string[]): string[] | undefined {
  const at = lines.map(line => line.includes('?')).lastIndexOf(true)
  return at < 0 ? undefined : at && /^\s*\p{Ll}/u.test(lines[at]!) ? [`${lines[at - 1]!.trimEnd()} ${lines[at]!.trim()}`, ...lines.slice(at + 1)] : lines.slice(at)
}
/** From the question on, without the keys under it: those work only in the terminal. */
function questionText(output: string): string {
  const lines = output.split('\n').filter(line => line.trim() && !NOISE.test(line)).slice(-24)
  while (lines.length > 1 && /^\s*((enter|esc|ctrl\+c|\^c)\b|continue\s*·)/i.test(lines.at(-1)!)) lines.pop()
  return asksFrom(lines)?.join('\n') ?? lines.slice(-3).join('\n')
}

/** The one place that decides who answers a waiting pane and where. Today that is always the person, here if the
 *  question was read for certain, else in the terminal. A mode that answers by itself would be a third result. */
export const answerIn = (question: PaneQuestion): 'chat' | 'terminal' =>
  question.kind === 'question' && question.choice ? 'chat' : 'terminal'

/** The question in one line, for the bell and the panel. */
export const questionLine = (question: PaneQuestion) => question.kind === 'password' ? 'It wants a password or a code'
  : question.choice?.parts.filter(part => !part.code).at(-1)?.text.trim() || asksFrom(question.text.split('\n'))?.[0]!.trim()
    || question.text.trimEnd().split('\n').at(-1)!.trim() || 'Needs you'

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

/** Reads the `to: <terminal>` line of a ghost-prompt block, or `open: <agent>` when no terminal was open. */
export function parsePrompt(block: string): { to: string; prompt: string; open?: AgentCli } {
  const open = /^\s*open:[ \t]*(claude|codex|antigravity)[ \t]*\n/i.exec(block)
  if (open) return { to: '', open: open[1]!.toLowerCase() as AgentCli, prompt: block.slice(open[0].length).trim() }
  const match = /^\s*to:[ \t]*(.+)\n/i.exec(block)
  return { to: match?.[1]?.trim() ?? '', prompt: (match ? block.slice(match[0].length) : block).trim() }
}

const states = new Map<string, AgentState>()
/** A card on its way to an agent, with nothing sent yet: Cancel still takes it back. */
const UNSENT: ReadonlySet<AgentState['phase']> = new Set(['opening', 'waiting', 'asking'])
const stops = new Set<string>()
const watchers = new Set<() => void>()
const put = (key: string, state: AgentState) => { states.set(key, state); for (const watcher of watchers) watcher() }
/** Which prompts were delivered survives a restart, so a sent card never offers Send as if new. */
const SENT_KEY = 'ghost-terminal-sent'
const SENT: AgentState = { phase: 'sent', detail: '' }
function sentKeys(): string[] {
  try { return JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]') as string[] } catch { return [] }
}
/** Which agent it went to and when, for a prompt that opened its own. */
const SENT_TO_KEY = 'ghost-terminal-sent-to'
function sentTo(): Record<string, [AgentCli, number]> {
  try { return JSON.parse(localStorage.getItem(SENT_TO_KEY) ?? '{}') as Record<string, [AgentCli, number]> } catch { return {} }
}
function rememberSent(key: string, to?: [AgentCli, number]): void {
  try {
    if (to) localStorage.setItem(SENT_TO_KEY, JSON.stringify(Object.fromEntries([...Object.entries(sentTo()).filter(([item]) => item !== key), [key, to]].slice(-500))))
    localStorage.setItem(SENT_KEY, JSON.stringify([...sentKeys().filter(item => item !== key), key].slice(-500)))
  } catch { /* known for this run only */ }
}
/** The same object each time while nothing changed: React reads it as a snapshot. */
const kept = new Map<string, AgentState>()
export function agentState(key: string): AgentState | undefined {
  const state = states.get(key) ?? kept.get(key)
  if (state || !sentKeys().includes(key)) return state
  const to = sentTo()[key]
  kept.set(key, to ? { ...SENT, cli: to[0], at: to[1] } : SENT)
  return kept.get(key)
}
/** What the person changed on a card, the prompt or what runs it: kept when the chat is left or the app closes. */
export type CardEdit = { prompt?: string; choice?: RunChoice; /** The agent the prompt was written for, where nothing else tells it. */ agent?: AgentCli }
const EDITS_KEY = 'ghost-terminal-edits'
function cardEdits(): Record<string, CardEdit> {
  try { return JSON.parse(localStorage.getItem(EDITS_KEY) ?? '{}') as Record<string, CardEdit> } catch { return {} }
}
export const cardEdit = (key: string): CardEdit => cardEdits()[key] ?? {}
export function keepCardEdit(key: string, change: CardEdit): void {
  const all = cardEdits(), next = { ...all[key], ...change }
  try { localStorage.setItem(EDITS_KEY, JSON.stringify(Object.fromEntries([...Object.entries(all).filter(([item]) => item !== key), [key, next]].slice(-200)))) } catch { /* known for this run only */ }
}
/** The card as it was before anything was pressed; the terminal that opened for it is still used next time. */
export function resetPrompt(key: string): void {
  put(key, { phase: 'ready', detail: '', pane: states.get(key)?.pane })
}
export function watchAgents(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => { watchers.delete(watcher) }
}
export function stopPrompt(key: string): void {
  stops.add(key)
  // Not sent yet: the card is back as it was at once, whatever the wait is on.
  if (UNSENT.has(states.get(key)?.phase ?? 'ready')) resetPrompt(key)
}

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

/** `closed`: the agent left before it was seen to finish. */
type Report = (label: string, output: string, prompt: string, closed?: boolean) => void

/** Pastes, presses Enter, then watches until the agent goes quiet. `report` gets what the pane shows then.
 *  `report` also hears when the agent closed first. `only`: this pane and no other, and no Enter until its input box holds the prompt; Cancel counts until then. */
export async function runPrompt(key: string, to: string, prompt: string, projectId: string | undefined,
  report: Report, timing = { poll: 500, quiet: 6000, limit: 20 * 60_000 }, only?: { id: string; cli: AgentCli; since: number; found?: boolean; sent: () => void }): Promise<void> {
  const current = states.get(key)?.phase
  if (current === 'working' || current === 'password' || current === 'question' || (!only && UNSENT.has(current ?? 'ready'))) return
  let about: Partial<AgentState> = only ? { cli: only.cli, pane: only.id, since: only.since, found: only.found } : {}
  const set = (item: string, state: AgentState) => put(item, { ...state, ...about })
  const exact = only && paneById(only.id)
  const found = !only ? findTerminal(to, projectId) : exact && { id: only.id, pane: exact }
  if (!found) return set(key, { phase: 'error', detail: `No open terminal ${to ? `named ${to} ` : ''}in this project.` })
  const { id, pane } = found
  // The agent has left and its terminal is a shell again: Enter would run the prompt as a command.
  const meant = only ? undefined : meantFor(key, found.id, pane.label)
  if (meant && atShell(readTerminalOutput(id, 40))) return set(key, { phase: 'error', detail: `${pane.label} no longer runs ${agentName(meant)}. Nothing was sent.` })
  // Enter would answer whatever the pane is asking, so nothing is sent while it asks.
  if (waitingFor(readTerminalOutput(id, 12))) return set(key, { phase: 'error', detail: `${pane.label} is waiting for your answer. Answer it first.` })
  if (stillStarting(readTerminalOutput(id, 12))) return set(key, { phase: 'error', detail: `${pane.label} is still starting with its last prompt. Try again in a moment.` })
  if (hasHiddenSecret(prompt)) return set(key, { phase: 'error', detail: HIDDEN_SECRET_REFUSAL })
  const bracketed = pane.terminal()?.modes.bracketedPasteMode ?? false
  const typed = pasteData(prompt, bracketed)
  // Codex loses a long line that comes key by key: an agent always gets one paste.
  const data = typed && only && bracketed && !typed.startsWith('\x1b') ? `\x1b[200~${typed}\x1b[201~` : typed
  const rows = readTerminalScreen(id).filter(row => row.trim())
  const empty = only && (EMPTY_BOX.test(rows.slice(-4).join('\n')) || hinted(rows))
  if (typed === null || data === null) return set(key, { phase: 'error', ...unsendable(prompt) })
  const sent = typed.replace('\x1b[200~', '').replace('\x1b[201~', '').replace(/\r/g, '\n')
  if (!only) stops.delete(key)
  set(key, { phase: only ? 'opening' : 'working', detail: pane.label })
  try {
    // Left there by a try whose Enter never came: pasting again would send it twice.
    if (!only || !holdsPrompt(readTerminalScreen(id), sent)) await pane.send(data)
    await pause(timing.poll)
    // A long paste takes a moment to show; whatever is there instead of the prompt must not get this Enter.
    for (let tries = 0; only && !stops.has(key) && !holdsPrompt(readTerminalScreen(id), sent, empty); tries++) {
      if (tries === 10) return set(key, { phase: 'error', detail: `${pane.label} did not show the prompt in its input box, so Enter was not pressed. Check the terminal before sending again.` })
      await pause(timing.poll)
    }
    // A question that came up in the meantime would take this Enter as its answer.
    if (hasBox(readTerminalOutput(id, 12))) return set(key, { phase: 'error', detail: `${pane.label} asked a question before the prompt was sent. Answer it, then send again.` })
    if (only && stops.delete(key)) return resetPrompt(key)
    await pane.send('\r')
    if (only) { about = { ...about, at: Date.now() }; only.sent() }
    rememberSent(key, only && [only.cli, about.at!])
    set(key, { phase: 'working', detail: pane.label })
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
    if (busyTerminals().has(id) || /esc to interrupt/i.test(output) || atWork(output) || Date.now() - changed < timing.quiet) continue
    // Back at the shell: it was closed at work, or before its answer was seen. For a shell's own command that is the end.
    if ((only || meant) && atShell(output)) {
      set(key, { phase: 'stopped', detail: `${pane.label} was closed before it was seen to finish.` })
      return report(pane.label, output, prompt, true)
    }
    set(key, { phase: 'done', detail: `${pane.label}\n${last}` })
    return report(pane.label, output, prompt)
  }
  set(key, { phase: 'error', detail: `${pane.label} is still working after 20 minutes.` })
}

/** What each agent draws at the bottom while it waits for input. Only a screen read for certain counts.
 *  Claude: checked against Claude Code 2.1.358 on Windows. Codex: matches the real 0.180.0 on Linux, and on
 *  Windows in the app, wide and narrow. shortcut: Antigravity's is unknown, so it is never called ready; add it once seen. */
const READY: Record<AgentCli, RegExp | null> = {
  claude: /\? for shortcuts|shift\+tab to cycle|\b(manual mode|auto mode|accept edits|bypass permissions|plan mode) on\b/i,
  codex: /\? for shortcuts|\d+% context left|⏎ send|^\s*› Ask Codex to do anything/im,
  antigravity: null,
}
const lastRow = (rows: string[], is: RegExp) => rows.map(row => is.test(row)).lastIndexOf(true)
/** Claude's mode line where a narrow pane cuts it off: "⏵⏵ auto". */
const CUT_MODE = /^\s*(⏵⏵|⏸)\s*(manual|auto|accept|bypass|plan)\b/m
/** Codex's hint in its empty box, whole or cut off at the edge of a narrow pane, where its footer takes up to four rows.
 *  shortcut: under 12 columns too little of it is left, so Codex is not called ready there; wait for a wider pane. */
function hinted(rows: string[]): boolean {
  const at = lastRow(rows, /^\s*›/), hint = rows[at]?.replace(/^\s*›\s*/, '').trim() ?? ''
  return hint.length >= 'Ask Codex'.length && 'Ask Codex to do anything'.startsWith(hint) && rows.length - at <= 6
}
/** The agent's line right above its input box says it is at work. "esc to interrupt" is cut off in a narrow pane; then
 *  Codex's "• Working (8s • e…" ends in the mark of the cut, and Claude's "✽ Reticulating…" has its dots, wrapped or not. */
function showsWork(lines: string[]): boolean {
  if (/esc to interrupt/i.test(lines.slice(-8).join('\n'))) return true
  const above = lines.slice(0, Math.max(0, lastRow(lines, /^\s*[›❯]/)))
  const status = above.slice(lastRow(above, /^\s*[◦•●·✢✳✶✻✽*](\s|$)/))
  if (/^\s*[◦•]/.test(status[0] ?? '')) return /\(\d+[hms]\b[^)]*$|…\s*$/.test(status[0]!)
  const said = status.join('').replace(/\s+/g, '')
  return /^[·✢✳✶✻✽*][^…]{1,80}…/.test(said) && !/^.\p{L}+for\d/u.test(said)
}
/** Codex 0.180.0 draws its input box first and only then asks to trust the folder or its hooks: up to 3.1 s later. */
const SETTLE = 6000
/** A list with a marked option, or its keys: Codex's boxes, which waitingFor does not know. */
const ASKS = /^\s*[›❯]\s*\d+\.\s|\benter (confirm|continue)\b/im
const NOT_FOUND = /is not recognized as (the name of a cmdlet|an internal or external command)|command not found|CommandNotFoundException/i

/** Whether a just-opened agent waits for input, asks something first, or never started. Null: not yet. */
export function agentReady(cli: AgentCli, output: string): 'ready' | 'question' | 'missing' | null {
  const lines = output.split('\n').filter(line => line.trim())
  if (NOT_FOUND.test(lines.slice(-6).join('\n'))) return 'missing'
  if (waitingFor(output) || ASKS.test(lines.slice(-8).join('\n'))) return 'question'
  // Back at a shell prompt means the agent is not (or no longer) running, whatever it drew before.
  if (!lines.length || !looksRunning(output)) return null
  if (showsWork(lines)) return null
  const foot = lines.slice(-4).join('\n')
  return READY[cli]?.test(foot) || (cli === 'claude' && CUT_MODE.test(foot)) || (cli === 'codex' && hinted(lines)) ? 'ready' : null
}

/** Codex shows these only while nothing is typed in its box; the first one has no room in a narrow pane. */
const EMPTY_BOX = /\? for shortcuts|› Ask Codex to do anything/i

/** Codex's footer in a conversation: the model and its folder, then a line or two of keys. A narrow pane puts the folder on
 *  a row of its own. `at`: its first row. */
function codexFooter(screen: string[]): { at: number; model: string } | undefined {
  const end = lastRow(screen, /\S/) + 1
  const at = lastRow(screen.slice(0, end), /^\s*(─{10}|$)/) + 1
  const model = end - at <= 5 ? /^(\S[^·]*) · (?:~|\/|[A-Za-z]:\\)/.exec(screen.slice(at, end).map(row => row.trim()).join(' '))?.[1] : undefined
  return model === undefined ? undefined : { at, model }
}

/** What stands in the agent's input box: the last thing between two rules, or, in Codex's box without rules, all from
 *  its last › on. Codex leaves the rules out in a Ghost Terminal on Windows. */
function boxText(screen: string[]): string | undefined {
  const [top, bottom] = screen.flatMap((row, at) => /^\s*─{10}/.test(row) ? [at] : []).slice(-2)
  if (top !== undefined && bottom !== undefined) return /^\s*[›❯>]\s([^]*)$/.exec(screen.slice(top + 1, bottom).join('\n'))?.[1]
  const rows = screen.slice(lastRow(screen, /^\s?›\s/), codexFooter(screen)?.at)
  return /^\s?›\s([^]*)$/.exec(rows.filter(row => row.trim()).join('\n'))?.[1]
}
/** Whether the agent's input box holds this prompt and nothing else. The hint under it is no proof: Codex takes it away
 *  once something is typed. A question replaces the box and a shell has none.
 *  `empty`: the box was seen empty right before the paste, so what scrolled out above it can only be the prompt too. */
export function holdsPrompt(screen: string[], prompt: string, empty = false): boolean {
  const draft = boxText(screen)
  if (draft === undefined) return false
  const words = (text: string) => text.replace(/\s+/g, '')
  if (words(draft) === words(prompt)) return true
  // Agents fold a long paste into one mark that says its size: Codex in characters, Claude in lines after the first.
  const codex = /^\[Pasted Content (\d+) chars\]$/.exec(draft.trim())
  if (codex) return Number(codex[1]) === [...prompt].length
  const claude = /^\[Pasted text #\d+(?: \+(\d+) lines)?\]$/.exec(draft.trim())
  if (claude) return Number(claude[1] ?? 0) === prompt.split('\n').length - 1
  // Codex's box has a limit: a longer prompt scrolls, shows its end and marks the first row with an arrow.
  const [first, ...rest] = draft.split('\n')
  const shown = /\s↑\s*$/.test(first!) && words([first!.replace(/↑\s*$/, ''), ...rest].join('\n'))
  return Boolean(empty && shown && words(prompt).endsWith(shown))
}

/** Why the terminal cannot take this text at all, said before anything opens. */
function unsendable(prompt: string): { detail: string; reason?: OpenFailure } {
  const length = prompt.trim().length
  if (length > PASTE_MAX) return { reason: 'long', detail: `This prompt has ${length.toLocaleString('en-US')} characters. The terminal takes up to ${PASTE_MAX.toLocaleString('en-US')} at once.` }
  return { detail: length ? 'This terminal cannot take several lines at once.' : 'This prompt is empty.' }
}

/** The agent's name in a sentence. */
export const agentName = (cli: AgentCli) => AGENT_CLI_LABELS[cli].replace(' Code', '')
/** Why the app cannot send to this agent by itself, or nothing. Never guessed: without its ready screen, no prompt goes. */
export const cannotOpen = (cli: AgentCli) => READY[cli] ? undefined : `Ghost Bot cannot yet tell when ${agentName(cli)} is ready for a prompt. Open it in Terminal and send from there.`

/** What Claude Code 2.1.358 and Codex 0.180.0 show to someone who is signed out. */
const SIGNED_OUT = /Select login method:|Not logged in · (?:Please )?run \/login|Sign in with ChatGPT to use Codex/i

const agentIn = (id: string) => shownAgent(id, readAgentPanes().find(pane => pane.terminal === id)?.agent)
/** The agent a prompt for this terminal was written for: the one there now, else the one it had. A terminal whose agent has
 *  closed is a shell again, and a prompt must never become a command in it. Undefined: it was a shell all along. */
export const meantFor = (key: string, id: string, label: string): AgentCli | undefined => agentIn(id)
  ?? readAgentPanes().find(pane => pane.terminal === id)?.agent ?? cardEdit(key).agent
  ?? (/^claude\b/i.test(label) ? 'claude' : /^codex\b/i.test(label) ? 'codex' : /^antigravity\b/i.test(label) ? 'antigravity' : undefined)
const runsAgent = (id: string) => { const output = readTerminalOutput(id, 40); return looksRunning(output) && !atShell(output) }
const isFor = (id: string, cli: AgentCli) => [cli, undefined].includes(agentIn(id))
/** What someone typed into the agent's box and has not sent; '' when it is empty, undefined while no box is seen. */
function draftIn(id: string): string | undefined {
  const text = boxText(readTypedScreen(id))?.trim()
  return text && /^(Ask Codex to do anything|Try "|Press up to edit)/.test(text) ? '' : text
}
const atWork = (output: string) => showsWork(output.split('\n').filter(line => line.trim())) || stillStarting(output)

const word = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
/** Whether this pane still runs what was chosen. It is known from how it was opened; a change made inside the agent since then
 *  shows in Codex's footer ("GPT-6.3 Astra high · ~/shop") and in Claude's "Set model to". In doubt it does not match. */
function runs(id: string, { cli, model, effort }: RunChoice): boolean {
  const opened = readAgentPanes().find(pane => pane.terminal === id)
  if ((opened?.model ?? '') !== (model ?? '') || (opened?.effort ?? '') !== (effort ?? '')) return false
  if (!model && !effort) return true
  if (cli !== 'codex') return !/\bset (model|effort level) to\b/i.test(readTerminalOutput(id, 2000, 200_000))
  const foot = codexFooter(readTerminalScreen(id))
  return foot !== undefined && word(foot.model) === word(`${model ?? ''}${effort ?? ''}`)
}

/** Conversations the agent itself no longer has. */
const lost = new Set<string>()
export const loseConversation = (sessionId: string): void => { lost.add(sessionId) }
/** The conversation an agent left when it closed in this terminal, when a prompt with this choice should go on with it. Codex
 *  says it on its way out, Claude's is recorded. Another model starts a new one: Codex 0.180.0 opens a conversation read-only
 *  ("open in another app") when it is resumed with another effort. */
export function continues(id: string, { cli, model, effort }: RunChoice): string | undefined {
  const output = readTerminalOutput(id, 200), pane = readAgentPanes().find(item => item.terminal === id)
  if (!atShell(output) || (pane && pane.agent !== cli)) return undefined
  if ((model || effort) && (model !== pane?.model || effort !== pane?.effort)) return undefined
  const sessionId = cli === 'codex' ? codexLeft(output) : pane?.sessionId
  return sessionId && !lost.has(sessionId) ? sessionId : undefined
}
/** Where the conversation of this terminal is now: Run may have gone on with it in another one. */
export function follow(id: string): string {
  const next = readAgentPanes().find(pane => pane.from === id && paneById(pane.terminal))
  return next ? follow(next.terminal) : id
}

/** Panes a card is on its way to, and panes whose answer a card still waits for: no other card may type there meanwhile. */
const claimed = new Map<string, string>(), watched = new Map<string, string>()

export type RunTarget = { id: string; label: string; state: 'idle' | 'working' | 'asking' | 'draft' | 'starting' }
/**
 * The terminal a prompt with this choice goes to; undefined means a new one. `named`: the terminal the bot asked for. It is used
 * whatever it is doing, as long as it runs what was chosen, since its conversation is why it was named. Any other terminal is
 * used only while it is free and empty.
 */
export function runTarget(projectId: string, choice: RunChoice, named?: string): RunTarget | undefined {
  const look = (id: string, label: string): RunTarget => {
    const output = readTerminalOutput(id, 40), ready = agentReady(choice.cli, output)
    // An open box comes first: Codex's menu for Ctrl+C stands there while it works.
    return { id, label, state: hasBox(output) ? 'asking' : atWork(output) || busyTerminals().has(id) || claimed.has(id) || watched.has(id) ? 'working'
      : ready === 'question' ? 'asking' : draftIn(id) ? 'draft' : ready === 'ready' ? 'idle' : 'starting' }
  }
  const here = projectTerminals(projectId)
  const at = named && follow(named), asked = at ? here.find(pane => pane.id === at) : undefined
  if (asked && isFor(asked.id, choice.cli) && ((!choice.model && !choice.effort) || runs(asked.id, choice)) && runsAgent(asked.id)) return look(asked.id, asked.label)
  if (asked && continues(asked.id, choice)) return undefined
  for (const pane of here) if (isFor(pane.id, choice.cli) && runsAgent(pane.id) && runs(pane.id, choice)) {
    const seen = look(pane.id, pane.label)
    if (seen.state === 'idle') return seen
  }
  return undefined
}

/** Opens an agent in a new terminal of the project; the pane's id, or why it could not. */
export type OpenedAgent = { id: string } | { error: string; reason?: OpenFailure }
/** `after`: the terminal whose agent has closed and whose conversation goes on in the new one. */
export type OpenAgent = (choice: RunChoice, after?: string) => Promise<OpenedAgent>
const opening = new Set<string>()

/**
 * The card's Run: finds the terminal for the choice or opens one, waits until the agent has waited for input for a while, then
 * sends once through runPrompt. While it works or asks something nothing is sent, however long that takes. Whatever stops it
 * sends nothing and says why; the card keeps its prompt, and Try again uses the terminal it opened before.
 */
export async function openAndSend(key: string, run: AgentCli | RunChoice, prompt: string, projectId: string, open: OpenAgent,
  report: Report, timing: { poll: number; settle: number; limit: number; run?: Parameters<typeof runPrompt>[5] } = { poll: 250, settle: SETTLE, limit: 60_000 }, named?: string): Promise<void> {
  const choice = typeof run === 'string' ? { cli: run } : run
  const { cli } = choice
  const before = states.get(key)
  if (before && (UNSENT.has(before.phase) || ['working', 'password', 'question'].includes(before.phase))) return
  const name = agentName(cli)
  const since = Date.now()
  let pane: string | undefined
  const fail = (why: { detail: string; reason?: OpenFailure }) => put(key, { phase: 'error', cli, pane, since, ...why })
  if (hasHiddenSecret(prompt)) return fail({ detail: HIDDEN_SECRET_REFUSAL })
  if (pasteData(prompt, true) === null) return fail(unsendable(prompt))
  const unknown = cannotOpen(cli)
  if (unknown) return fail({ detail: unknown, reason: 'unknown' })
  stops.delete(key)
  const own = before?.pane && isFor(before.pane, cli) && runs(before.pane, choice) && !claimed.has(before.pane) && runsAgent(before.pane) ? before.pane : undefined
  pane = own ?? runTarget(projectId, choice, named)?.id
  const found = pane !== undefined
  if (!pane && opening.has(projectId)) return fail({ detail: 'Another prompt is opening its agent in this project. Try again once it is open.' })
  put(key, { phase: 'opening', detail: '', cli, pane, since, found })
  try {
    if (!pane) {
      opening.add(projectId)
      const last = named && follow(named), after = last && continues(last, choice) ? last : undefined
      const opened = await (after ? open(choice, after) : open(choice)).catch((): OpenedAgent => ({ error: `${name} could not be opened.` })).finally(() => opening.delete(projectId))
      if (stops.delete(key)) return
      if ('error' in opened) return fail({ detail: opened.error, reason: opened.reason })
      pane = opened.id
      put(key, { phase: 'opening', detail: '', cli, pane, since })
    }
    const label = () => paneById(pane!)?.label ?? name
    const talk = () => readAgentPanes().find(item => item.terminal === pane)?.sessionId
    const startedOn = talk()
    let waited = Date.now(), attached = false, started = false
    let readySince: number | undefined, draftSince: number | undefined
    while (Date.now() - waited < timing.limit) {
      await pause(timing.poll)
      if (stops.delete(key)) return
      if (paneById(pane)) attached = true
      else if (attached) return fail({ detail: 'The terminal was closed. Nothing was sent.' })
      const output = readTerminalOutput(pane, 40)
      const state = agentReady(cli, output)
      if (state === 'missing') return fail({ detail: `${AGENT_CLI_LABELS[cli]} is not installed on this computer.`, reason: 'missing' })
      if (started && !looksRunning(output)) return fail({ detail: `${name} closed before the prompt was sent.` })
      if (SIGNED_OUT.test(output)) return fail({ detail: `${AGENT_CLI_LABELS[cli]} is not signed in.`, reason: 'signin' })
      const now = agentIn(pane)
      if (now && now !== cli) return fail({ detail: `${label()} now runs ${agentName(now)}. Nothing was sent.` })
      if (startedOn && talk() && talk() !== startedOn) return fail({ detail: `${label()} is in another conversation now. Nothing was sent.` })
      if (state) started = true
      // One card at a time in a terminal: the next one waits until the answer to the one before is in.
      const taken = [claimed.get(pane), watched.get(pane)].some(other => other && other !== key)
      const busyNow = taken || (attached && atWork(output))
      if (busyNow) started = true
      else if (!claimed.has(pane)) claimed.set(pane, key)
      const phase = hasBox(output) ? 'asking' : busyNow ? 'waiting' : state === 'question' ? 'asking' : 'opening'
      if (states.get(key)?.phase !== phase) put(key, { phase, detail: '', cli, pane, since, found })
      if (busyNow || state === 'question') waited = Date.now()
      const draft = busyNow || state === 'question' ? undefined : draftIn(pane)
      const held = Boolean(draft) && holdsPrompt(readTerminalScreen(pane), prompt.trim())
      draftSince = draft && !held ? draftSince ?? Date.now() : undefined
      if (draftSince !== undefined && Date.now() - draftSince >= timing.settle) return fail({ detail: `${label()} has text in its input box that was not sent. Send or clear it there, then try again. Nothing was sent.` })
      if (busyNow || draftSince !== undefined || (state !== 'ready' && !held)) { readySince = undefined; continue }
      readySince ??= Date.now()
      if (Date.now() - readySince < timing.settle) continue
      const target = pane
      // Once the prompt has gone, this card only watches; the next one gets its turn when the answer is in.
      return await runPrompt(key, '', prompt, projectId, report, timing.run, { id: target, cli, since, found, sent: () => { watched.set(target, key); claimed.delete(target) } })
    }
    fail({ detail: `${name} opened but was not ready after ${Math.round(timing.limit / 1000)} seconds.` })
  } finally {
    for (const map of [claimed, watched]) if (pane && map.get(pane) === key) map.delete(pane)
  }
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
