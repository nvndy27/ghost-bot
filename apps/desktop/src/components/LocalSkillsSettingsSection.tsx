import { useCallback, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { MenuItem, RowMenu, SettingsGroup, StateDot, Switch } from './SettingsParts.tsx'
import { errorText } from '../state/userText.ts'
import type { LocalSkillDto } from '@ghost-bot/shared-types/ipc'

function requireBridge() {
  const bridge = window.ghostBot
  if (!bridge) {
    throw new Error('Desktop IPC bridge is unavailable.')
  }
  return bridge
}

export function LocalSkillsSettingsSection() {
  const [skills, setSkills] = useState<LocalSkillDto[]>([])
  const [rootInput, setRootInput] = useState('')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadSkills = useCallback(async () => {
    const bridge = window.ghostBot
    if (!bridge) return
    try {
      const res = await bridge.listLocalSkills()
      setSkills(res.skills)
    } catch (err) {
      setError(errorText(err, 'Failed to load local skills'))
    }
  }, [])

  useEffect(() => {
    void loadSkills()
  }, [loadSkills])

  const handleDiscover = async () => {
    const trimmed = rootInput.trim()
    if (!trimmed) {
      setError('Enter the folder that holds the skills.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await requireBridge().discoverLocalSkills({ roots: [trimmed] })
      setNotice(`Found ${res.skills.length} ${res.skills.length === 1 ? 'skill' : 'skills'} in ${trimmed}.`)
      setAdding(false)
      await loadSkills()
    } catch (err) {
      setError(errorText(err, 'Failed to discover local skills'))
    } finally {
      setBusy(false)
    }
  }

  const run = (action: Promise<unknown>, failed: string) => {
    setError(null)
    void action.then(() => loadSkills()).catch((err: unknown) => setError(errorText(err, failed)))
  }
  return <div data-testid="local-skills-section"><SettingsGroup title="Skills"
    action={<button type="button" className="gb-btn" aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus size={16} aria-hidden="true" />Add folder</button>}>
    {error && <div role="alert" data-testid="skills-error-banner" className="gb-settings-alert">{error}</div>}
    {notice && <p role="status" data-testid="skills-notice-banner" className="gb-set-note">{notice}</p>}
    {adding && <form className="gb-set-form" onSubmit={event => { event.preventDefault(); void handleDiscover() }}><div>
      <input className="gb-input" data-testid="skills-root-input" aria-label="Skills folder" autoFocus value={rootInput} onChange={(e) => setRootInput(e.target.value)} placeholder="/path/to/skills" />
      <button type="submit" className="gb-btn gb-btn-primary" data-testid="skills-discover-btn" disabled={busy}>Find skills</button></div></form>}
    {skills.map((skill) => {
      const changedSinceTrust = skill.trustedFingerprint !== null && skill.trustedFingerprint !== skill.contentFingerprint
      const trusted = skill.trustState === 'trusted'
      return <div key={skill.id} data-testid={`skill-card-${skill.name}`} className="gb-set-item">
        <div className="gb-set-row">
          <span className="gb-set-label" title={`${skill.sourcePath}\nsha256:${skill.contentFingerprint}`}><span>{skill.name}</span><small>{skill.description || skill.sourcePath}</small></span>
          {!trusted && <><StateDot tone="warn">{skill.trustState === 'invalid' ? 'Not valid' : 'Needs trust'}</StateDot>
            <button type="button" className="gb-btn" data-testid={`skill-trust-${skill.name}`} disabled={busy || skill.trustState === 'invalid'}
              onClick={() => run(requireBridge().approveLocalSkillTrust(skill.id), 'Trust failed')}>Trust</button></>}
          {trusted && <span data-testid={`skill-toggle-${skill.name}`}><Switch label={`Use ${skill.name}`} checked={skill.enabled} disabled={busy}
            onChange={enabled => run(requireBridge().setLocalSkillEnabled({ skillId: skill.id, enabled }), 'Toggle failed')} /></span>}
          {trusted && <RowMenu label={`More for ${skill.name}`}><MenuItem danger disabled={busy} onClick={() => run(requireBridge().revokeLocalSkillTrust(skill.id), 'Revoke failed')}>
            <span data-testid={`skill-revoke-${skill.name}`}>Stop trusting</span></MenuItem></RowMenu>}
        </div>
        {!trusted && <p className="gb-set-note gb-set-mono">{skill.sourcePath} · sha256:{skill.contentFingerprint.slice(0, 16)}…</p>}
        {changedSinceTrust && <p className="gb-set-note gb-set-warn">Its files changed after you trusted it, so it is off until you trust it again.</p>}
        {skill.validationError && <p className="gb-set-note gb-set-bad">{skill.validationError}</p>}
      </div>
    })}
    {skills.length === 0 && <p className="gb-set-note">No skills yet. Add a folder that holds SKILL.md files.</p>}
    <p className="gb-set-note">Read only. A skill never grants terminal, MCP, credential or network access.</p>
  </SettingsGroup></div>
}
