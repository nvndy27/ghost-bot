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

export type CountState = 'Working' | 'Waiting for you' | 'Idle' | 'Ended' | 'Done'
/** A terminal that stopped or lost its connection is Ended: the app has no exit code to tell a crash from a normal exit. */
export const countState = (state: PanelState): CountState => state === 'Exited' || state === 'Disconnected' ? 'Ended' : state

/** The branches Terminal's left panel lists: the main one, the one you stand in, and those with terminals; main first. */
export function shownBranches<T extends { kind: string }>(worktrees: readonly T[], current: T | undefined, hasTerminals: (entry: T) => boolean): T[] {
  return worktrees.filter(entry => entry.kind === 'primary' || entry === current || hasTerminals(entry))
    .sort((a, b) => Number(b.kind === 'primary') - Number(a.kind === 'primary'))
}

/** The worktree picker's two groups: where terminals are open (or you stand), then the rest. */
export function pickerGroups<T>(worktrees: readonly T[], current: T | undefined, terminalsOf: (entry: T) => number): { used: T[]; idle: T[] } {
  const used = worktrees.filter(entry => entry === current || terminalsOf(entry) > 0)
  return { used, idle: worktrees.filter(entry => !used.includes(entry)) }
}

/** Shells that are open and doing nothing: no command running, no agent in them. Close idle closes only these. */
export function idlePanes(sessions: readonly Pick<TerminalSession, 'id' | 'state' | 'chat'>[], running: (id: string) => boolean): string[] {
  return sessions.filter(session => session.state === 'live' && !session.chat && !running(session.id)).map(session => session.id)
}
