import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, FolderPlus, RotateCcw } from 'lucide-react'
import type { GhostBotBridge } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import type { TerminalSession, WorkspaceTerminalBridge } from '@ghost-bot/shared-types/terminal-fixture'
import { projectsChanged } from '../workspace/projectRegistryEvents.ts'
import { readTerminalPreferences } from '../workspace/terminalPreferences.ts'
import { terminalThemes, useTerminalSurface } from '../workspace/useTerminalSurface.ts'
import { WorkspaceState } from './WorkspaceState.tsx'

function ClaudeScreen({ terminal, session, visible }: { terminal: WorkspaceTerminalBridge; session: TerminalSession; visible: boolean }) {
  const [prefs] = useState(readTerminalPreferences)
  const { host, attachment, inputStatus, terminal: screen } = useTerminalSurface(terminal, session.id, visible && session.state === 'live', {
    fontSize: prefs.fontSize, cursorStyle: prefs.cursorStyle,
    theme: document.documentElement.dataset.theme === 'light' ? terminalThemes.light : terminalThemes.dark,
  })
  useEffect(() => { if (visible) screen.current?.focus() }, [attachment, screen, visible])
  const status = session.detail ?? (inputStatus || (attachment === 'Attached' ? '' : attachment))
  return <>
    {status && <small className="gb-claude-status" role="status">{status}</small>}
    <div className="wt-terminal gb-claude-screen" ref={host} />
  </>
}

/**
 * Claude plans may only be used through Anthropic's own Claude Code, so this shows that program inside the chat area.
 * Ghost Bot does not read the sign-in, the prompts or the replies.
 */
export default function ClaudeCodeChat({ bridge, terminal, botId, botName, project, projects, visible, onAddProject, onBack }: {
  bridge: GhostBotBridge
  terminal: WorkspaceTerminalBridge
  botId: string
  botName: string
  /** The bot's own project. Without one the person picks a folder. */
  project?: ProjectEntry
  projects: ProjectEntry[]
  visible: boolean
  onAddProject: () => void
  onBack: () => void
}) {
  const [session, setSession] = useState<TerminalSession | null>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const starting = useRef(false)
  const autoStarted = useRef(false)

  useEffect(() => {
    let active = true
    const refresh = () => void terminal.sessions().then(all => {
      if (active) setSession(all.find(item => item.chat === botId) ?? null)
    }).catch(() => { if (active) { setSession(null); setProblem('The terminal service is unavailable. Restart Ghost Bot.') } })
    const release = terminal.changes(refresh)
    refresh()
    return () => { active = false; release() }
  }, [botId, terminal])

  async function start(chosen: ProjectEntry) {
    if (starting.current) return
    starting.current = true
    setBusy(true)
    setProblem('')
    try {
      const inventory = await bridge.listProjectWorktrees(chosen.projectId)
      if (inventory.kind === 'unsupported') throw new Error('unsupported folder')
      const target = { projectId: chosen.projectId, worktreeId: inventory.worktreeId }
      if (chosen.trust !== 'remembered' && chosen.trust !== 'session') {
        if (!await bridge.authorizeProjectShell(target)) return
        window.dispatchEvent(new Event(projectsChanged))
      }
      setSession(await terminal.create(target, { cols: 80, rows: 24 }, { agent: 'claude', chat: botId }))
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      setProblem(message.includes('not installed') ? 'Claude Code is not installed on this computer.'
        : message.includes('Close a terminal') ? 'Close a terminal in Ghost Terminal, then try again.'
        : 'Claude Code could not start in this folder. Check that the project is still connected.')
    } finally {
      starting.current = false
      setBusy(false)
    }
  }

  useEffect(() => {
    if (session !== null || !project || !visible || autoStarted.current) return
    autoStarted.current = true
    void start(project)
  })

  const current = projects.find(item => item.projectId === session?.target.projectId) ?? project
  const ended = session && session.state !== 'live'
  return <section className="gb-claude-chat" aria-label={'Claude Code for ' + botName}>
    <header className="gb-claude-bar">
      <button type="button" className="gb-btn gb-btn-outline gb-btn-sm" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" /> Back to {botName}</button>
      <span title={current?.path}>Claude Code{current ? ' · ' + current.name : ''}</span>
      {session && <button type="button" className="gb-btn gb-btn-outline gb-btn-sm" disabled={busy || (!ended && !project && !current)} onClick={() => {
        const next = current
        void terminal.close(session.id).then(() => { if (next) return start(next) }).catch(() => setProblem('Claude Code could not be restarted.'))
      }}><RotateCcw size={14} aria-hidden="true" /> {ended ? 'Start again' : 'New session'}</button>}
    </header>
    {problem && <p className="gb-claude-problem" role="alert">{problem}</p>}
    {session ? <ClaudeScreen key={session.id} terminal={terminal} session={session} visible={visible} />
      : session === undefined || busy ? <WorkspaceState kind="loading" title="Opening Claude Code…" />
      : <WorkspaceState kind="no-project" title={project ? 'Start Claude Code' : 'Choose a project for Claude Code'}
          description="It runs here with your own Claude plan. Sign-in stays in Claude Code."
          action={<>
            {(project ? [project] : projects).map(item => <button key={item.projectId} type="button" className="gb-btn gb-btn-outline"
              disabled={item.availability !== 'available'} title={item.path} onClick={() => void start(item)}>{item.name}</button>)}
            {!project && <button type="button" className="gb-btn gb-btn-primary" onClick={onAddProject}><FolderPlus size={15} aria-hidden="true" /> Add project folder</button>}
          </>} />}
  </section>
}
