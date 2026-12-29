/** Marks the terminal output that travels with a chat message, so the bubble can fold it away. */
export const TERMINAL_MARK = '\n\n[Ghost Terminal · '
/** How the app starts the message it sends when a terminal agent finishes. */
export const AUTO_REPORT = 'Automatic message from Ghost Bot: '

export interface PaneOutput { label: string; output: string }
export type TerminalMessage =
  | { kind: 'said'; text: string }
  /** What someone typed, and the terminals whose output went with it. */
  | { kind: 'sent'; text: string; panes: PaneOutput[] }
  /** What the app sent by itself: a terminal agent finished a prompt, or was closed before it was seen to. */
  | { kind: 'report'; label: string; closed: boolean; prompt: string; output: string }

const PANE = /(?:^|\n)--- (.+) ---\n```\n([\s\S]*?)\n?```(?=\n|$)/g

/** A user message as the chat shows it. Its text, written by terminalContext and terminalReport for the bot, is only read here. */
export function terminalMessage(text: string): TerminalMessage {
  const at = text.lastIndexOf(TERMINAL_MARK)
  if (at < 0) return { kind: 'said', text }
  const said = text.slice(0, at), attached = text.slice(at + TERMINAL_MARK.length)
  const end = attached.indexOf(']\n')
  const panes = [...attached.slice(end + 2).matchAll(PANE)].map(([, label, output]) => ({ label: label!, output: output! }))
  if (!said.startsWith(AUTO_REPORT)) return panes.length ? { kind: 'sent', text: said, panes } : { kind: 'said', text: said }
  const first = said.split('\n', 1)[0]!
  return {
    kind: 'report', label: attached.slice(0, Math.max(end, 0)), closed: first.includes(' was closed before the app saw it finish'),
    prompt: said.split('\n').filter(line => line.startsWith('> ')).map(line => line.slice(2)).join('\n').trim(),
    output: panes[0]?.output ?? attached.slice(end + 2),
  }
}
