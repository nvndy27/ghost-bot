import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'

export type PanelState = 'Waiting for you' | 'Working' | 'Done' | 'Idle' | 'Exited' | 'Disconnected'
export type PanelRow = { agent: AgentCli | undefined; state: PanelState; session: TerminalSession }

/** The folded projects as stored; anything else stored there means none, so the terminal still opens. */
export function parseClosed(stored: string | null): Set<string> {
  try {
    const value: unknown = JSON.parse(stored ?? '[]')
    return new Set(Array.isArray(value) ? value.filter(item => typeof item === 'string') : [])
  } catch { return new Set() }
}

export type CountState = 'Working' | 'Waiting for you' | 'Done'
export type KindGroup = { agent: AgentCli | undefined; states: { state: CountState; members: PanelRow[] }[] }
/** Claude, plain terminal, Codex, Antigravity. */
const KINDS = ['claude', undefined, 'codex', 'antigravity'] as const
const STATES = ['Working', 'Waiting for you', 'Done'] as const
/** Anything not running or waiting counts as done, a new terminal included. */
const countState = (state: PanelState): CountState => state === 'Working' || state === 'Waiting for you' ? state : 'Done'

/** One entry per kind that is open, split by state. */
export function groupByKind(rows: PanelRow[]): KindGroup[] {
  return KINDS.map(agent => ({ agent, states: STATES.map(state => ({ state,
    members: rows.filter(row => row.agent === agent && countState(row.state) === state) })).filter(group => group.members.length) }))
    .filter(kind => kind.states.length)
}
