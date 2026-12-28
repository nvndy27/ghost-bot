/** What Ghost Chat may do with the Ghost Terminal panes: read their recent output and paste a command (never run it). */
import { maskSecrets } from '@ghost-bot/shared-types/tool-result'
import type { Terminal } from '@xterm/xterm'
import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import { hasBox, waitingFor } from './terminalQuestion.ts'

type Pane = { label: string; projectId?: string; agent?: boolean; terminal: () => Terminal | undefined; send: (data: string) => Promise<void> }
const panes = new Map<string, Pane>()
let lastUsed = ''

export function registerTerminal(id: string, pane: Pane): () => void {
  panes.set(id, pane)
  return () => { if (panes.get(id) === pane) panes.delete(id) }
}
export function markTerminalUsed(id: string): void { lastUsed = id }
export const usedTerminal = (): string | null => panes.has(lastUsed) ? lastUsed : null
/** The pane a chat means: by name within the bot's project, else the one used last there. */
export function findTerminal(label: string, projectId?: string): { id: string; pane: Pane } | undefined {
  const project = projectId ?? panes.get(lastUsed)?.projectId
  const here = [...panes].filter(([, pane]) => pane.projectId === project)
  const found = label ? here.find(([, pane]) => pane.label.toLowerCase() === label.toLowerCase())
    : here.find(([id]) => id === lastUsed) ?? here[0]
  return found && { id: found[0], pane: found[1] }
}
export function projectTerminals(projectId: string): { id: string; label: string; title: string }[] {
  return [...panes].filter(([, pane]) => pane.projectId === projectId).map(([id, pane]) => (
    { id, label: pane.label, title: titles.get(id) ?? '' }))
}
/** An agent started by hand in a shell, told by the bottom of its screen: Claude's mode line, or Codex's › input line with
 *  the model and folder under it. Only for what the pane looks like; nothing is sent to it on the strength of this.
 *  shortcut: not before that line is drawn, nor while a menu covers it; add agy when its screen is confirmed. */
