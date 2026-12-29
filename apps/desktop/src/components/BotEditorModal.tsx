import { errorText } from '../state/userText.ts'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import { EMPTY_PROVIDER_CATALOG, carryChoices, matchProviderModel, projectForFolder, providerModelLabel, providerSetup, resolveProviderEntry, type LiveProviderCatalog } from '../state/providerCatalog.ts'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { AVATAR_COLOR_PALETTE, avatarPresets } from '@ghost-bot/avatar/presets'
import type { AvatarConfig, AvatarEyeStyle, PresetAvatarConfig } from '@ghost-bot/avatar/presets'
import type { CreateBotInput, RuntimeSnapshot, UpdateBotInput } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { Cpu, Dices, Folder, FolderOpen, RefreshCw, ShieldCheck, Upload } from 'lucide-react'
import { MOCK_MODELS } from '../data/mockWorkspace.ts'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { PERMISSION_ORDER, formatEffortLabel, permissionName } from './ChatComposer.tsx'
import { DeleteBotAsk, DiscardAsk, EditorFrame, EditorRow, FacePicker, ProjectPick, Unattended } from './EditorParts.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { ModelPicker } from './ModelPicker.tsx'

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const
const EYES: readonly AvatarEyeStyle[] = ['classic', 'round', 'happy', 'sleepy']

const DEFAULT_PRESET_AVATAR: PresetAvatarConfig = {
  kind: 'preset',
  shape: 'ghost',
  color: '#418D79',
  eyes: 'classic',
  rotation: 0,
  animation: true,
}

export interface BotEditorModalProps {
  open: boolean
  mode: 'create' | 'edit'
  initialBot: WorkspaceBot | null
  projects?: ProjectEntry[]
  initialProjectId?: string | null
  isMockMode?: boolean
  runtimeSnapshot?: RuntimeSnapshot | null
  providerCatalog?: LiveProviderCatalog
  canPickWorkspace: boolean
  canImportSvg: boolean
  /** The default from Settings, used for a new bot. */
  defaultPermission?: PermissionMode
  /** Opens with this part of the form shown and focused. */
  focus?: 'project'
  onSaveCreate: (input: CreateBotInput) => Promise<void>
  onSaveEdit: (input: UpdateBotInput) => Promise<void>
  onDuplicate?: (id: string) => Promise<void>
  onDelete?: (id: string) => Promise<void>
  /** How many conversations deleting the bot loses; asked when Delete is pressed. */
  countConversations?: (id: string) => Promise<number>
  /** Groups the bot is a member of, named in the delete warning. */
  groupNames?: string[]
  onImportSvg: (rawSvg: string, label?: string) => Promise<{ svgDataUrl: string; label?: string }>
  onPickWorkspace: () => Promise<string | null>
  onClose: () => void
}

const PROJECT_BOT_TEMPLATES: readonly {
  label: string
  name: string
  description: string
  instructions: string
  shape: PresetAvatarConfig['shape']
  color: string
}[] = [
  {
    label: 'Dev',
    name: 'Developer',
    description: 'Implement features, debug, and keep tests green',
    instructions: 'Inspect the repository, write clean minimal diffs, and verify changes with targeted tests.',
    shape: 'developer',
    color: '#7765CF',
  },
  {
    label: 'Design',
    name: 'UI Designer',
    description: 'Refine layout, interaction polish, and accessibility',
    instructions: 'Focus on visual hierarchy, consistent tokens, keyboard navigation, and responsive UI.',
    shape: 'creative',
    color: '#E89042',
  },
  {
    label: 'Test',
    name: 'QA & Test',
    description: 'Verify flows, edge cases, and regression coverage',
    instructions: 'Design targeted test cases, check boundary conditions, and summarize real vs offline evidence.',
    shape: 'security',
    color: '#418D79',
  },
]

/** What a new bot can run on; a retired one is listed only for a bot that still uses it. */
const RUNTIMES: readonly { id: CreateBotInput['runtimeId']; label: string; detail: string; retired?: true }[] = [
  { id: 'mock-offline', label: 'Local Sandbox', detail: 'Offline demo' },
  { id: 'codex', label: 'Codex', detail: 'ChatGPT subscription' },
  { id: 'claude-plan', label: 'Claude', detail: 'Your Claude plan, via Claude Code' },
  { id: 'antigravity-acp', label: 'Antigravity', detail: 'Google AI subscription' },
  { id: 'openclaw', label: 'OpenClaw Gateway', detail: 'Local gateway', retired: true },
  { id: 'ollama', label: 'Ollama', detail: 'Local', retired: true },
  { id: 'claude-api', label: 'Claude API', detail: 'Anthropic API key, billed separately', retired: true },
  { id: 'gemini-api', label: 'Gemini API', detail: 'Google API key', retired: true },
  { id: 'kimi-acp', label: 'Kimi Code', detail: 'Kimi Code ACP', retired: true },
  { id: 'lmstudio', label: 'LM Studio', detail: 'Local', retired: true },
  { id: 'llamacpp', label: 'llama.cpp Server', detail: 'Local', retired: true },
  { id: 'openrouter', label: 'OpenRouter API', detail: 'API key, billed separately', retired: true },
]

