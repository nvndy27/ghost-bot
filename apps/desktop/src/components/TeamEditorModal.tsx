import { errorText } from '../state/userText.ts'
import { TeamAvatarEditor } from './TeamAvatarEditor.tsx'
import { useEffect, useRef, useState } from 'react'
import type { CreateTeamIpcInput, TeamAppearance, TeamMemberRoutingDto, TeamRecordDto, UpdateTeamIpcInput } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import type { RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import { ChevronDown, ChevronRight, Crown, Folder, GripVertical, Minus, Plus, Users, X } from 'lucide-react'
import { formatProviderLabel } from '@ghost-bot/shared-types/runtime'
import { formatModelDisplayName } from '../state/modelDisplayName.ts'
import { resolveProviderEntry, type LiveProviderCatalog } from '../state/providerCatalog.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { formatEffortLabel } from './ChatComposer.tsx'
import { DiscardAsk, EditorFrame, EditorRow, PermissionMenu, ProjectPick, Unattended } from './EditorParts.tsx'
import { routedModel } from '../state/teamRouting.ts'
import { TeamAvatar } from './TeamAvatar.tsx'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

export interface TeamEditorModalProps {
  open: boolean
  mode: 'create' | 'edit'
  initialTeam: TeamRecordDto | null
  projects?: ProjectEntry[]
  initialProjectId?: string | null
  bots: WorkspaceBot[]
  isMockMode: boolean
  runtimeSnapshot: RuntimeSnapshot | null
  providerCatalog: LiveProviderCatalog
  /** Saved at once: a permission belongs to the bot, not to this group. */
  onPermissionChange: (botId: string, permission: PermissionMode) => Promise<void>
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
  isMockMode,
  runtimeSnapshot,
  providerCatalog,
  onPermissionChange,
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
  const [limitsOpen, setLimitsOpen] = useState(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const [savingPermission, setSavingPermission] = useState<string | null>(null)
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
    setLimitsOpen(false)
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

  const moveMember = (id: string, to: number) => {
    touch()
    setMemberBotIds((previous) => {
      const from = previous.indexOf(id)
      if (from < 0 || to < 0 || to >= previous.length || from === to) return previous
      const result = [...previous]
      result.splice(to, 0, result.splice(from, 1)[0])
      return result
    })
  }

  const changePermission = async (botId: string, permission: PermissionMode) => {
    setSavingPermission(botId)
    setErrorMsg(null)
    try { await onPermissionChange(botId, permission) }
    catch (err) { setErrorMsg(errorText(err, 'Permission could not be saved')) }
    finally { setSavingPermission(null) }
  }

  const handleLeadChange = (nextLeadId: string) => {
    touch()
    setLeadBotId(nextLeadId)
    setMemberBotIds((prev) => (prev.includes(nextLeadId) ? prev : [nextLeadId, ...prev]))
  }

  const handleSubmit = async () => {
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

  const alone = memberBotIds.flatMap((id) => { const bot = botById(id); return bot?.permission === 'auto' || bot?.permission === 'full-access' ? [bot.name] : [] })

  return <EditorFrame title={mode === 'create' ? 'New group' : 'Edit group'} label={mode === 'create' ? 'New group' : 'Edit group'}
    modalRef={modalRef} busy={submitting} onClose={attemptClose} onSubmit={() => void handleSubmit()}
    look={<>
      <div className="gb-editor-preview"><TeamAvatar appearance={appearance} memberIds={memberBotIds} bots={bots} size={92} /></div>
      <TeamAvatarEditor appearance={appearance} onChange={(next) => { touch(); setAppearance(next) }} onBusyChange={setAvatarBusy} />
    </>}
    starts={mode === 'create' && TEAM_TEMPLATES.map((template) => <button key={template.name} type="button" className="gb-chip" title={template.description}
      onClick={() => {
        touch()
        const untouched = (value: string, field: 'name' | 'description') => !value.trim() || TEAM_TEMPLATES.some((other) => other[field] === value)
        setName((value) => untouched(value, 'name') ? template.name : value)
        setDescription((value) => untouched(value, 'description') ? template.description : value)
        setFieldError((previous) => ({ ...previous, name: undefined }))
      }}>{template.name}</button>)}
    foot={<>
      {errorMsg && <p role="alert" className="gb-editor-error">{errorMsg}</p>}
      {confirmDiscard ? <DiscardAsk onKeep={() => setConfirmDiscard(false)} onDiscard={onClose} /> : <>
        {mode === 'edit' && initialTeam && onArchive && <span className="gb-editor-foot-start">
          {confirmArchive ? <>
            {/* Keep group takes Archive group's place, so the second click of a double-click lands on it. */}
            <button type="button" className="gb-btn" disabled={submitting} autoFocus onClick={() => setConfirmArchive(false)}>Keep group</button>
            <button type="button" className="gb-btn gb-btn-danger-fill" disabled={submitting} onClick={event => { if (event.detail > 1) return; void handleArchive() }}>Confirm archive</button>
          </> : <button type="button" className="gb-btn-quiet" disabled={submitting} onClick={() => setConfirmArchive(true)}>Archive group</button>}
        </span>}
        <button type="button" className="gb-btn-quiet" onClick={attemptClose} disabled={submitting}>Cancel</button>
        <button type="submit" className="gb-btn-accent" disabled={submitting || avatarBusy}>{submitting ? 'Saving…' : mode === 'create' ? 'Create group' : 'Save group'}</button>
      </>}
    </>}>
    <label className="gb-editor-field">Group name
      <input type="text" name="team-name" data-autofocus value={name} maxLength={120} aria-invalid={Boolean(fieldError.name)} placeholder="e.g. Research and review"
        onChange={(e) => { touch(); setName(e.target.value); setFieldError((previous) => ({ ...previous, name: undefined })) }} />
      {fieldError.name && <span role="alert" className="gb-editor-error">{fieldError.name}</span>}
    </label>
    <label className="gb-editor-field">What it is for
      <input type="text" value={description} maxLength={1000} placeholder="Optional" onChange={(e) => { touch(); setDescription(e.target.value) }} />
    </label>
    <section aria-label="Members">
      <div className="gb-editor-heading"><h2>Members</h2><span className="gb-editor-hint">Reply from top to bottom</span></div>
      <ol className="gb-editor-members">
        {memberBotIds.map((id, index) => {
          const bot = botById(id)
          const label = bot?.name ?? id
          const isLead = id === leadBotId
          const routing = routings[id]
          const routed = routing && routedModel(routing)
          const modelId = routed?.modelId ?? bot?.modelId
          const model = !modelId || modelId === 'none' ? 'no model chosen' : routed ? routed.label : formatModelDisplayName(modelId)
          const effort = routed?.effort ?? bot?.effort
          const runs = bot ? `${formatProviderLabel(routed?.runtimeId ?? bot.runtimeId)} · ${model}${effort && effort !== 'none' ? ` · ${formatEffortLabel(effort)}` : ''}${routed?.fast ? ' · Fast' : ''}`
            : 'This bot is no longer available'
          return <li key={id} data-dragging={dragging === id || undefined}
            onDragOver={(event) => { if (!dragging) return; event.preventDefault(); if (dragging !== id) moveMember(dragging, index) }}
            onDrop={(event) => event.preventDefault()}>
            <button type="button" className="gb-editor-grip" draggable aria-label={`Move ${label}, ${index + 1} of ${memberBotIds.length}; use Up and Down`} title="Drag to reorder"
              onDragStart={(event) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', label); setDragging(id) }}
              onDragEnd={() => setDragging(null)}
              onKeyDown={(event) => {
                const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
                if (step) { event.preventDefault(); moveMember(id, index + step) }
              }}><GripVertical {...icon} />{index + 1}</button>
            {bot ? <BotAvatar config={bot.avatar} status="idle" size={24} /> : <span />}
            <span className="gb-editor-row-text"><span title={label}>{label}</span><small title={runs}>{runs}</small></span>
            {bot ? <PermissionMenu name={label} runtimeId={bot.runtimeId} value={bot.permission} disabled={savingPermission === id}
              modes={resolveProviderEntry(bot.runtimeId, isMockMode, runtimeSnapshot, providerCatalog).allowedPermissions}
              onChange={(permission) => void changePermission(id, permission)} /> : <span />}
            <button type="button" className="gb-icon-btn gb-editor-lead" aria-pressed={isLead} aria-label={isLead ? `${label} leads the group` : `Make ${label} the lead`}
              title={isLead ? 'Lead: plans group runs and writes the summary' : 'Make lead'} onClick={() => handleLeadChange(id)}><Crown {...icon} />{isLead && 'Lead'}</button>
            <IconButton label={isLead ? 'Choose another lead first' : `Remove ${label}`} disabled={isLead} onClick={() => toggleMember(id)}><X {...icon} /></IconButton>
          </li>
        })}
      </ol>
      {fieldError.members && <p role="alert" className="gb-editor-error">{fieldError.members}</p>}
      <div className="gb-editor-add" role="group" aria-label="Add a bot">
        {others.map((bot) => <button key={bot.id} type="button" className="gb-chip" aria-label={`Add ${bot.name}`} onClick={() => {
          toggleMember(bot.id)
          if (!leadBotId) handleLeadChange(bot.id)
          setFieldError((previous) => ({ ...previous, members: undefined }))
        }}><Plus size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /><BotAvatar config={bot.avatar} status="idle" size={18} />{bot.name}</button>)}
        {alone.length > 0 && <Unattended>{alone.join(', ')} {alone.length === 1 ? 'acts on its own' : 'act on their own'}, without asking</Unattended>}
      </div>
    </section>
    <div className="gb-editor-rows gb-editor-rows--sm">
      {projects.length > 0 && <EditorRow icon={Folder} title="Project" note={membersProject && <>Every member is in {membersProject.name}.{' '}
        <button type="button" className="gb-link" onClick={() => { touch(); setProjectId(membersProject.projectId) }}>Use it</button></>}>
        <ProjectPick projects={projects} value={projectId} none="No project" onChange={(id) => { touch(); setProjectId(id) }} />
      </EditorRow>}
      <button type="button" className="gb-editor-row" aria-expanded={limitsOpen} onClick={() => setLimitsOpen(!limitsOpen)}>
        <Users {...icon} /><span className="gb-editor-row-text">Run limits</span>{!limitsOpen && <small>{maxConcurrentTasks} at once</small>}
        {limitsOpen ? <ChevronDown {...icon} /> : <ChevronRight {...icon} />}</button>
      {limitsOpen && <div className="gb-editor-limits">
        <Limit label="Bots working at once" value={maxConcurrentTasks} min={1} max={6} onChange={(value) => { touch(); setMaxConcurrentTasks(value) }} />
        {/* A run needs the lead's plan and at least one step after it. */}
        <Limit label="Steps per run" value={maxTasksPerRun} min={2} max={100} onChange={(value) => { touch(); setMaxTasksPerRun(value) }} />
        <Limit label="Tries per step" value={maxAttempts} min={1} max={5} onChange={(value) => { touch(); setMaxAttempts(value) }} />
        <Limit label="Hand-off depth" value={maxDepth} min={1} max={5} onChange={(value) => { touch(); setMaxDepth(value) }} />
        <Limit label="Stop a run after" unit="minutes" value={Math.round(maxDurationMs / 60_000)} min={1} max={60} step={5} onChange={(value) => { touch(); setMaxDurationMs(value * 60_000) }} />
      </div>}
    </div>
  </EditorFrame>
}

/** A number with Less and More; it can be typed too, and stays inside its range when left. */
function Limit({ label, unit, value, min, max, step = 1, onChange }: { label: string; unit?: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const set = (next: number) => onChange(Math.max(min, Math.min(max, Math.trunc(next))))
  return <div className="gb-editor-limit"><span>{label}</span>{unit && <small>{unit}</small>}
    <span className="gb-stepper" role="group" aria-label={label} title={`From ${min} to ${max}`}>
      <IconButton label="Less" disabled={value <= min} onClick={() => set(value - step)}><Minus {...icon} /></IconButton>
      <input inputMode="numeric" aria-label={unit ? `${label} (${unit})` : label} value={typed ?? value} onChange={(event) => {
        const text = event.target.value.replace(/\D/g, '')
        setTyped(text)
        if (Number(text) >= min && Number(text) <= max) onChange(Number(text))
      }} onBlur={() => { if (typed) set(Number(typed)); setTyped(null) }} />
      <IconButton label="More" disabled={value >= max} onClick={() => set(value + step)}><Plus {...icon} /></IconButton>
    </span>
  </div>
}

/** The project every given bot belongs to, or null when they differ or have none. */
function sharedProjectId(members: readonly (WorkspaceBot | undefined)[]): string | null {
  const ids = new Set(members.map((bot) => bot?.projectId ?? null))
  return ids.size === 1 ? [...ids][0] ?? null : null
}
