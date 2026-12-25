import { ShellPreference } from '@ghost-bot/shared-types/terminal-fixture'
import { useEffect, useState } from 'react'
import { WorkspaceState } from '../components/WorkspaceState.tsx'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { onWindows, readTerminalPreferences, windowsShells, writeTerminalPreferences, type TerminalPreferences } from './terminalPreferences.ts'

import { projectsChanged, refreshProjects, retryInspection } from './projectRegistryEvents.ts'

export const trustLabel: Record<ProjectEntry['trust'], string> = {
  untrusted: 'Shell blocked', session: 'Shell allowed this session', remembered: 'Shell allowed',
  revoked: 'Shell blocked', invalidated: 'Shell needs review', unavailable: 'Unavailable',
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
    <h2>Project folders</h2>
    <p>An allowed folder can open terminals with your account's access. Blocking stops new ones; open terminals stay.</p>
    {!bridge && <WorkspaceState kind="error" compact title="Workspace registry unavailable." description="Settings cannot read registered folders until the desktop bridge connects." />}
    {bridge && state && <p role="status">{state}</p>}
    {projects.map(project => <div className="gb-trusted-row" key={project.projectId}>
      <div><strong>{project.name}</strong><small>{project.path}</small><small>{project.availability === 'changed' ? 'Directory identity changed' : trustLabel[project.trust]} · {project.availability}</small></div>
      <div className="gb-trusted-actions">
      {(project.availability === 'changed' || project.availability === 'missing') && bridge?.repairProject
        ? <button disabled={busy} onClick={() => void change(() => bridge.repairProject!(project.projectId))}>Reconnect folder</button>
        : ['session', 'remembered'].includes(project.trust) && project.availability === 'available'
          ? <button disabled={busy} onClick={() => void change(() => bridge!.revokeProjectShell(project.projectId))}>Block shell</button>
          : <button disabled={busy || project.availability !== 'available'}
          onClick={() => void change(async () => {
            const inventory = await retryInspection(() => bridge!.listProjectWorktrees(project.projectId), new AbortController().signal)
            if (inventory.kind === 'unsupported') throw new Error('Worktree unavailable')
            return bridge!.authorizeProjectShell({ projectId: project.projectId, worktreeId: inventory.worktreeId })
          })}>Allow shell</button>}
      {bridge && <button className="gb-remove" disabled={busy}
        onClick={() => void change(() => bridge.removeProject(project.projectId), 'Could not remove this project. Close its embedded terminals and try again.')}>Remove project</button>}
      </div>
    </div>)}
  </section>
}

export function TerminalSettings() {
  const [prefs, setPrefs] = useState(readTerminalPreferences)
  const [error, setError] = useState('')
  const [savingShell, setSavingShell] = useState(false)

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
      onChange={event => void selectShell(ShellPreference.parse(event.currentTarget.value))}>
      <option value="system">System default</option>{onWindows
        ? windowsShells.map(([id, label]) => <option key={id} value={id}>{label}</option>)
        : <><option value="bash">Bash</option><option value="fish">Fish</option></>}
    </select></label>
    <label className="gb-terminal-setting">Font size <select value={prefs.fontSize}
      onChange={event => save({ fontSize: Number(event.currentTarget.value) })}>
      {Array.from({ length: 15 }, (_, index) => index + 10).map(size => <option key={size} value={size}>{size} px</option>)}
    </select></label>
    <label className="gb-terminal-setting">Cursor <select value={prefs.cursorStyle} onChange={event => {
      const value = event.currentTarget.value
      if (value === 'bar' || value === 'underline' || value === 'block') save({ cursorStyle: value })
    }}><option value="block">Block</option><option value="bar">Bar</option><option value="underline">Underline</option></select></label>
    <div className="gb-terminal-font"><span>Font</span><span>JetBrainsMono Nerd Font</span></div>
    {error && <p role="alert">{error}</p>}
  </section>
}
