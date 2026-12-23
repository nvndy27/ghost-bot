import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import type { TerminalSession } from '@ghost-bot/shared-types/terminal-fixture'

export type PanelState = 'Waiting for you' | 'Working' | 'Done' | 'Idle' | 'Exited' | 'Disconnected'
export type PanelRow = { agent: AgentCli | undefined; state: PanelState; members: TerminalSession[] }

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
