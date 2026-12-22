/** The agent panes that are open, kept across restarts so each one can be reopened on the same conversation. */
import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import type { ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'
import type { AgentSession } from '@ghost-bot/shared-types/ipc'

export type AgentPane = {
  key: string; projectId: string; worktreeId?: string; agent: AgentCli; terminal: string; started: number
  /** Known from the start for Claude; found afterwards for Codex. */
  sessionId?: string; cwd?: string
}
const storageKey = 'ghost-agent-panes'

export function readAgentPanes(): AgentPane[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(value) ? value as AgentPane[] : []
  } catch { return [] }
}
function write(panes: AgentPane[]): void {
  try { localStorage.setItem(storageKey, JSON.stringify(panes.slice(-24))) } catch { /* reopening is optional */ }
}
export function saveAgentPane(pane: AgentPane): void { write([...readAgentPanes().filter(item => item.key !== pane.key), pane]) }
export function forgetAgentPane(terminal: string): void { write(readAgentPanes().filter(item => item.terminal !== terminal)) }

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The last part of a folder path, as either system writes it. */
export const folderName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** Typed into a new shell. `||` starts a new conversation when the old one has nothing saved yet. */
export function agentCommand(agent: AgentCli, sessionId: string | undefined, reopen: boolean, shell?: ShellProfile): string {
  const id = sessionId && ID.test(sessionId) ? sessionId : undefined
  // Windows PowerShell 5.1 has no `||`.
  if (agent === 'claude' && id && reopen && shell === 'powershell') return `claude --resume ${id}; if (-not $?) { claude --session-id ${id} }`
  if (agent === 'claude') return !id ? 'claude' : reopen ? `claude --resume ${id} || claude --session-id ${id}` : `claude --session-id ${id}`
  if (agent === 'codex') return reopen && id ? `codex resume ${id}` : 'codex'
  return 'agy'
}

/** Codex chooses its own id: the newest session in that folder since the pane opened that no other pane holds. */
export function codexSessionFor(pane: AgentPane, sessions: AgentSession[], panes: AgentPane[]): string | undefined {
  const taken = new Set(panes.filter(item => item.key !== pane.key).map(item => item.sessionId))
  return sessions.find(item => item.agent === 'codex' && item.cwd === pane.cwd && item.updatedAt >= pane.started && !taken.has(item.id))?.id
}
