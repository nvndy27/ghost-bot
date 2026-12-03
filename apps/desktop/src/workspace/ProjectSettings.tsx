import { useEffect, useState } from 'react'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { readTerminalPreferences, writeTerminalPreferences, type TerminalPreferences } from './terminalPreferences.ts'

import { projectsChanged, refreshProjects } from './projectRegistryEvents.ts'
export const trustLabel: Record<ProjectEntry['trust'], string> = {
  untrusted: 'Untrusted', session: 'Trusted for this session', remembered: 'Remembered trust',
  revoked: 'Trust revoked', invalidated: 'Trust needs review', unavailable: 'Unavailable',
  'revalidation-required': 'Reauthorization required',
}

export function TrustedWorkspacesSettings() {
  const [projects, setProjects] = useState<ProjectEntry[]>([])
  const [state, setState] = useState('Loading workspaces…')
  const [busy, setBusy] = useState(false)
  const bridge = window.ghostBot

  useEffect(() => {
    let active = true
    let revision = 0
    if (!bridge) return
    const refresh = (event?: Event) => {
      const stamp = ++revision
      void refreshProjects(bridge, event).then(result => {
        if (!active || stamp !== revision) return
        setProjects(result.projects)
        setState(result.projects.length ? '' : 'No registered workspaces.')
      }).catch(() => {
        if (active && stamp === revision) setState('Workspace registry unavailable.')
      })
    }
    refresh()
    window.addEventListener(projectsChanged, refresh)
    return () => { active = false; window.removeEventListener(projectsChanged, refresh) }
  }, [bridge])

  async function change(action: () => Promise<unknown>, failure = 'Could not update workspace trust.') {
    setBusy(true)
    setState('')
    try { await action(); window.dispatchEvent(new Event(projectsChanged)) }
    catch { setState(failure) }
    finally { setBusy(false) }
  }

  return <section className="gb-trusted-workspaces">
    <h2>Trusted Workspaces</h2>
    <p>Trust permits future human-operated shell startup in the selected directory. Shells inherit your operating-system access. AI execution requires separate approval.</p>
    <p>Revocation blocks new launches and invalidates pending permits. Existing terminals remain open until explicitly closed.</p>
    {!bridge && <p>Workspace registry unavailable.</p>}
    {bridge && state && <p role="status">{state}</p>}
    {projects.map(project => <div className="gb-trusted-row" key={project.projectId}>
      <div><strong>{project.name}</strong><small>{project.path}</small><small>{project.availability === 'changed' ? 'Directory identity changed' : trustLabel[project.trust]} · {project.availability}</small></div>
      <div className="gb-trusted-actions">
      {project.availability === 'changed' && bridge?.repairProject
        ? <button disabled={busy} onClick={() => void change(() => bridge.repairProject!(project.projectId))}>Reconnect folder</button>
        : ['session', 'remembered'].includes(project.trust) && project.availability === 'available'
          ? <button disabled={busy} onClick={() => void change(() => bridge!.revokeProjectShell(project.projectId))}>Revoke trust</button>
          : <button disabled={busy || project.availability !== 'available'}
          onClick={() => void change(async () => {
            const inventory = await bridge!.listProjectWorktrees(project.projectId)
            if (inventory.kind === 'unsupported') throw new Error('Worktree unavailable')
            return bridge!.authorizeProjectShell({ projectId: project.projectId, worktreeId: inventory.worktreeId })
          })}>Authorize shell access</button>}
      {bridge && <button disabled={busy}
        onClick={() => void change(() => bridge.removeProject(project.projectId), 'Could not remove this project. Close its embedded terminals and try again.')}>Remove project</button>}
      </div>
    </div>)}
  </section>
}

export function TerminalSettings() {
  const [prefs, setPrefs] = useState(readTerminalPreferences)
  const [error, setError] = useState('')
  const [savingShell, setSavingShell] = useState(false)
  useEffect(() => {
    let active = true
    const fixture = window.workspaceTerminal ?? window.terminalFixture
    if (fixture) void fixture.profile().then(shell => {
      if (active) setPrefs(current => ({ ...current, shell }))
    }).catch(() => { if (active) setError('Fixture shell preferences unavailable.') })
    return () => { active = false }
  }, [])

  function save(patch: Partial<TerminalPreferences>) {
    const next = { ...readTerminalPreferences(), ...patch }
    try { writeTerminalPreferences(next); setPrefs(current => ({ ...current, ...patch })); setError('') }
    catch { setError('Terminal preferences could not be saved.') }
  }
  async function selectShell(shell: TerminalPreferences['shell']) {
    setSavingShell(true)
    try {
      await (window.workspaceTerminal ?? window.terminalFixture)?.setProfile(shell)
      save({ shell })
    } catch { setError('Default shell could not be changed.') }
    finally { setSavingShell(false) }
  }

  return <section className="gb-trusted-workspaces">
    <h2>Terminal</h2>
    <p>Appearance changes apply to open terminals. Default shell changes apply to new terminals.</p>
    <label className="gb-terminal-setting">Default shell <select value={prefs.shell} disabled={savingShell}
      onChange={event => void selectShell(event.currentTarget.value === 'fish' ? 'fish' : 'bash')}>
      <option value="bash">Bash</option><option value="fish">Fish</option>
    </select></label>
    <label className="gb-terminal-setting">Font size <select value={prefs.fontSize}
      onChange={event => save({ fontSize: Number(event.currentTarget.value) })}>
      {Array.from({ length: 15 }, (_, index) => index + 10).map(size => <option key={size} value={size}>{size} px</option>)}
    </select></label>
    <label className="gb-terminal-setting">Cursor <select value={prefs.cursorStyle} onChange={event => {
      const value = event.currentTarget.value
      if (value === 'bar' || value === 'underline' || value === 'block') save({ cursorStyle: value })
    }}><option value="block">Block</option><option value="bar">Bar</option><option value="underline">Underline</option></select></label>
    <p>JetBrainsMono Nerd Font · 400 · 1.15 line height</p>
    {error && <p role="alert">{error}</p>}
  </section>
}
