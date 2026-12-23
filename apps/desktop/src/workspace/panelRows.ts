import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'

export type PanelState = 'Waiting for you' | 'Working' | 'Done' | 'Idle' | 'Exited' | 'Disconnected'
export type PanelRow = { agent: AgentCli | undefined; state: PanelState; members: TerminalSession[] }

/** The folded projects as stored; anything else stored there means none, so the terminal still opens. */
export function parseClosed(stored: string | null): Set<string> {
  try {
    const value: unknown = JSON.parse(stored ?? '[]')
    return new Set(Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])
  } catch { return new Set() }
}

export type TypeCounts = { agent: AgentCli | undefined; running: number; waiting: number; done: number }
/** Claude, plain terminal, Codex, Antigravity. */
const TYPES = ['claude', undefined, 'codex', 'antigravity'] as const

/** What a folded project shows: one entry per kind that is open. Anything not running or waiting is done, a new terminal included. */
export function summarize(terminals: { agent: AgentCli | undefined; state: PanelState }[]): TypeCounts[] {
  return TYPES.flatMap(agent => {
    const states = terminals.filter(item => item.agent === agent).map(item => item.state)
    const running = states.filter(state => state === 'Working').length
    const waiting = states.filter(state => state === 'Waiting for you').length
    return states.length ? [{ agent, running, waiting, done: states.length - running - waiting }] : []
  })
}

/** Past this many terminals in one worktree, rows of the same kind and state share a line. */
const GROUP_AFTER = 4

/** One line for each terminal while they are few; a terminal that waits for the person always keeps its own. */
export function groupRows(rows: PanelRow[]): PanelRow[] {
  if (rows.length <= GROUP_AFTER) return rows
  const grouped = new Map<string, PanelRow>()
  for (const row of rows) {
    const key = row.state === 'Waiting for you' ? row.members[0]!.id : `${row.agent ?? ''}|${row.state}`
    const found = grouped.get(key)
    if (found) found.members.push(...row.members); else grouped.set(key, { ...row, members: [...row.members] })
  }
  return [...grouped.values()]
}
