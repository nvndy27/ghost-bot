import { useEffect, useState } from 'react'
import type { ShellProfile } from '@ghost-bot/shared-types/terminal-fixture'
import type { AgentSession, GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import { folderName } from './agentPanes.ts'
import claude from './runtime/claude.svg'
import codex from './runtime/codex.svg'

/** The command typed into a new terminal to continue a session; null if it cannot be quoted safely. */
export function resumeCommand({ agent, id, cwd }: AgentSession, shell?: ShellProfile): string | null {
  // eslint-disable-next-line no-control-regex
  if (!/^[0-9a-f-]{36}$/.test(id) || /['\x00-\x1f]/.test(cwd)) return null
  const command = `${agent === 'claude' ? 'claude --resume' : 'codex resume'} ${id}`
  // PowerShell also reads curly quotes as quotes, and cmd replaces %names% inside quotes.
  if (shell === 'powershell') return /[\u2018-\u201b]/.test(cwd) ? null : `Set-Location -LiteralPath '${cwd}'; if ($?) { ${command} }`
  if (shell === 'cmd') return /["%]/.test(cwd) ? null : `cd /d "${cwd}" && ${command}`
  return `cd '${cwd}' && ${command}`
}

/** Windows paths ignore letter case, and the CLIs may record another one. */
const inFolder = (cwd: string, folder: string) => folder.includes('\\')
  ? (cwd.toLowerCase() + '\\').startsWith(folder.toLowerCase() + '\\') : (cwd + '/').startsWith(folder + '/')

const scopes = ['Workspace', 'Project', 'All'] as const
const scopeHint = { Workspace: 'Sessions in the open worktree', Project: 'Sessions anywhere in this project', All: 'Every session on this computer' }

// Reading the CLIs' files takes a moment, so the last answer shows while the next one is read.
const lastRead = new Map<string, AgentSession[]>()

export function SessionsPanel({ bridge, projectId, workspacePath, disabled, resume, open, show }: {
  bridge: GhostBotBridge; projectId: string
  /** Folder of the open worktree: the narrowest scope. */
  workspacePath: string; disabled: boolean; resume: (session: AgentSession) => void
  /** Session id to the terminal that holds it; those are shown, not resumed twice. */
  open: Map<string, string>; show: (terminal: string) => void
}) {
  const [scope, setScope] = useState<typeof scopes[number]>('Project')
  const [sessions, setSessions] = useState<AgentSession[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    const key = scope === 'All' ? 'All' : projectId
    setSessions(lastRead.get(key))
    setFailed(false)
    void bridge.listAgentSessions?.(projectId, scope === 'All')
      .then(all => all.filter(item => !item.unused)).then(result => { lastRead.set(key, result); if (active) setSessions(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [bridge, projectId, scope])
  const shown = scope !== 'Workspace' ? sessions
    : sessions?.filter(item => inFolder(item.cwd, workspacePath))
  return (
    <>
      <div className="gb-seg wt-scopes" role="group" aria-label="Session scope">
        {scopes.map(item => <button key={item} type="button" title={scopeHint[item]} aria-pressed={item === scope} onClick={() => setScope(item)}>{item}</button>)}
      </div>
      {failed ? <p role="status">Could not read agent sessions.</p>
        : !shown ? <p role="status">Reading sessions…</p>
        : !shown.length ? <p>No Claude Code or Codex sessions here yet.</p>
        : <ul className="wt-sessions" aria-label="Past agent sessions">
          {shown.map(session => <li key={session.agent + session.id}>
            <button type="button" disabled={disabled && !open.has(session.id)} title={`${open.has(session.id) ? 'Show its terminal' : 'Resume in a new terminal'}\n${session.cwd}\n${new Date(session.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`}
              onClick={() => { const terminal = open.get(session.id); if (terminal) show(terminal); else resume(session) }}>
              <img alt={session.agent === 'claude' ? 'Claude Code' : 'Codex'} src={session.agent === 'claude' ? claude : codex} data-agent={session.agent} width={16} height={16} />
              <span><b>{session.title}</b><small>{scope !== 'Workspace' && folderName(session.cwd)}{scope !== 'Workspace' && session.summary && ' · '}{session.summary}</small></span>
              {open.has(session.id) ? <em data-open>Open</em> : <em>{new Date(session.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}</em>}
            </button>
          </li>)}
        </ul>}
    </>
  )
}
