/** The agent panes that are open, kept across restarts so each one can be reopened on the same conversation. */
import type { AgentCli } from '@ghost-bot/shared-types/project-registry'
import type { AgentSession } from '@ghost-bot/shared-types/ipc'

export type AgentPane = {
  key: string; projectId: string; worktreeId?: string; agent: AgentCli; terminal: string; started: number
  /** Known from the start for Claude; found afterwards for Codex. */
  sessionId?: string; cwd?: string
}
/** How to install an agent, where the app knows it. */
export const AGENT_INSTALL: Partial<Record<AgentCli, string>> = { claude: 'npm install -g @anthropic-ai/claude-code', codex: 'npm install -g @openai/codex' }
const storageKey = 'ghost-agent-panes'

export function readAgentPanes(): AgentPane[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    return Array.isArray(value) ? value as AgentPane[] : []
  } catch { return [] }
}
function write(panes: AgentPane[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(panes.slice(-24)))
    // Chromium saves storage a few seconds late; an installer or a crash does not wait.
    void (globalThis as { workspaceTerminal?: { keep?(): Promise<void> } }).workspaceTerminal?.keep?.().catch(() => undefined)
  } catch { /* reopening is optional */ }
}
export function saveAgentPane(pane: AgentPane): void { write([...readAgentPanes().filter(item => item.key !== pane.key), pane]) }
// Terminals closed by hand in this window. The 5s agent scan can still see their agent while the process stops;
// it must not record them again, or the closed pane would be reopened on its old conversation.
const closed = new Set<string>()
export function forgetAgentPane(terminal: string): void {
  closed.add(terminal)
  write(readAgentPanes().filter(item => item.terminal !== terminal))
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The last part of a folder path, as either system writes it. */
export const folderName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** After a restart no saved terminal is live yet: its place in the layout is kept until the pane is reopened. */
export function withWaiting<T extends { id: string }>(live: T[]) {
  const ids = new Set(live.map(item => item.id))
  return [...live, ...readAgentPanes().filter(pane => !ids.has(pane.terminal)).map(pane => ({ id: pane.terminal, target: { projectId: pane.projectId } }))]
}

/** Records what is running where; returns false when nothing changed. A conversation lives in one pane only.
 *  `running` lists the Claudes found as processes; `seen` tells an agent by its screen, for one that took a pane over. */
export function noteRunningAgents(running: { terminal: string; sessionId: string; cwd: string }[],
  terminals: { id: string; target: { projectId: string; worktreeId?: string | null } }[], seen: (terminal: string) => AgentCli | undefined = () => undefined): boolean {
  let panes = readAgentPanes(), changed = false
  const live = new Set(terminals.map(item => item.id))
  for (const agent of running) {
    if (closed.has(agent.terminal)) continue
    const session = terminals.find(item => item.id === agent.terminal)
    const old = panes.find(item => item.terminal === agent.terminal)
    if (!session || (old?.agent === 'claude' && old.sessionId === agent.sessionId && old.cwd === agent.cwd)) continue
    panes = panes.filter(item => item !== old && (item.sessionId !== agent.sessionId || live.has(item.terminal)))
    panes.push({ key: old?.key ?? crypto.randomUUID(), projectId: session.target.projectId, worktreeId: session.target.worktreeId ?? undefined,
      agent: 'claude', terminal: agent.terminal, started: old?.started ?? Date.now(), sessionId: agent.sessionId, cwd: agent.cwd })
    changed = true
  }
  const claudes = new Set(running.map(item => item.terminal))
  panes = panes.map(pane => {
    if (!live.has(pane.terminal) || claudes.has(pane.terminal)) return pane
    const agent = seen(pane.terminal)
    if (!agent || agent === pane.agent) return pane
    changed = true
    // Its conversation was the last agent's. Without this the pane would also reopen that one after a restart.
    return { ...pane, agent, sessionId: undefined, started: Date.now() }
  })
  if (changed) write(panes)
  return changed
}

/** Typed into a new shell. Reopening never falls back to an empty conversation: the CLI's own error stays on screen. */
export function agentCommand(agent: AgentCli, sessionId: string | undefined, reopen: boolean): string {
  const id = sessionId && ID.test(sessionId) ? sessionId : undefined
  if (agent === 'claude') return !id ? 'claude' : reopen ? `claude --resume ${id}` : `claude --session-id ${id}`
  if (agent === 'codex') return reopen && id ? `codex resume ${id}` : 'codex'
  return 'agy'
}

/** Codex chooses its own id: the newest session in that folder since the pane opened that no other pane holds. */
export function codexSessionFor(pane: AgentPane, sessions: AgentSession[], panes: AgentPane[]): string | undefined {
  const taken = new Set(panes.filter(item => item.key !== pane.key).map(item => item.sessionId))
  return sessions.find(item => item.agent === 'codex' && item.cwd === pane.cwd && item.updatedAt >= pane.started && !taken.has(item.id))?.id
}
/** The conversation a Codex pane goes on with. `unused`: Codex 0.180.0 writes no session before the first question, so none
 *  in the list means nothing was asked in this pane. A saved id that is not listed was never this pane's. */
export function codexToReopen(pane: AgentPane, sessions: AgentSession[], panes: AgentPane[]): { sessionId?: string; unused: boolean } {
  const sessionId = sessions.some(item => item.id === pane.sessionId) ? pane.sessionId : codexSessionFor(pane, sessions, panes)
  return { sessionId, unused: !sessionId }
}
