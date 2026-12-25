import { ShellPreference } from '@ghost-bot/shared-types/terminal-fixture'
import { useEffect, useState } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { ICON_SIZE, IconButton } from '../components/IconButton.tsx'
import { ConfirmInline, Segments, SettingRow, SettingsGroup, Switch } from '../components/SettingsParts.tsx'
import { WorkspaceState } from '../components/WorkspaceState.tsx'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { onWindows, readTerminalPreferences, windowsShells, writeTerminalPreferences, type TerminalPreferences } from './terminalPreferences.ts'

import { ProjectIcon } from './ProjectIcon.tsx'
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
  const [removing, setRemoving] = useState<string | null>(null)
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

  const allow = async (project: ProjectEntry) => {
    const inventory = await retryInspection(() => bridge!.listProjectWorktrees(project.projectId), new AbortController().signal)
    if (inventory.kind === 'unsupported') throw new Error('Worktree unavailable')
    return bridge!.authorizeProjectShell({ projectId: project.projectId, worktreeId: inventory.worktreeId })
  }
  return <SettingsGroup title="Terminal access by project">
    {!bridge && <WorkspaceState kind="error" compact title="Workspace registry unavailable." description="Settings cannot read registered folders until the desktop bridge connects." />}
    {bridge && state && <p className="gb-set-note" role="status">{state}</p>}
    {projects.map(project => {
      const allowed = ['session', 'remembered'].includes(project.trust) && project.availability === 'available'
      const lost = project.availability === 'changed' || project.availability === 'missing'
      return <div className="gb-set-row" key={project.projectId}>
        <ProjectIcon projectId={project.projectId} name={project.name} />
        <span className="gb-set-label" title={project.path}><span>{project.name}</span><small>{project.path}</small></span>
        {removing === project.projectId ? <ConfirmInline question="Remove from Ghost Bot? The folder stays." action="Remove" onCancel={() => setRemoving(null)}
          onConfirm={() => { setRemoving(null); void change(() => bridge!.removeProject(project.projectId), 'Could not remove this project. Close its embedded terminals and try again.') }} /> : <>
          {lost && bridge?.repairProject
            ? <button type="button" className="gb-btn gb-set-warn" disabled={busy} onClick={() => void change(() => bridge.repairProject!(project.projectId))}>Reconnect folder</button>
            : <>
              {(project.trust === 'session' || !['untrusted', 'remembered', 'revoked'].includes(project.trust) || project.availability !== 'available') && <small>
                {project.availability !== 'available' ? project.availability : project.trust === 'session' ? 'This session' : trustLabel[project.trust]}</small>}
              <Switch label={`Shell for ${project.name}`} checked={allowed} disabled={busy || project.availability !== 'available'}
                onChange={on => void change(() => on ? allow(project) : bridge!.revokeProjectShell(project.projectId))} /></>}
          {bridge && <IconButton label={`Remove project ${project.name}`} title="Remove project" disabled={busy} onClick={() => setRemoving(project.projectId)}><Trash2 size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>}
        </>}
      </div>
    })}
    <p className="gb-set-note">An allowed folder can open terminals with your account's access. Turning it off stops new ones; open terminals stay.</p>
  </SettingsGroup>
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

  const shells = onWindows ? windowsShells : [['bash', 'Bash'], ['fish', 'Fish']] as const
  return <>
    <div className="gb-set-terminal" role="img" aria-label="Terminal preview" style={{ fontSize: prefs.fontSize }}>
      <div><b>~/ghost-bot</b> git status --short</div><div><i> M apps/desktop/package.json</i></div>
      <div><b>~/ghost-bot</b> <span data-cursor={prefs.cursorStyle} /></div>
    </div>
    {error && <p className="gb-settings-alert" role="alert">{error}</p>}
    <SettingsGroup title="Open terminals">
      <SettingRow label="Font"><small>JetBrainsMono Nerd Font</small></SettingRow>
      <SettingRow label="Font size"><span className="gb-set-stepper" role="group" aria-label="Font size">
        <IconButton label="Smaller" disabled={prefs.fontSize <= 10} onClick={() => save({ fontSize: prefs.fontSize - 1 })}><Minus size={ICON_SIZE.sm} aria-hidden="true" /></IconButton>
        <output>{prefs.fontSize} px</output>
        <IconButton label="Larger" disabled={prefs.fontSize >= 24} onClick={() => save({ fontSize: prefs.fontSize + 1 })}><Plus size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></span></SettingRow>
      <SettingRow label="Cursor"><Segments label="Cursor" value={prefs.cursorStyle} onChange={cursorStyle => save({ cursorStyle })}
        options={(['block', 'bar', 'underline'] as const).map(style => [style, style[0]!.toUpperCase() + style.slice(1), <span key="i" aria-hidden="true" className="gb-set-cursor" data-cursor={style} />] as const)} /></SettingRow>
    </SettingsGroup>
    <SettingsGroup title="New terminals">
      <SettingRow label="Default shell"><Segments label="Default shell" value={prefs.shell} disabled={savingShell} onChange={shell => void selectShell(ShellPreference.parse(shell))}
        options={[['system', 'System'], ...shells] as readonly (readonly [TerminalPreferences['shell'], string])[]} /></SettingRow>
    </SettingsGroup>
  </>
}
