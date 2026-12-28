/** Reads what a terminal pane is waiting for from the text on its screen. Checked against Claude Code 2.1.357. */

const SECRET = /(password|passphrase|mật khẩu|verification code|one-time code|\botp\b|\btoken\b)[^\n]{0,40}[:?]\s*$/i

/** What the last lines are waiting for. */
export function waitingFor(output: string): 'password' | 'question' | null {
  const lines = output.split('\n').filter(line => line.trim())
  // Back at the shell: a question above is an old one. Not ❯, which an agent draws too.
  if (/^PS .*>\s*$|^[A-Za-z]:\\[^<>]*>\s*$|^[\w.-]+@[\w.-]+\S*.*[$#>]\s*$|^\$\s*$/.test(lines.at(-1) ?? '')) return null
  if (SECRET.test(lines.slice(-2).join('\n'))) return 'password'
  return hasBox(output) || /\(y\/n\)|\[y\/n\]|\(yes\/no[^)]*\)|do you want to\b|❯\s*1\.|press enter to (continue|confirm)|trust (this|the files)/i
    .test(lines.slice(-8).join('\n')) ? 'question' : null
}

/** An agent's box ends with its keys; while it is open there is no input line, and Enter would answer it.
 *  Claude: esc to cancel, enter to confirm. Codex 0.180.0: enter continue · esc back · ctrl+c quit. Read without spaces, since
 *  a narrow pane breaks these lines, and the question itself may be too far up to be seen. */
export const hasBox = (output: string) => BOX_KEYS.test(foot(output).replace(STARTING, ''))
const foot = (output: string) => output.split('\n').filter(line => line.trim()).slice(-6).join('').replace(/\s+/g, '')
/** Codex 0.180.0 holds a prompt back for up to a minute after it opened, under "Waiting for startup · esc cancel". It asks nothing. */
const STARTING = /waitingforstartup\W*(esccancel\W*)?$/i
export const stillStarting = (output: string) => STARTING.test(foot(output)) || cutStarting(output)
/** A narrow pane cuts that line off, down to "Waiting fo" in 12 columns. */
const cutStarting = (output: string) => {
  const last = output.trimEnd().split('\n').at(-1)!.replace(/\s+/g, '')
  return last.length >= 'Waitingfo'.length && 'Waitingforstartup·esccancel'.startsWith(last)
}
const BOX_KEYS = /(esc(to)?cancel|enter(to)?(confirm|continue|select)|esc(to)?back|(ctrl\+|\^)cquit)\W*$/i

export type Choice = {
  /** The same question with the same options has the same key, whichever option is marked. */
  key: string
  /** The words of the box as they stand on screen; `code` is the command, change or address it is about. */
  parts: { code: boolean; text: string }[]
  options: { label: string; detail: string }[]
  /** The option Enter would take now. */
  selected: number
}

/** Boxes with any other key (toggling several, typing an answer, switching mode) are left to the terminal. */
const KEYS = new Set(['enter to confirm', 'enter to select', 'tab to amend', '↑/↓ to navigate', '←/→ to switch', 'esc to cancel'])
const DASHES = /^\s*╌+\s*$/

/** The one-of-several question on the screen, or null unless every part of it is read for certain. */
export function readChoice(screen: string[]): Choice | null {
  let end = screen.length - 1
  while (end >= 0 && !screen[end]!.trim()) end--
  let foot = end
  while (foot > 0 && screen[foot - 1]!.trim()) foot--
  const keys = screen.slice(Math.max(0, foot), end + 1).map(row => row.trim()).join(' ').split(' · ')
  if (keys.at(-1) !== 'esc to cancel' || !keys.every(key => KEYS.has(key))) return null

  let last = foot - 1
  while (last >= 0 && !screen[last]!.trim()) last--
  let marked = last
  while (marked >= 0 && screen[marked]!.trim() && !/^ *[❯>] \S/.test(screen[marked]!)) marked--
  if (marked < 0 || !screen[marked]!.trim()) return null
  // Options start in one column. What is further in belongs to the option above it, what is further out is the question.
  const column = screen[marked]!.search(/[❯>]/) + 2
  const startOf = (row: number) => row === marked ? column : screen[row]!.search(/\S/)
  let first = last + 1
  while (first > 0 && startOf(first - 1) >= column) first--
  const options: { label: string; detail: string }[] = []
  let selected = -1
  for (let row = first; row <= last; row++) {
    const text = screen[row]!.slice(column).trim()
    if (startOf(row) === column) {
      if (row === marked) selected = options.length
      options.push({ label: text, detail: '' })
    } else if (options.length) options.at(-1)!.detail += (options.at(-1)!.detail && ' ') + text
    else return null
  }
  const numbers = options.map(option => /^(\d+)\. /.exec(option.label)?.[1])
  if (selected < 0 || options.length < 2 || (numbers.some(Boolean) && numbers.some((number, at) => number !== String(at + 1)))) return null
  for (const option of options) option.label = option.label.replace(/^\d+\. /, '')
  if (options.some(option => /^\[.?\]/.test(option.label))) return null

  // The box is indented; the rule above it, or the last line of the conversation, is not. Without that its start is off the screen.
  let top = first - 1
  while (top >= 0 && (!/^\S/.test(screen[top]!) || DASHES.test(screen[top]!))) top--
  if (top < 0) return null
  const box = screen.slice(top + 1, first)
  // Part of the command is hidden: nobody should agree to it from here.
  if (screen.slice(top + 1, end + 1).some(row => /^\s*[↑↓] \d+ more lines?\b/.test(row))) return null
  const framed = box.filter(row => DASHES.test(row)).length === 2
  const parts: Choice['parts'] = [{ code: false, text: '' }]
  for (const row of box) {
    if (DASHES.test(row)) { if (framed) parts.push({ code: !parts.at(-1)!.code, text: '' }) }
    else parts.at(-1)!.text += row.trimEnd().replace(parts.at(-1)!.code ? /^ (│ ?)?/ : /^ +/, '') + '\n'
  }
  const shown = parts.map(part => ({ ...part, text: part.text.replace(/^\n+|\n+$/g, '').replace(/\n{3,}/g, '\n\n') })).filter(part => part.text)
  if (!shown.length) return null
  return { key: JSON.stringify([shown, options]), parts: shown, options, selected }
}

/** A choice that is itself about a password, code or token. */
export const asksSecret = (choice: Choice) => choice.parts.some(part => !part.code && part.text.split('\n').some(line => SECRET.test(line)))
