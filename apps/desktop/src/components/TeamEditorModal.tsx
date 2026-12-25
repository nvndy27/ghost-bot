import { errorText } from '../state/userText.ts'
import { TeamAvatarEditor } from './TeamAvatarEditor.tsx'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { CreateTeamIpcInput, TeamAppearance, TeamMemberRoutingDto, TeamRecordDto, UpdateTeamIpcInput } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import '../styles/editors.css'
import { formatModelDisplayName } from '../state/modelDisplayName.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { formatEffortLabel, permissionName } from './ChatComposer.tsx'
import { routedModel } from '../state/teamRouting.ts'
import { TeamAvatar } from './TeamAvatar.tsx'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface TeamEditorModalProps {
  open: boolean
  mode: 'create' | 'edit'
  initialTeam: TeamRecordDto | null
  projects?: ProjectEntry[]
  initialProjectId?: string | null
  bots: WorkspaceBot[]
  onSaveCreate: (input: CreateTeamIpcInput) => Promise<void>
  onSaveEdit: (input: UpdateTeamIpcInput) => Promise<void>
  onArchive?: (teamId: string) => Promise<void>
  onClose: () => void
}

const TEAM_TEMPLATES: readonly { name: string; description: string }[] = [
  { name: 'Design', description: 'UI, layout, design tokens, and visual polish' },
  { name: 'Development', description: 'Implementation, refactoring, and code review' },
  { name: 'Testing', description: 'Testing, verification, and regression checks' },
]

const DEFAULT_BOUNDS = {
  maxDepth: 3,
  maxAttempts: 2,
  maxTokens: 0, // no limit
  maxDurationMs: 3_600_000,
  maxConcurrentTasks: 2,
  maxTasksPerRun: 12,
}