export function BotEditorModal({
  open,
  mode,
  initialBot,
  projects = [],
  initialProjectId = null,
  isMockMode = false,
  runtimeSnapshot = null,
  providerCatalog = EMPTY_PROVIDER_CATALOG,
  canPickWorkspace,
  canImportSvg,
  defaultPermission = 'ask-approval',
  focus,
  onSaveCreate,
  onSaveEdit,
  onDuplicate,
  onDelete,
  countConversations,
  groupNames = [],
  onImportSvg,
  onPickWorkspace,
  onClose,
}: BotEditorModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null)
  const svgInput = useRef<HTMLInputElement | null>(null)
  const initKeyRef = useRef<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [instructions, setInstructions] = useState('')
  const [runtimeId, setRuntimeId] = useState<CreateBotInput['runtimeId']>('mock-offline')
  const [modelId, setModelId] = useState<string>(MOCK_MODELS[0].id)
  const [effort, setEffort] = useState<string>('medium')
  const [permission, setPermission] = useState<PermissionMode>(
    'ask-approval',
  )
  const [workspacePath, setWorkspacePath] = useState('~')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<AvatarConfig>(DEFAULT_PRESET_AVATAR)
  const [nameError, setNameError] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [lostChats, setLostChats] = useState<number | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      initKeyRef.current = null
      return
    }
    const nextInitKey = `${mode}:${initialBot?.id ?? 'new'}:${initialProjectId ?? ''}`
    if (initKeyRef.current === nextInitKey) return
    initKeyRef.current = nextInitKey

    if (mode === 'edit' && initialBot) {
      setName(initialBot.name)
      setDescription(initialBot.description ?? '')
      setInstructions(initialBot.instructions)
      setRuntimeId(RUNTIMES.find((item) => item.id === initialBot.runtimeId)?.id ?? 'mock-offline')
      setModelId(initialBot.modelId)
      setEffort(initialBot.effort?.trim() || 'medium')
      setPermission(initialBot.permission)
      setWorkspacePath(initialBot.workspacePath)
      setProjectId(initialBot.projectId ?? null)
      setAvatar(initialBot.avatar)
    } else {
      const targetProject = initialProjectId
        ? projects.find((p) => p.projectId === initialProjectId)
        : undefined
      const preferCodex =
        !isMockMode &&
        runtimeSnapshot?.runtimeMode === 'codex' &&
        runtimeSnapshot.models.length > 0
      setName('')
      setDescription('')
      setInstructions('')
      // Outside the offline demo never start a new bot on the demo runtime.
      setRuntimeId(preferCodex ? 'codex' : isMockMode ? 'mock-offline' : 'claude-plan')
      setModelId(preferCodex ? runtimeSnapshot.models[0].id : isMockMode ? MOCK_MODELS[0].id : 'sonnet')
      setEffort('medium')
      setPermission(defaultPermission)
      setProjectId(targetProject?.projectId ?? null)
      setWorkspacePath(targetProject?.path ?? '~')
      setAvatar(DEFAULT_PRESET_AVATAR)
    }
    setNameError(null)
      setDirty(false)
      setConfirmDiscard(false)
      setConfirmDelete(false)
      setLostChats(null)
      setSubmitting(false)
      setErrorMsg(null)
    }, [open, mode, initialBot, initialProjectId])

  const attemptClose = () => {
    if (submitting) return
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true)
      return
    }
    onClose()
  }

  useModalDialog(open, modalRef, attemptClose)
  useEffect(() => {
    if (!open || focus !== 'project') return
    // After the dialog has put the focus on its first field.
    const timer = window.setTimeout(() => {
      const row = modalRef.current?.querySelector<HTMLElement>('.gb-editor-project button')
      row?.scrollIntoView({ block: 'nearest' })
      row?.focus()
    }, 50)
    return () => window.clearTimeout(timer)
  }, [open, focus])

  if (!open) return null

  const presetAvatar: PresetAvatarConfig =
    avatar.kind === 'custom' ? DEFAULT_PRESET_AVATAR : avatar

  const updatePreset = (patch: Partial<PresetAvatarConfig>) => {
    setDirty(true)
    setConfirmDiscard(false)
    setAvatar({ ...presetAvatar, kind: 'preset', ...patch })
  }

  const handleRandomize = () => {
    const randPreset = avatarPresets[Math.floor(Math.random() * avatarPresets.length)]
    const randColor = AVATAR_COLOR_PALETTE[Math.floor(Math.random() * AVATAR_COLOR_PALETTE.length)]
    const eyeOptions: AvatarEyeStyle[] = ['classic', 'round', 'happy', 'sleepy']
    const randEyes = eyeOptions[Math.floor(Math.random() * eyeOptions.length)]
    const randRot = Math.floor(Math.random() * 31) - 15
    updatePreset({
      shape: randPreset.id,
      color: randColor,
      eyes: randEyes,
      rotation: randRot,
    })
  }

  const handleResetAvatar = () => {
    setDirty(true)
    setAvatar(DEFAULT_PRESET_AVATAR)
  }

  const handleSvgFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setErrorMsg(null)
    if (file.size > 32 * 1024) {
      setErrorMsg('SVG file exceeds the 32 KB limit.')
      return
    }
    setSubmitting(true)
    try {
      const rawSvg = await file.text()
      const res = await onImportSvg(rawSvg, file.name.slice(0, 60))
      setDirty(true)
      setAvatar({ kind: 'custom', svgDataUrl: res.svgDataUrl, label: res.label })
    } catch (err) {
      setErrorMsg(errorText(err, 'Custom SVG import failed'))
    } finally {
      setSubmitting(false)
    }
  }

  const entryFor = (id: string) => resolveProviderEntry(id, isMockMode, runtimeSnapshot, providerCatalog)
  const entry = entryFor(runtimeId)
  // Antigravity bots can hold an id it no longer offers; they move to its first model, others keep theirs until another is picked.
  const model = matchProviderModel(entry, modelId) ?? (runtimeId === 'antigravity-acp' ? entry.models[0] : undefined)
  const efforts = model?.efforts ?? []
  const shownEffort = !efforts.length || efforts.includes(effort) ? effort : model?.defaultEffort ?? (efforts.includes('medium') ? 'medium' : efforts[0]!)
  const allowedPermissions = mode === 'create' && runtimeId === 'antigravity-acp'
    ? entry.allowedPermissions.filter(p => p !== 'workspace')
    : entry.allowedPermissions
  // An unavailable provider reports no modes at all: keep the bot's own instead of showing (and saving) Read Only.
  const shownPermission = !allowedPermissions.length || allowedPermissions.includes(permission) ? permission : 'read-only'
  // Bypass only shows for a bot that already has it.
  const permissionModes = PERMISSION_ORDER.filter(value => value === 'full-access'
    ? permission === 'full-access' || (initialBot?.permission === 'full-access' && allowedPermissions.includes(value))
    : value === 'read-only' || value === shownPermission || allowedPermissions.includes(value))
  const runtimes = RUNTIMES.filter(({ id, retired }) => id === runtimeId || id === initialBot?.runtimeId
    || (!retired && (isMockMode ? id === 'mock-offline' || id === 'codex' : id !== 'mock-offline')))
  const touch = () => { setDirty(true); setConfirmDiscard(false) }

  const changeRuntime = (value: string) => {
    const next = RUNTIMES.find((item) => item.id === value)?.id
    if (!next) return
    touch()
    setRuntimeId(next)
    const kept = carryChoices(entryFor(next), { modelId, effort, permission }, next === 'claude-plan' ? 'sonnet' : undefined,
      // Codex never offers these two, also while it cannot say what it offers.
      next === 'codex' ? ['auto', 'full-access'] : mode === 'create' && next === 'antigravity-acp' ? ['workspace'] : [])
    setModelId(kept.modelId)
    setEffort(kept.effort)
    setPermission(kept.permission)
  }

  const applyTemplate = (tpl: typeof PROJECT_BOT_TEMPLATES[number]) => {
    setNameError(null)
    const keep = (field: 'name' | 'description' | 'instructions') => (typed: string) =>
      !typed.trim() || PROJECT_BOT_TEMPLATES.some((other) => other[field] === typed) ? tpl[field] : typed
    setName(keep('name'))
    setDescription(keep('description'))
    setInstructions(keep('instructions'))
    updatePreset({ shape: tpl.shape, color: tpl.color })
  }

  const handleSubmit = async () => {
    const trimmedName = name.trim()
    setNameError(trimmedName ? null : 'Give the bot a name.')
    if (!trimmedName) {
      modalRef.current?.querySelector<HTMLInputElement>('[name="bot-name"]')?.focus()
      return
    }
    if (runtimeId === 'antigravity-acp' && !model) {
      setErrorMsg('Connect Antigravity in Settings before saving this runtime.')
      return
    }
    const fields = {
      name: trimmedName, description: description.trim(), instructions: instructions.trim(), avatar, runtimeId,
      modelId: model?.id ?? modelId, effort: shownEffort, permission: shownPermission,
    }
    setSubmitting(true)
    setErrorMsg(null)
    try {
      if (mode === 'create') await onSaveCreate({ ...fields, workspacePath, projectId })
      else if (initialBot) {
        await onSaveEdit({
          id: initialBot.id,
          patch: {
            ...fields,
            ...(workspacePath === initialBot.workspacePath ? {} : { workspacePath }),
            ...(projectId === (initialBot.projectId ?? null) ? {} : { projectId }),
          },
        })
      }
      onClose()
    } catch (err) {
      setErrorMsg(errorText(err, 'Failed to save bot'))
    } finally {
      setSubmitting(false)
    }
  }

  const duplicate = () => {
    if (!initialBot || !onDuplicate) return
    setSubmitting(true)
    void onDuplicate(initialBot.id).then(() => onClose())
      .catch((err) => setErrorMsg(errorText(err, 'Duplicate failed'))).finally(() => setSubmitting(false))
  }

  const folder = workspacePath === '~' ? 'your home folder' : workspacePath.split(/[\\/]/).filter(Boolean).at(-1) ?? workspacePath
  const picked = avatar.kind === 'custom' ? null : presetAvatar

  return <EditorFrame title={mode === 'create' ? 'New bot' : 'Edit bot'} label={mode === 'create' ? 'New bot' : 'Edit bot'}
    modalRef={modalRef} busy={submitting} onClose={attemptClose} onSubmit={() => void handleSubmit()}
    look={<>
      <div className="gb-editor-preview">
        <BotAvatar config={avatar} size={92} motion={{ id: 'editor', as: 'full' }} label="Bot avatar live preview" />
        <span>
          <IconButton label="Surprise me" onClick={handleRandomize}><Dices {...icon} /></IconButton>
          <IconButton label="Import SVG" disabled={!canImportSvg} onClick={() => svgInput.current?.click()}><Upload {...icon} /></IconButton>
          <IconButton label="Reset look" onClick={handleResetAvatar}><RefreshCw {...icon} /></IconButton>
        </span>
        <input ref={svgInput} type="file" accept=".svg,image/svg+xml" hidden aria-label="Import custom SVG avatar" onChange={(e) => void handleSvgFileChange(e)} />
      </div>
      <FacePicker base={presetAvatar} picked={picked} onPick={updatePreset} />
      <div className="gb-seg gb-editor-eyes" role="group" aria-label="Eyes">
        {EYES.map((eyes) => <button key={eyes} type="button" aria-label={`Eyes: ${eyes}`} title={eyes[0]!.toUpperCase() + eyes.slice(1)}
          aria-pressed={picked?.eyes === eyes} onClick={() => updatePreset({ eyes })}>
          <BotAvatar config={{ ...presetAvatar, eyes, rotation: 0, animation: false }} size={48} /></button>)}
      </div>
      <label className="gb-editor-tilt">Tilt<input type="range" min={-20} max={20} value={presetAvatar.rotation} title={`${presetAvatar.rotation}°`}
        onChange={(e) => updatePreset({ rotation: Number(e.target.value) })} /></label>
      <label className="gb-editor-toggle">Animate<input type="checkbox" role="switch" checked={presetAvatar.animation} onChange={(e) => updatePreset({ animation: e.target.checked })} /></label>
    </>}
    starts={mode === 'create' && PROJECT_BOT_TEMPLATES.map((tpl) => <button key={tpl.label} type="button" className="gb-chip" title={tpl.description} onClick={() => applyTemplate(tpl)}>
      <BotAvatar config={{ ...DEFAULT_PRESET_AVATAR, shape: tpl.shape, color: tpl.color, animation: false }} size={18} />{tpl.label}</button>)}
    foot={<>
      {errorMsg && <p role="alert" className="gb-editor-error">{errorMsg}</p>}
      {confirmDiscard ? <DiscardAsk onKeep={() => setConfirmDiscard(false)} onDiscard={onClose} /> : <>
        <span className="gb-editor-foot-start">
          {mode === 'edit' && initialBot && onDuplicate && <button type="button" className="gb-btn-quiet" disabled={submitting} onClick={duplicate}>Duplicate</button>}
          {mode === 'edit' && initialBot && onDelete && <button type="button" className="gb-btn-quiet danger" disabled={submitting} onClick={() => {
            setConfirmDelete(true)
            setLostChats(null)
            void countConversations?.(initialBot.id).then(setLostChats).catch(() => {})
          }}>Delete</button>}
        </span>
        <button type="button" className="gb-btn-quiet" onClick={attemptClose}>Cancel</button>
        <button type="submit" className="gb-btn-accent" disabled={submitting}>{submitting ? 'Saving…' : mode === 'create' ? 'Create bot' : 'Save changes'}</button>
      </>}
    </>}
    dialogs={confirmDelete && initialBot && onDelete && <DeleteBotAsk name={initialBot.name} conversations={lostChats} groups={groupNames}
      onDelete={async () => { await onDelete(initialBot.id); onClose() }} onClose={() => setConfirmDelete(false)} />}>
    <label className="gb-editor-field">Name
      <input type="text" name="bot-name" data-autofocus maxLength={60} value={name} aria-invalid={Boolean(nameError)} placeholder="e.g. Security Auditor"
        onChange={(e) => { touch(); setName(e.target.value); setNameError(null) }} />
      {nameError && <span role="alert" className="gb-editor-error">{nameError}</span>}
    </label>
    <label className="gb-editor-field">Role in one line
      <input type="text" maxLength={160} value={description} placeholder="e.g. Reviews code for security problems" onChange={(e) => { touch(); setDescription(e.target.value) }} />
    </label>
    <label className="gb-editor-field">How it should work
      <textarea rows={4} maxLength={4000} value={instructions} placeholder="e.g. Check the code before answering, keep changes small, say what you did not test."
        onChange={(e) => { touch(); setInstructions(e.target.value) }} />
    </label>
    <div className="gb-editor-rows">
      <EditorRow icon={Cpu} title="Model" note={RUNTIMES.find((item) => item.id === runtimeId)?.label} noteTitle={entry.detail}>
        <ModelPicker
          provider={{ value: runtimeId, label: entry.label, onChange: changeRuntime, options: runtimes.map(({ id, label, detail }) => {
            const { ready } = entryFor(id)
            return { value: id, label, detail, badge: ready ? 'Ready' : 'Offline', dotState: ready ? 'ready' : 'off' }
          }) }}
          model={{ value: model?.id ?? '', label: model?.label ?? (entry.models.length ? `${modelId} (not offered now)` : providerModelLabel(entry, modelId)),
            options: entry.models.map((item) => ({ value: item.id, label: item.label })), emptyMessage: entry.detail, onChange: (value) => { touch(); setModelId(value) } }}
          effort={{ value: shownEffort, label: formatEffortLabel(shownEffort), defaultValue: model?.defaultEffort,
            options: efforts.map((value) => ({ value, label: formatEffortLabel(value) })), onChange: (value) => { touch(); setEffort(value) } }}
          setup={isMockMode || entry.ready ? undefined : providerSetup(entry)} />
      </EditorRow>
      <EditorRow icon={ShieldCheck} title="Permission" note={permissionName(shownPermission, runtimeId)[1]} noteTitle={permissionName(shownPermission, runtimeId)[1]}>
        <span className="gb-seg" role="group" aria-label="Permission">{permissionModes.map((value) => <button key={value} type="button" title={permissionName(value, runtimeId)[1]}
          aria-pressed={value === shownPermission} onClick={() => { touch(); setPermission(value) }}>{permissionName(value, runtimeId)[0]}</button>)}</span>
      </EditorRow>
      {(shownPermission === 'auto' || shownPermission === 'full-access') && <Unattended>This bot acts on its own, without asking you, anywhere on this computer.</Unattended>}
      <div className="gb-editor-project">
        <EditorRow icon={Folder} title="Project" note={`Works in ${folder}`} noteTitle={workspacePath}>
          <ProjectPick projects={projects} value={projectId} none="No project" onChange={(id) => {
            touch()
            setProjectId(id)
            const target = projects.find((project) => project.projectId === id)
            if (target) setWorkspacePath(target.path)
          }} />
          {canPickWorkspace && <IconButton label="Choose another folder" onClick={() => void onPickWorkspace().then((chosen) => {
            if (!chosen) return
            touch()
            setWorkspacePath(chosen)
            setProjectId(projectForFolder(projects, chosen, projectId))
          }).catch((err) => setErrorMsg(errorText(err, 'The folder could not be opened')))}><FolderOpen {...icon} /></IconButton>}
        </EditorRow>
      </div>
    </div>
  </EditorFrame>
}