export function runningAgent(id: string): 'claude' | 'codex' | undefined {
  const lines = readTerminalOutput(id, 80).split('\n').filter(line => line.trim())
  if (/shift\+tab to cycle|\b(auto mode|accept edits|bypass permissions|plan mode) on\b/i.test(lines.slice(-4).join('\n'))) return 'claude'
  const input = lines.map(line => /^\s*›/.test(line)).lastIndexOf(true)
  // The two lines right under the input: a shell prompt or other text there means Codex has left.
  return input >= 0 && lines.length - input <= 4 && /\S · (~|\/|[A-Za-z]:\\)/.test(lines[input + 1] ?? '') && looksRunning(lines.join('\n')) ? 'codex' : undefined
}
/** A shell's prompt with a command after it, from the first column on: what an agent itself writes is indented. */
const TYPED = /^(?:PS [^>]*>|[A-Za-z]:\\[^<>]*>|[\w.-]+@[\w.-]+[^$#]*[$#])\s*(\S+)/
const COMMANDS: Record<string, AgentCli> = { claude: 'claude', codex: 'codex', agy: 'antigravity' }
const agentCommandName = (command: string): AgentCli | undefined => COMMANDS[command.split(/[\\/]/).at(-1)!.toLowerCase().replace(/\.(cmd|exe|ps1)$/, '')]
/** The agent started by the last command typed in the shell. Known at once, before the agent draws anything of its own,
 *  and read from the normal screen, where the command stays while Codex draws on the other one. */
function typedAgent(id: string): AgentCli | undefined {
  const buffer = panes.get(id)?.terminal()?.buffer.normal as Terminal['buffer']['normal'] | undefined
  if (!buffer) return undefined
  for (let row = buffer.length - 1, last = Math.max(0, row - 400); row >= last; row--) {
    // A narrow pane puts the command, or half the prompt, on the next row: the rows of one line are read together.
    let text = buffer.getLine(row)?.translateToString(true) ?? ''
    while (row > 0 && buffer.getLine(row)?.isWrapped) text = (buffer.getLine(--row)?.translateToString(true) ?? '') + text
    const command = TYPED.exec(text)?.[1]
    if (command) return agentCommandName(command)
  }
  return undefined
}
/** The agent whose icon a pane gets: the one started last, else the one it is known to have, until a shell prompt is all that is left. */
export function shownAgent(id: string, known: AgentCli | undefined): AgentCli | undefined {
  const last = readTerminalOutput(id, 80).split('\n').filter(line => line.trim()).at(-1)
  // ❯ alone is also Claude's own input line.
  return last && !last.includes('❯') && atPrompt(last) ? undefined : typedAgent(id) ?? known ?? runningAgent(id)
}
/** The agent that runs in a pane now, whatever it was opened with. */
export const agentNow = (id: string): AgentCli | undefined => shownAgent(id, undefined)

/** A name the app gave: what it was opened as, and a number. */
const GIVEN = /^(Terminal|Claude Code|Claude|Codex|Antigravity)(?: (\d+))?$/
/** The one name of a terminal, everywhere: the one the person gave it, else what it works on, else the one the app gave. */
export const terminalName = (label: string, task: string | undefined): string => GIVEN.test(label) ? task || label : label
const AGENT_NAMES: Record<AgentCli, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' }
/** What a pane the app named after one agent is called once another runs in it; undefined when its name stays. */
export function takenOverName(label: string, agent: AgentCli | undefined, taken: readonly string[]): string | undefined {
  const given = GIVEN.exec(label)
  if (!agent || !given || given[1] === 'Terminal' || AGENT_NAMES[agent].startsWith(given[1]!)) return undefined
  let number = Number(given[2] ?? 1)
  while (taken.includes(`${AGENT_NAMES[agent]} ${number}`)) number++
  return `${AGENT_NAMES[agent]} ${number}`
}
/** What an agent draws around its work: the mode line, the input line, tips and timers. */
const CHROME = /auto mode on|shift\+tab|esc to interrupt|for shortcuts|bypass permissions|accept edits|plan mode on|esc to cancel|^PS [^>]*>$|^[>❯⏵▶]|^[⎿└]?\s*tip:/i
const TIMER = /^\S\s.*(…\s*\(\d|\bfor \d+m?\s*\d*s\b)/
/** The line that says what is going on: an agent's last message if it marks them, else the last real line. */
export function lastActivity(output: string): string {
  const lines = output.split('\n').map(line => line.trim()).filter(line => line && !CHROME.test(line) && !TIMER.test(line))
  return ([...lines].reverse().find(line => /^[●•⏺]\s/.test(line)) ?? lines.at(-1) ?? '').replace(/^[●•⏺⎿└]\s*/, '')
}
export const paneById = (id: string) => panes.get(id)
export function listTerminals(): { id: string; label: string }[] {
  return [...panes].map(([id, pane]) => ({ id, label: pane.label }))
}

/** A row as far as the pane is wide: on the other screen, where Codex draws, xterm keeps what stood past the edge of a pane
 *  that got narrower. Nobody sees that, and it is not the agent's text. */
const rowText = (terminal: Pick<Terminal, 'buffer' | 'cols'>, row: number) => terminal.buffer.active.getLine(row)?.translateToString(true, 0, terminal.cols) ?? ''

export function readTerminalOutput(id: string, maxLines = 200, maxChars = 12_000): string {
  const terminal = panes.get(id)?.terminal()
  const buffer = terminal?.buffer.active
  if (!buffer) return ''
  const lines: string[] = []
  // Counted from the last written row: the empty rest of the screen is not output.
  let end = buffer.length
  while (end > 0 && !rowText(terminal, end - 1).trim()) end--
  for (let row = Math.max(0, end - maxLines); row < end; row++) {
    const line = buffer.getLine(row)
    if (!line) continue
    const text = rowText(terminal, row)
    if (line.isWrapped && lines.length) lines[lines.length - 1] += text
    else lines.push(text)
  }
  return cleanOutput(lines.join('\n')).slice(-maxChars)
}

/** The rows on the pane's screen as they are, however far the person scrolled up. */
export function readTerminalScreen(id: string): string[] {
  const terminal = panes.get(id)?.terminal()
  const buffer = terminal?.buffer.active
  return buffer ? Array.from({ length: terminal!.rows }, (_, row) => rowText(terminal!, buffer.baseY + row)) : []
}

/** The same rows without what is drawn dim: an agent's own hint or suggestion in its input box, not text someone typed. */
export function readTypedScreen(id: string): string[] {
  const terminal = panes.get(id)?.terminal()
  const buffer = terminal?.buffer.active
  return readTerminalScreen(id).map((row, at) => {
    const line = buffer?.getLine(buffer.baseY + at) as Partial<ReturnType<Terminal['buffer']['active']['getLine']> & object> | undefined
    if (!line?.getCell) return row
    let text = ''
    for (let x = 0, end = Math.min(line.length!, terminal!.cols); x < end; x++) {
      const cell = line.getCell(x)
      if (cell?.getWidth()) text += cell.isDim() ? ' ' : cell.getChars() || ' '
    }
    return text.trimEnd()
  })
}

/** Drops what only means something on screen: prompt icons from patched fonts, frames and rules. */
export function cleanOutput(text: string): string {
  return text.replace(/^[ \t]*[\ue000-\uf8ff\u{f0000}-\u{10fffd}][ \t]*/gmu, '').replace(/[\u2500-\u259f\ue000-\uf8ff\u{f0000}-\u{10fffd}]+/gu, '').replace(/_{6,}/g, '').replace(/[ \t]+$/gm, '').replace(/^ (?! )/gm, '').replace(/\n{3,}/g, '\n\n').trim()
}

/** The conversation Codex says how to go on with when it closes. */
export function codexLeft(output: string): string | undefined {
  return [...output.matchAll(/^\s*codex resume ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\s*$/gm)].at(-1)?.[1]
}

/** Codex 0.180.0 opens this menu on Ctrl+C and leaves it as it is when the work ends: a bot took its title for the state. */
const EXIT_MENU = /^\s*Task is still running\s*\n\s*Choose what[^]*$/m
const forBot = (output: string) => maskSecrets(hasBox(output) ? output.replace(EXIT_MENU,
  '\n[Codex asks the user whether to stop the task, leave it running or exit. This menu does not say whether the task has ended.]') : output)

/** The longest text a terminal is given at once. */
export const PASTE_MAX = 1900
/** Bytes to paste so that nothing runs until the user presses Enter; null when that cannot be guaranteed. */
export function pasteData(command: string, bracketed: boolean): string | null {
  // Control characters are dropped so the text cannot press Enter or close the paste bracket itself.
  // eslint-disable-next-line no-control-regex
  const clean = command.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').replace(/\n+$/, '')
  if (!clean || clean.length > PASTE_MAX) return null
  // One line is typed as it is: there is nothing to bracket.
  if (bracketed && clean.includes('\n')) return `\x1b[200~${clean.replace(/\n/g, '\r')}\x1b[201~`
  return clean.includes('\n') ? null : clean.replace(/\t/g, ' ')
}

export type PasteCandidate = { id: string; label: string; agent: boolean; busy: boolean; idlePrompt: boolean }
/** Where a shell command goes by default: an idle shell (the one used last first), then any shell, then anything. */
export function pickPasteTarget(candidates: readonly PasteCandidate[], used: string): string | undefined {
  const rank = (pane: PasteCandidate) => (pane.agent ? 4 : 0) + (pane.busy ? 2 : 0) + (pane.idlePrompt ? 0 : 1)
  return [...candidates].sort((a, b) => rank(a) - rank(b) || Number(b.id === used) - Number(a.id === used))[0]?.id
}
/** The panes a command can be pasted into, the default first. */
export function pasteTargets(): { id: string; label: string }[] {
  const candidates = [...panes].map(([id, pane]) => ({
    id, label: pane.label, agent: Boolean(pane.agent) || runningAgent(id) !== undefined, busy: busy.has(id),
    idlePrompt: !looksRunning(readTerminalOutput(id, 12)),
  }))
  const first = pickPasteTarget(candidates, lastUsed)
  return [...candidates].sort((a, b) => Number(b.id === first) - Number(a.id === first)).map(({ id, label }) => ({ id, label }))
}

/** Pastes into the chosen pane, else the default one. Returns the line to show the user. */
export async function pasteIntoTerminal(command: string, chosenId?: string): Promise<string> {
  const target = chosenId && panes.has(chosenId) ? chosenId : pasteTargets()[0]?.id
  const [id, pane] = target ? [target, panes.get(target)] : []
  const terminal = pane?.terminal()
  if (!id || !pane || !terminal) return 'No open terminal. Open one in Terminal first.'
  if (waitingFor(readTerminalOutput(id, 12))) return `${pane.label} is waiting for your answer. Answer it first.`
  if (hasHiddenSecret(command)) return HIDDEN_SECRET_REFUSAL
  const data = pasteData(command, terminal.modes.bracketedPasteMode)
  if (data === null) return 'This command is too long or has several lines. Copy it instead.'
  try { await pane.send(data) } catch { return `${pane.label} did not accept the text.` }
  return `Pasted into ${pane.label}. Press Enter there to run it.`
}

/** Runs a command the app itself built in a terminal that was just opened, once its pane has attached. */
export async function runInNewTerminal(id: string, command: string): Promise<boolean> {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const pane = panes.get(id)
      // Typing before the shell draws its prompt prints the command twice; after 6s send it anyway.
      if (pane && (readTerminalOutput(id) || attempt >= 60)) {
        await new Promise(done => setTimeout(done, 250))
        await pane.send(command + '\r')
        return true
      }
    } catch { /* not attached yet */ }
    await new Promise(done => setTimeout(done, 100))
  }
  return false
}

/** Which panes are working: output that keeps coming for a while, not the echo of typing or a single redraw. */
type Activity = { since: number; last: number; typed: number; timer?: ReturnType<typeof setTimeout> }
const activity = new Map<string, Activity>()
const watchers = new Set<() => void>()
let busy: ReadonlySet<string> = new Set()
const setBusy = (id: string, on: boolean) => {
  if (on && asked.has(id)) worked.add(id)
  if (busy.has(id) === on) return
  const next = new Set(busy)
  if (on) next.add(id); else next.delete(id)
  busy = next
  for (const watcher of watchers) watcher()
}
/** A newly opened agent draws for a while too; only work that follows the person's Enter counts as done. */
const asked = new Set<string>()
const worked = new Set<string>()
/** Panes where the last key was Enter: a command was sent and nothing has been typed since. */
const entered = new Set<string>()
/** How this shell's prompt ends, learned before the first command: some end in > or λ, and so do some programs' lines. */
const promptEnd = new Map<string, string>()
const touched = new Set<string>()
export const noteEnter = (id: string) => { asked.add(id); noteCommand(id) }
/** A command went to this shell, by hand or from the app. Looked at again once it has had time to end. */
export function noteCommand(id: string): void {
  entered.add(id)
  touched.add(id)
  setTimeout(() => { settled++; for (const watcher of watchers) watcher() }, 1200)
}
/** A shell command that prints nothing, or stopped half-way through a line, is still at work. */
export function commandRunning(id: string): boolean {
  const terminal = panes.get(id)?.terminal()
  const buffer = entered.has(id) ? terminal?.buffer.active : undefined
  if (!buffer) return false
  const cursor = buffer.baseY + buffer.cursorY
  let last = cursor
  while (last > 0 && !rowText(terminal!, last).trim()) last--
  const line = rowText(terminal!, last).trim()
  if (!line) return false
  // A prompt is written on the line the cursor stays on.
  if (last < cursor) return true
  const end = promptEnd.get(id)
  return end !== undefined && !atPrompt(line) && !line.endsWith(end)
}
/** At work, as every count and dot says it. An agent's output tells; only for a shell does the cursor off a prompt mean a command. */
export const isWorking = (id: string, agent: AgentCli | undefined): boolean => busy.has(id) || (!agent && commandRunning(id))
export const hasWorked = (id: string) => worked.has(id)
export function noteInput(id: string, now = Date.now()): void {
  const state = activity.get(id) ?? { since: 0, last: 0, typed: 0 }
  activity.set(id, { ...state, typed: now })
  entered.delete(id)
  if (touched.has(id)) return
  // The first key goes to a waiting prompt: what the last line ends with now is what it will end with again.
  touched.add(id)
  const end = readTerminalOutput(id, 5).split('\n').filter(line => line.trim()).at(-1)?.trim().at(-1)
  if (end) promptEnd.set(id, end)
}
/** The redraw after a resize is not work: ignore output a little longer than after typing. */
export function noteResize(id: string, now = Date.now()): void {
  const state = activity.get(id) ?? { since: 0, last: 0, typed: 0 }
  activity.set(id, { ...state, typed: now + 500 })
}
export function noteOutput(id: string, now = Date.now()): void {
  const state = activity.get(id) ?? { since: 0, last: 0, typed: 0 }
  activity.set(id, state)
  if (now - state.typed < 300) return
  if (now - state.last > 1500) state.since = now
  state.last = now
  if (now - state.since >= 700) setBusy(id, true)
  clearTimeout(state.timer)
  state.timer = setTimeout(() => {
    setBusy(id, false)
    // A short burst never counts as work, yet it can be a question: let watchers look once it is quiet.
    settled++
    for (const watcher of watchers) watcher()
  }, 2000)
}
export const busyTerminals = () => busy
let settled = 0
export const settledOutput = () => settled
/** What an agent says it is working on: the title it sets on its terminal, without spinner marks. */
let titles: ReadonlyMap<string, string> = new Map()
export const paneTitles = () => titles
/** What was set, kept because the projects can be read after it. */
const raws = new Map<string, string>()
let folders: ReadonlySet<string> = new Set()
const known = (title: string) => folders.has(title.toLowerCase()) ? '' : title
/** The folders of the projects, by name or path. Codex titles its terminal with the folder until it has a task. */
export function noteFolders(names: Iterable<string>): void {
  const next = new Set([...names].flatMap(name => name.split(/[\\/]/).filter(Boolean).at(-1)?.toLowerCase() ?? []))
  if (next.size === folders.size && [...next].every(name => folders.has(name))) return
  folders = next
  titles = new Map([...raws].map(([id, title]) => [id, known(title)]))
  for (const watcher of watchers) watcher()
}
export function noteTitle(id: string, raw: string): void {
  const title = raw.replace(/^[^\p{L}\p{N}]+/u, '').trim()
  // A path or a program's own name says nothing about the task.
  const next = !title || /^\s*([a-z]:|~|\/)|\\/i.test(raw) || /\.exe$|^(claude( code)?|codex|agy|antigravity)$/i.test(title) ? '' : title.slice(0, 120)
  if (raws.get(id) === next) return
  raws.set(id, next)
  if ((titles.get(id) ?? '') === known(next)) return
  titles = new Map(titles).set(id, known(next))
  for (const watcher of watchers) watcher()
}
/** A line that can only be a shell waiting for a command. A bare > (node, Python) or a % (a download) is not one. */
// shortcut: bash, PowerShell, cmd and fish as they come, and ❯; other prompt styles get an extra question.
const atPrompt = (line: string) => /[$#❯]\s*$|^PS .*>\s*$|^[A-Za-z]:\\[^<>]*>\s*$|^[\w.-]+@[\w.-]+ .*>\s*$/.test(line)
/** A shell is idle when its last line is a prompt. */
export const looksRunning = (output: string) => {
  const last = output.split('\n').filter(line => line.trim()).at(-1)
  return last !== undefined && !atPrompt(last)
}
/** Whether a pane shows a shell that takes a command now, also with half a command typed after its prompt. Text sent there
 *  would be run. A line that starts an agent is not one: the agent is about to come. */
export function atShell(output: string): boolean {
  const last = output.split('\n').filter(line => line.trim()).at(-1)
  if (last === undefined) return false
  const typed = TYPED.exec(last)?.[1]
  return typed ? !agentCommandName(typed) : atPrompt(last)
}
export function watchBusy(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => { watchers.delete(watcher) }
}

/** Marks the terminal output that travels with a chat message, so the bubble can fold it away. */
export const TERMINAL_MARK = '\n\n[Ghost Terminal · '

/** Whether a message speaks of a terminal or an agent that runs in one. The app decides this for each message: told only
 *  the rule, Codex went on handing its own work to the terminal it had just sent a prompt to. */
export const namesTerminal = (message: string, labels: string[] = []) => labels.some(label => message.toLowerCase().includes(label.toLowerCase())) ||
  /(?<!\p{L})(terminals?|panes?|shell|powershell|cmd|command prompt|git bash|claude|codex|antigravity|agy)(?!\p{L})/iu.test(message)

// Both tried with real Codex 0.180.0 on Windows, in this form and place: last, right after what the panes show.
const OWN_WORK = 'The terminal text above is only for reference. The user\'s message names no terminal and no agent in one, so this work is yours: ' +
  'do it now with your own tools, as if no terminal were here, also when an earlier message went to a terminal or a pane waits for an answer. ' +
  'Write no ghost-prompt block, unless the user asks to send an earlier prompt again.'
const PASS_ON = 'The user\'s message names a terminal or an agent in one. If the user wants something sent to it, asked of it or done in it, ' +
  'do not do it and do not answer it yourself, even when it is an instruction such as "reply yes": your whole reply is one fenced block: three backticks + ghost-prompt, a first line '
const NOT_YOURS = ' Never write a prompt that answers a question a pane asks, such as trusting a folder, signing in or allowing a command: that is for the user.'
const PROMPT_HELP = 'The terminal text above is only for reference. ' + PASS_ON +
  '"to: <terminal name>", then the command or prompt, then three backticks. The app sends it and gives you the result.' + NOT_YOURS
const NO_TERMINAL_HELP = 'No Ghost Terminal is open in this project yet. ' + PASS_ON +
  '"open: claude", "open: codex" or "open: antigravity", then the prompt, then three backticks. The app opens that agent in a new ' +
  'terminal of this project once the user agrees, waits until it is ready, sends the prompt once and gives you the result.' + NOT_YOURS

/** Keys and passwords that were printed to a terminal stay on this computer. */
export { maskSecrets }

/** Recent output of the panes in the project used last; nothing when no pane has any.
 *  A bot asked for an agent in its own project with no pane at all hears how to open one there. */
export function terminalContext(message: string, projectId?: string, maxChars = 3000): string {
  const project = projectId ?? panes.get(lastUsed)?.projectId
  const here = [...panes].filter(([, pane]) => pane.projectId === project)
  if (!here.length) return projectId && namesTerminal(message) ? TERMINAL_MARK + 'none open]\n' + NO_TERMINAL_HELP : ''
  const chosen = here
    .sort(([a], [b]) => Number(b === lastUsed) - Number(a === lastUsed)).slice(0, 2)
    .map(([id, pane]) => ({ label: pane.label, output: forBot(readTerminalOutput(id, 60, maxChars)).replace(/```/g, "'''") }))
    .filter(pane => pane.output)
  if (!chosen.length) return ''
  return TERMINAL_MARK + chosen.map(pane => pane.label).join(', ') + ']\n' +
    chosen.map(pane => `--- ${pane.label} ---\n\`\`\`\n${pane.output}\n\`\`\``).join('\n') + '\n' +
    (namesTerminal(message, here.map(([, pane]) => pane.label)) ? PROMPT_HELP : OWN_WORK)
}
/** The message that hands a finished terminal back to the bot; none while Terminal is off.
 *  `closed`: the agent left before it was seen to finish, so there may be no answer. */
export function terminalReport(label: string, output: string, prompt: string, closed = false): string | null {
  if (!chatSeesTerminal()) return null
  const seen = forBot(output).slice(-6000).replace(/```/g, "'''")
  // Without the prompt a result that came after the next message was taken for that one's, and an edited prompt for a mistake.
  const asked = maskSecrets(prompt.length > 600 ? prompt.slice(0, 600) + ' …' : prompt).split('\n').map(line => '> ' + line).join('\n')
  return 'Automatic message from Ghost Bot: ' + label + (closed ? ' was closed before the app saw it finish this prompt' : ' finished this prompt') + ', as the user sent it:\n' + asked +
    (closed ? '\nDo not take it for done: say what can be seen, and that the rest is not known.' : '\nCheck its result and tell me.') +
    ' An earlier or later prompt has a result of its own.' + TERMINAL_MARK + label + ']\n--- ' + label + ' ---\n```\n' + seen + '\n```'
}
// M9: a hidden secret is a placeholder, never something to type into a shell.
export const hasHiddenSecret = (text: string) => /\[(REDACTED|hidden( private key)?)\]/.test(text)
export const HIDDEN_SECRET_REFUSAL = 'Not run: a secret in this command was hidden. Type it in the terminal yourself.'
export const chatSeesTerminal = () => localStorage.getItem('ghost-chat-terminal') === 'on'
export const setChatSeesTerminal = (on: boolean) => localStorage.setItem('ghost-chat-terminal', on ? 'on' : 'off')