export function TeamEditorModal({
  open,
  mode,
  initialTeam,
  projects = [],
  initialProjectId = null,
  bots,
  onSaveCreate,
  onSaveEdit,
  onArchive,
  onClose,
}: TeamEditorModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null)
  const initKeyRef = useRef<string | null>(null)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [appearance, setAppearance] = useState<TeamAppearance>({ mode: 'auto' })
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [leadBotId, setLeadBotId] = useState('')
  const [memberBotIds, setMemberBotIds] = useState<string[]>([])
  const [maxDepth, setMaxDepth] = useState(DEFAULT_BOUNDS.maxDepth)
  const [maxAttempts, setMaxAttempts] = useState(DEFAULT_BOUNDS.maxAttempts)
  const [maxDurationMs, setMaxDurationMs] = useState(DEFAULT_BOUNDS.maxDurationMs)
  const [maxConcurrentTasks, setMaxConcurrentTasks] = useState(DEFAULT_BOUNDS.maxConcurrentTasks)
  const [maxTasksPerRun, setMaxTasksPerRun] = useState(DEFAULT_BOUNDS.maxTasksPerRun)
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<{ name?: string; members?: string }>({})
  const [lookOpen, setLookOpen] = useState(false)
  // What each member runs with in this group, so the list matches the group panel.
  const [routings, setRoutings] = useState<Record<string, TeamMemberRoutingDto>>({})

  useEffect(() => {
    setRoutings({})
    const bridge = window.ghostBot
    if (!open || mode !== 'edit' || !initialTeam || !bridge?.getTeamMemberRouting) return
    let active = true
    for (const botId of initialTeam.memberBotIds) {
      void bridge.getTeamMemberRouting({ teamId: initialTeam.id, botId })
        .then((result) => { if (active) setRoutings((previous) => ({ ...previous, [botId]: result })) })
        .catch(() => { /* the bot's own model stays shown */ })
    }
    return () => { active = false }
  }, [open, mode, initialTeam?.id, initialTeam?.updatedAt])

  useEffect(() => {
    if (!open) {
      initKeyRef.current = null
      return
    }
    const nextInitKey = `${mode}:${initialTeam?.id ?? 'new'}:${initialProjectId ?? ''}`
    if (initKeyRef.current === nextInitKey) return
    initKeyRef.current = nextInitKey

    setErrorMsg(null)
    setFieldError({})
    setLookOpen(false)
    setConfirmArchive(false)
    setDirty(false)
    setConfirmDiscard(false)
    setAvatarBusy(false)
    setAppearance(initialTeam?.appearance ?? { mode: 'auto' })
    if (mode === 'edit' && initialTeam) {
      setName(initialTeam.name)
      setDescription(initialTeam.description ?? '')
      setProjectId(initialTeam.projectId ?? null)
      setLeadBotId(initialTeam.leadBotId)
      setMemberBotIds(initialTeam.memberBotIds)
      setMaxDepth(initialTeam.bounds.maxDepth ?? DEFAULT_BOUNDS.maxDepth)
      setMaxAttempts(initialTeam.bounds.maxAttempts ?? DEFAULT_BOUNDS.maxAttempts)
      setMaxDurationMs(initialTeam.bounds.maxDurationMs ?? DEFAULT_BOUNDS.maxDurationMs)
      setMaxConcurrentTasks(initialTeam.bounds.maxConcurrentTasks ?? DEFAULT_BOUNDS.maxConcurrentTasks)
      setMaxTasksPerRun(initialTeam.bounds.maxTasksPerRun ?? DEFAULT_BOUNDS.maxTasksPerRun)
    } else {
      const targetProjectId = initialProjectId ?? null
      setProjectId(targetProjectId)
      const scopedPool = targetProjectId
        ? bots.filter((b) => b.projectId === targetProjectId)
        : bots.filter((b) => !b.projectId)
      const candidateBots = scopedPool.length > 0 ? scopedPool : bots
      const defaultLead = candidateBots[0]?.id ?? ''
      const defaultMembers = candidateBots.slice(0, Math.min(2, candidateBots.length)).map((b) => b.id)
      // Members picked from one project bring that project along.
      if (!targetProjectId) setProjectId(sharedProjectId(defaultMembers.map((id) => bots.find((b) => b.id === id))))
      setName('')
      setDescription('')
      setLeadBotId(defaultLead)
      setMemberBotIds(defaultMembers)
      setMaxDepth(DEFAULT_BOUNDS.maxDepth)
      setMaxAttempts(DEFAULT_BOUNDS.maxAttempts)
      setMaxDurationMs(DEFAULT_BOUNDS.maxDurationMs)
      setMaxConcurrentTasks(DEFAULT_BOUNDS.maxConcurrentTasks)
      setMaxTasksPerRun(DEFAULT_BOUNDS.maxTasksPerRun)
    }
  }, [open, mode, initialTeam, bots, initialProjectId])

  const attemptClose = () => {
    if (submitting) return
    if (dirty && !confirmDiscard) { setConfirmDiscard(true); return }
    onClose()
  }
  const touch = () => { setDirty(true); setConfirmDiscard(false) }

  useModalDialog(open, modalRef, attemptClose)

  if (!open) return null

  const toggleMember = (botId: string) => {
    if (botId === leadBotId) return
    touch()
    setMemberBotIds((prev) =>
      prev.includes(botId) ? prev.filter((id) => id !== botId) : [...prev, botId],
    )
  }

  const moveMember = (id: string, offset: number) => {
    touch()
    setMemberBotIds((previous) => {
      const from = previous.indexOf(id)
      const to = from + offset
      if (from < 0 || to < 0 || to >= previous.length) return previous
      const result = [...previous]
      result.splice(to, 0, result.splice(from, 1)[0])
      return result
    })
  }

  const handleLeadChange = (nextLeadId: string) => {
    touch()
    setLeadBotId(nextLeadId)
    setMemberBotIds((prev) => (prev.includes(nextLeadId) ? prev : [nextLeadId, ...prev]))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (avatarBusy) return
    const trimmedName = name.trim()
    const normalizedMembers = !leadBotId || memberBotIds.includes(leadBotId) ? memberBotIds : [leadBotId, ...memberBotIds]
    const problems = {
      name: trimmedName ? undefined : 'Give the group a name.',
      members: !leadBotId || normalizedMembers.length === 0 ? 'Add at least one bot.'
        : normalizedMembers.length > 12 ? `A group holds up to 12 bots. Remove ${normalizedMembers.length - 12}.` : undefined,
    }
    setFieldError(problems)
    if (problems.name || problems.members) {
      modalRef.current?.querySelector(problems.name ? '[name="team-name"]' : '.gb-editor-members')?.scrollIntoView({ block: 'center' })
      return
    }

    const bounds = {
      maxDepth: Math.max(1, Math.min(5, Math.trunc(maxDepth))),
      maxAttempts: Math.max(1, Math.min(5, Math.trunc(maxAttempts))),
      maxTokens: DEFAULT_BOUNDS.maxTokens,
      maxDurationMs: Math.max(60_000, Math.min(3_600_000, Math.trunc(maxDurationMs))),
      maxConcurrentTasks: Math.max(1, Math.min(6, Math.trunc(maxConcurrentTasks))),
      maxTasksPerRun: Math.max(2, Math.min(100, Math.trunc(maxTasksPerRun))),
    }

    setSubmitting(true)
    setErrorMsg(null)
    try {
      if (mode === 'create') {
        await onSaveCreate({
          name: trimmedName,
          description: description.trim() || undefined,
          projectId,
          leadBotId,
          memberBotIds: normalizedMembers,
          bounds,
          appearance,
        })
      } else if (initialTeam) {
        await onSaveEdit({
          teamId: initialTeam.id,
          name: trimmedName,
          description: description.trim(),
          ...(projectId === (initialTeam.projectId ?? null) ? {} : { projectId }),
          leadBotId,
          memberBotIds: normalizedMembers,
          bounds,
          appearance,
        })
      }
      onClose()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to save group.'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleArchive = async () => {
    if (!initialTeam || !onArchive) return
    setSubmitting(true)
    setErrorMsg(null)
    try {
      await onArchive(initialTeam.id)
      onClose()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to archive group.'))
    } finally {
      setSubmitting(false)
    }
  }

  const botById = (id: string) => bots.find((bot) => bot.id === id)
  const membersProjectId = sharedProjectId(memberBotIds.map(botById))
  const membersProject = !projectId && membersProjectId ? projects.find((project) => project.projectId === membersProjectId) : undefined
  const others = bots.filter((bot) => !memberBotIds.includes(bot.id))

  return (
    <div
      className="gb-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) attemptClose()
      }}
    >
      <div ref={modalRef} className="gb-modal gb-editor" role="dialog" aria-modal="true" aria-labelledby="team-editor-title">
        <div className="gb-modal-head">
          <strong id="team-editor-title">{mode === 'create' ? 'New group' : 'Edit group'}</strong>
          <IconButton label="Close group editor" onClick={attemptClose}>
            <X size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        </div>

        <form className="gb-editor-form" noValidate onChange={touch} onSubmit={(e) => void handleSubmit(e)}>
          <div className="gb-editor-body">
            <div className="gb-editor-identity">
              <button type="button" className="gb-editor-avatar" aria-label="Change look"
                aria-expanded={lookOpen} onClick={() => setLookOpen((previous) => !previous)}>
                <span className="gb-editor-face">
                  <TeamAvatar appearance={appearance} memberIds={memberBotIds} bots={bots} size={52} />
                </span>
                Change look
              </button>
              <div className="gb-editor-identity-fields">
                <label className="gb-editor-field">
                  Group name
                  <input type="text" name="team-name" data-autofocus value={name} maxLength={120}
                    aria-invalid={Boolean(fieldError.name)} placeholder="e.g. Research and review"
                    onChange={(e) => { setName(e.target.value); setFieldError((previous) => ({ ...previous, name: undefined })) }} />
                </label>
                {fieldError.name && <p role="alert" className="gb-editor-error">{fieldError.name}</p>}
                {mode === 'create' && (
                  <div className="gb-editor-chips">
                    <span className="gb-editor-hint">Start from</span>
                    {TEAM_TEMPLATES.map((template) => (
                      <button key={template.name} type="button" className="gb-btn-outline" title={template.description}
                        onClick={() => {
                          const untouched = (value: string, field: 'name' | 'description') =>
                            !value.trim() || TEAM_TEMPLATES.some((other) => other[field] === value)
                          setName((value) => untouched(value, 'name') ? template.name : value)
                          setDescription((value) => untouched(value, 'description') ? template.description : value)
                          setFieldError((previous) => ({ ...previous, name: undefined }))
                        }}>
                        {template.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {lookOpen && <TeamAvatarEditor appearance={appearance} onChange={(next) => { touch(); setAppearance(next) }} onBusyChange={setAvatarBusy} />}

            <section aria-label="Members">
              <div className="gb-editor-heading">
                <h3>Members ({memberBotIds.length})</h3>
                <span className="gb-editor-hint">Bots reply from top to bottom</span>
              </div>
              <ul className="gb-editor-members">
                {memberBotIds.map((id, index) => {
                  const bot = botById(id)
                  const label = bot?.name ?? id
                  const isLead = id === leadBotId
                  const unattended = bot && (bot.permission === 'auto' || bot.permission === 'full-access')
                  const routing = routings[id]
                  const routed = routing && routedModel(routing)
                  const modelId = routed?.modelId ?? bot?.modelId
                  const model = !modelId || modelId === 'none' ? 'no model chosen' : routed ? routed.label : formatModelDisplayName(modelId)
                  const effort = routed?.effort ?? bot?.effort
                  const choice = `${model}${effort && effort !== 'none' ? ` · ${formatEffortLabel(effort)} effort` : ''}${routed?.fast ? ' · Fast' : ''}`
                  return (
                    <li key={id} className="gb-editor-member">
                      {bot ? <BotAvatar config={bot.avatar} status="idle" size={32} /> : <span />}
                      <div className="gb-editor-member-label">
                        <strong title={label}>{label}</strong>
                        {bot
                          ? <small className="gb-muted">{formatProviderLabel(routed?.runtimeId ?? bot.runtimeId)} · {choice} · {permissionName(bot.permission, bot.runtimeId)[0]}</small>
                          : <small className="gb-muted">This bot is no longer available</small>}
                        {unattended && <small className="gb-editor-unattended">Acts on its own, without asking</small>}
                      </div>
                      <div className="gb-editor-member-actions">
                        <button type="button" className="gb-btn-outline gb-editor-lead" aria-pressed={isLead}
                          aria-label={isLead ? `${label} leads the group` : `Make ${label} the lead`}
                          title="The lead plans group runs and writes the summary" onClick={() => handleLeadChange(id)}>
                          {isLead ? 'Lead' : 'Make lead'}
                        </button>
                        <IconButton label={`Move ${label} up`} title="Reply earlier" disabled={index === 0} onClick={() => moveMember(id, -1)}>
                          <ArrowUp size={ICON_SIZE.xs} aria-hidden="true" />
                        </IconButton>
                        <IconButton label={`Move ${label} down`} title="Reply later" disabled={index === memberBotIds.length - 1} onClick={() => moveMember(id, 1)}>
                          <ArrowDown size={ICON_SIZE.xs} aria-hidden="true" />
                        </IconButton>
                        <IconButton label={`Remove ${label}`} title={isLead ? 'Choose another lead first' : 'Remove'} disabled={isLead} onClick={() => toggleMember(id)}>
                          <X size={ICON_SIZE.xs} aria-hidden="true" />
                        </IconButton>
                      </div>
                    </li>
                  )
                })}
              </ul>
              {fieldError.members && <p role="alert" className="gb-editor-error">{fieldError.members}</p>}
              {others.length > 0 && (
                <div className="gb-editor-chips" role="group" aria-label="Add a bot" style={{ marginTop: 'var(--gb-space-3)' }}>
                  <span className="gb-editor-hint">Add</span>
                  {others.map((bot) => (
                    <button key={bot.id} type="button" className="gb-btn-outline" aria-label={`Add ${bot.name}`}
                      onClick={() => {
                        toggleMember(bot.id)
                        if (!leadBotId) handleLeadChange(bot.id)
                        setFieldError((previous) => ({ ...previous, members: undefined }))
                      }}>
                      <BotAvatar config={bot.avatar} status="idle" size={20} />
                      {bot.name}
                    </button>
                  ))}
                </div>
              )}
            </section>

            <details className="gb-editor-section">
              <summary>Purpose and project <span>{description || 'Optional'}</span></summary>
              <div className="gb-editor-section-body">
                <label className="gb-editor-field">
                  What this group is for
                  <textarea value={description} rows={2} maxLength={1000} onChange={(e) => setDescription(e.target.value)} />
                </label>
                {projects.length > 0 && (
                  <label className="gb-editor-field">
                    Project
                    <select value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value || null)}>
                      <option value="">No project</option>
                      {projects.map((project) => <option key={project.projectId} value={project.projectId}>{project.name}</option>)}
                    </select>
                    {membersProject && <span className="gb-editor-hint">
                      Every member is in {membersProject.name}.{' '}
                      <button type="button" className="gb-btn gb-btn-outline gb-btn-sm" onClick={() => setProjectId(membersProject.projectId)}>Use {membersProject.name}</button>
                    </span>}
                  </label>
                )}
              </div>
            </details>

            <details className="gb-editor-section">
              <summary>Group run limits <span>{maxConcurrentTasks} at once</span></summary>
              <div className="gb-editor-section-body gb-editor-grid">
                {([
                  ['Bots working at once', maxConcurrentTasks, setMaxConcurrentTasks, 1, 6],
                  // A run needs the lead's plan and at least one step after it.
                  ['Steps per run', maxTasksPerRun, setMaxTasksPerRun, 2, 100],
                  ['Tries per step', maxAttempts, setMaxAttempts, 1, 5],
                  ['Hand-off depth', maxDepth, setMaxDepth, 1, 5],
                  ['Stop a run after (minutes)', Math.round(maxDurationMs / 60_000), (minutes: number) => setMaxDurationMs(minutes * 60_000), 1, 60],
                ] as const).map(([label, value, set, min, max]) => (
                  <label key={label} className="gb-editor-field">
                    {label}
                    <input type="number" min={min} max={max} value={value} onChange={(e) => set(Number(e.target.value))}
                      onBlur={() => set(Math.max(min, Math.min(max, Math.trunc(value))))} />
                    {(value < min || value > max) && <span className="gb-editor-hint" role="status">From {min} to {max}.</span>}
                    {min > 1 && <span className="gb-editor-hint">At least {min}: the lead's plan and one step.</span>}
                  </label>
                ))}
              </div>
            </details>
          </div>

          <div className="gb-editor-foot">
            {errorMsg && <p role="alert" className="gb-editor-error">{errorMsg}</p>}
            {confirmDiscard ? (
              <div role="alert" className="gb-editor-discard">
                <span>Discard unsaved changes?</span>
                <div className="gb-editor-chips">
                  <button type="button" className="gb-btn-outline" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
                  <button type="button" className="gb-btn-outline gb-btn-danger" onClick={onClose}>Discard</button>
                </div>
              </div>
            ) : <>
            {mode === 'edit' && initialTeam && onArchive && (
              <div className="gb-editor-foot-start">
                {confirmArchive ? (
                  <>
                    {/* Keep group takes Archive group's place, so the second click of a double-click lands on it. */}
                    <button type="button" className="gb-btn-outline" disabled={submitting} autoFocus onClick={() => setConfirmArchive(false)}>
                      Keep group
                    </button>
                    <button type="button" className="gb-btn-outline gb-btn-danger" disabled={submitting}
                      onClick={event => { if (event.detail > 1) return; void handleArchive() }}>
                      Confirm archive
                    </button>
                  </>
                ) : (
                  <button type="button" className="gb-btn-outline" disabled={submitting} onClick={() => setConfirmArchive(true)}>
                    Archive group
                  </button>
                )}
              </div>
            )}
            <button type="button" className="gb-btn-outline" onClick={attemptClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="gb-btn-accent" disabled={submitting || avatarBusy}>
              {submitting ? 'Saving...' : mode === 'create' ? 'Create group' : 'Save group'}
            </button>
            </>}
          </div>
        </form>
      </div>
    </div>
  )
}

/** The project every given bot belongs to, or null when they differ or have none. */
function sharedProjectId(members: readonly (WorkspaceBot | undefined)[]): string | null {
  const ids = new Set(members.map((bot) => bot?.projectId ?? null))
  return ids.size === 1 ? [...ids][0] ?? null : null
}
