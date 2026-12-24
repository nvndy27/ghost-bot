import { formatModelDisplayName } from '../state/modelDisplayName.ts'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import { EMPTY_PROVIDER_CATALOG, resolveProviderEntry, type LiveProviderCatalog } from '../state/providerCatalog.ts'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { AVATAR_COLOR_PALETTE, avatarPresets } from '@ghost-bot/avatar/presets'
import type { AvatarConfig, AvatarEyeStyle, PresetAvatarConfig } from '@ghost-bot/avatar/presets'
import type { CreateBotInput, RuntimeSnapshot, UpdateBotInput } from '@ghost-bot/shared-types/ipc'
import type { ProjectEntry } from '@ghost-bot/shared-types/project-registry'
import { X } from 'lucide-react'
import '../styles/editors.css'
import { MOCK_MODELS } from '../data/mockWorkspace.ts'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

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

function formatEffortOptionLabel(effort: string): string {
  switch (effort.toLowerCase()) {
    case 'none':
      return 'None'
    case 'minimal':
      return 'Minimal'
    case 'low':
      return 'Low'
    case 'medium':
      return 'Medium'
    case 'high':
      return 'High'
    case 'xhigh':
      return 'XHigh'
    case 'max':
      return 'Max'
    case 'ultra':
      return 'Ultra'
    default:
      return effort.charAt(0).toUpperCase() + effort.slice(1)
  }
}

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
  const initKeyRef = useRef<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [instructions, setInstructions] = useState('')
  const [runtimeId, setRuntimeId] = useState<
    | 'mock-offline'
    | 'codex'
    | 'openclaw'
    | 'ollama'
    | 'claude-api'
    | 'claude-plan'
    | 'gemini-api'
    | 'antigravity-acp'
    | 'kimi-acp'
    | 'lmstudio'
    | 'llamacpp'
    | 'openrouter'
  >('mock-offline')
  const [ollamaStatus, setOllamaStatus] = useState<
    import('@ghost-bot/shared-types/ipc').OllamaStatusDto | null
  >(null)
  const [claudeStatus, setClaudeStatus] = useState<
    import('@ghost-bot/shared-types/ipc').ClaudeStatusDto | null
  >(null)
  const [geminiStatus, setGeminiStatus] = useState<
    import('@ghost-bot/shared-types/ipc').GeminiStatusDto | null
  >(null)
  const [modelId, setModelId] = useState<string>(MOCK_MODELS[0].id)
  const [effort, setEffort] = useState<string>('medium')
  const [permission, setPermission] = useState<PermissionMode>(
    'ask-approval',
  )
  const [workspacePath, setWorkspacePath] = useState('~')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<AvatarConfig>(DEFAULT_PRESET_AVATAR)
  const [avatarCustomizeOpen, setAvatarCustomizeOpen] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const [folderError, setFolderError] = useState<string | null>(null)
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

    if (window.ghostBot?.getOllamaStatus) {
      void window.ghostBot
        .getOllamaStatus()
        .then(setOllamaStatus)
        .catch(() => setOllamaStatus(null))
    }
    if (window.ghostBot?.getClaudeStatus) {
      void window.ghostBot
        .getClaudeStatus()
        .then(setClaudeStatus)
        .catch(() => setClaudeStatus(null))
    }
    if (window.ghostBot?.getGeminiStatus) {
      void window.ghostBot
        .getGeminiStatus()
        .then(setGeminiStatus)
        .catch(() => setGeminiStatus(null))
    }
    if (mode === 'edit' && initialBot) {
      setName(initialBot.name)
      setDescription(initialBot.description ?? '')
      setInstructions(initialBot.instructions)
      setRuntimeId(
        initialBot.runtimeId === 'codex' ||
          initialBot.runtimeId === 'openclaw' ||
          initialBot.runtimeId === 'ollama' ||
          initialBot.runtimeId === 'claude-api' ||
          initialBot.runtimeId === 'claude-plan' ||
          initialBot.runtimeId === 'gemini-api' ||
          initialBot.runtimeId === 'antigravity-acp' ||
          initialBot.runtimeId === 'kimi-acp' ||
          initialBot.runtimeId === 'lmstudio' ||
          initialBot.runtimeId === 'llamacpp' ||
          initialBot.runtimeId === 'openrouter'
          ? initialBot.runtimeId
          : 'mock-offline',
      )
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
    setAvatarCustomizeOpen(false)
    setNameError(null)
    setFolderError(null)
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
      setErrorMsg(err instanceof Error ? err.message : 'Custom SVG import failed')
    } finally {
      setSubmitting(false)
    }
  }

  const antigravityModels = providerCatalog.antigravity?.models ?? []
  const antigravityModel = antigravityModels.find(m => m.id === modelId || m.efforts.some(level => modelId === `${m.id}-${level}`)) ?? antigravityModels[0]
  const providerEntry = resolveProviderEntry(runtimeId, Boolean(isMockMode), runtimeSnapshot ?? null, providerCatalog)
  const permissionOptions = providerEntry.allowedPermissions
  const allowedPermissions = mode === 'create' && runtimeId === 'antigravity-acp'
    ? permissionOptions.filter(p => p !== 'workspace')
    : permissionOptions

  // An unavailable provider reports no modes at all: keep the bot's own instead of showing (and saving) Read Only.
  const shownPermission = !allowedPermissions.length || allowedPermissions.includes(permission) ? permission : 'read-only'

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmedName = name.trim()
    setNameError(trimmedName ? null : 'Give the bot a name.')
    setFolderError(workspacePath.trim() ? null : 'Choose a folder for this bot to work in.')
    if (!trimmedName || !workspacePath.trim()) {
      const field = modalRef.current?.querySelector<HTMLInputElement>(trimmedName ? '[name="bot-folder"]' : '[name="bot-name"]')
      field?.closest('details')?.setAttribute('open', '')
      field?.focus()
      return
    }
    if (runtimeId === 'antigravity-acp' && !antigravityModel) {
      setErrorMsg('Connect Antigravity in Settings before saving this runtime.')
      return
    }
    const effectiveModel = runtimeId === 'antigravity-acp' ? antigravityModel?.id ?? modelId : modelId
    const chosen = runtimeId === 'antigravity-acp' || runtimeId === 'claude-plan' ? providerEntry.models.find(m => m.id === effectiveModel) : undefined
    const effectiveEffort = chosen?.efforts.length && !chosen.efforts.includes(effort) ? chosen.defaultEffort ?? chosen.efforts[0] : effort
    const effectivePermission = shownPermission
    setSubmitting(true)
    setErrorMsg(null)
    try {
      if (mode === 'create') {
        await onSaveCreate({
          name: trimmedName,
          description: description.trim(),
          instructions: instructions.trim(),
          avatar,
          runtimeId,
          modelId: effectiveModel,
          effort: effectiveEffort,
          workspacePath: workspacePath.trim(),
          projectId,
          permission: effectivePermission,
        })
      } else if (initialBot) {
        await onSaveEdit({
          id: initialBot.id,
          patch: {
            name: trimmedName,
            description: description.trim(),
            instructions: instructions.trim(),
            avatar,
            runtimeId,
            modelId: effectiveModel,
            effort: effectiveEffort,
            ...(workspacePath.trim() === initialBot.workspacePath
              ? {}
              : { workspacePath: workspacePath.trim() }),
            ...(projectId === (initialBot.projectId ?? null) ? {} : { projectId }),
            permission: effectivePermission,
          },
        })
      }
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save bot')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="gb-modal-backdrop" role="dialog" aria-modal="true" aria-label={mode === 'create' ? 'Create bot' : 'Edit bot'}>
      <div ref={modalRef} tabIndex={-1} className="gb-modal gb-editor">
        <div className="gb-modal-head">
          <strong>{mode === 'create' ? 'Create bot' : `Edit ${initialBot?.name ?? 'bot'}`}</strong>
          <IconButton label="Close bot editor" onClick={attemptClose}>
            <X size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        </div>

        <form className="gb-editor-form" noValidate onSubmit={(e) => void handleSubmit(e)}>
          <div className="gb-editor-body">
            <div className="gb-editor-identity">
              <button type="button" className="gb-editor-avatar" aria-label="Change look"
                aria-expanded={avatarCustomizeOpen} onClick={() => setAvatarCustomizeOpen((previous) => !previous)}>
                <span className="gb-editor-face">
                  <BotAvatar config={avatar} status="idle" size={56} label="Bot avatar live preview" />
                </span>
                Change look
              </button>
              <div className="gb-editor-identity-fields">
                <label className="gb-editor-field">
                  Name
                  <input type="text" name="bot-name" data-autofocus maxLength={60} value={name} aria-invalid={Boolean(nameError)}
                    placeholder="e.g. Security Auditor"
                    onChange={(e) => { setDirty(true); setName(e.target.value); setNameError(null) }} />
                </label>
                {nameError && <p role="alert" className="gb-editor-error">{nameError}</p>}
                <label className="gb-editor-field">
                  Role in one line
                  <input type="text" maxLength={160} value={description} placeholder="e.g. Reviews code for security problems"
                    onChange={(e) => { setDirty(true); setDescription(e.target.value) }} />
                </label>
                {mode === 'create' && (
                  <div className="gb-editor-chips">
                    <span className="gb-editor-hint">Start from</span>
                    {PROJECT_BOT_TEMPLATES.map((tpl) => (
                      <button key={tpl.label} type="button" className="gb-btn-outline" title={tpl.description}
                        onClick={() => {
                          setDirty(true)
                          setNameError(null)
                          const keep = (field: 'name' | 'description' | 'instructions') => (typed: string) =>
                            !typed.trim() || PROJECT_BOT_TEMPLATES.some((other) => other[field] === typed) ? tpl[field] : typed
                          setName(keep('name'))
                          setDescription(keep('description'))
                          setInstructions(keep('instructions'))
                          updatePreset({ shape: tpl.shape, color: tpl.color })
                        }}>
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {avatarCustomizeOpen && (
              <div className="gb-editor-section-body">
                <div className="gb-editor-chips">
                  <button type="button" className="gb-btn-outline" onClick={handleRandomize}>Surprise me</button>
                  <label className="gb-btn-outline">
                    Import SVG
                    <input type="file" accept=".svg,image/svg+xml" hidden disabled={!canImportSvg}
                      onChange={(e) => void handleSvgFileChange(e)} aria-label="Import custom SVG avatar" />
                  </label>
                  <button type="button" className="gb-btn-outline" onClick={handleResetAvatar}>Reset</button>
                </div>
                <div className="gb-editor-shapes" role="group" aria-label="Avatar shape">
                  {avatarPresets.map((p) => (
                    <button key={p.id} type="button" aria-label={`Shape ${p.name}`} title={p.name}
                      aria-pressed={avatar.kind !== 'custom' && presetAvatar.shape === p.id} onClick={() => updatePreset({ shape: p.id })}>
                      <BotAvatar config={{ ...presetAvatar, shape: p.id, animation: false }} size={28} />
                    </button>
                  ))}
                </div>
                <div className="gb-editor-swatches" role="group" aria-label="Avatar color">
                  {AVATAR_COLOR_PALETTE.map((hex) => (
                    <button key={hex} type="button" aria-label={`Color ${hex}`} style={{ background: hex }}
                      aria-pressed={avatar.kind !== 'custom' && presetAvatar.color.toLowerCase() === hex.toLowerCase()}
                      onClick={() => updatePreset({ color: hex })} />
                  ))}
                </div>
                <div className="gb-editor-grid">
                  <label className="gb-editor-field">
                    Eyes
                    <select aria-label="Avatar eyes" value={presetAvatar.eyes}
                      onChange={(e) => updatePreset({ eyes: e.target.value as AvatarEyeStyle })}>
                      <option value="classic">Classic</option>
                      <option value="round">Round</option>
                      <option value="happy">Happy</option>
                      <option value="sleepy">Sleepy</option>
                    </select>
                  </label>
                  <label className="gb-editor-field">
                    Tilt ({presetAvatar.rotation}°)
                    <input type="range" aria-label="Avatar rotation" min={-20} max={20} value={presetAvatar.rotation}
                      onChange={(e) => updatePreset({ rotation: Number(e.target.value) })} />
                  </label>
                </div>
                <label className="gb-editor-check">
                  <input type="checkbox" checked={presetAvatar.animation} onChange={(e) => updatePreset({ animation: e.target.checked })} />
                  Animate
                </label>
              </div>
            )}

            <label className="gb-editor-field">
              How it should work
              <textarea rows={3} maxLength={4000} value={instructions}
                placeholder="e.g. Check the code before answering, keep changes small, say what you did not test."
                onChange={(e) => { setDirty(true); setInstructions(e.target.value) }} />
            </label>

            <div>
              <div className="gb-editor-grid">
                <label className="gb-editor-field">
              Runs on
              <select
                data-testid="bot-runtime-select"
                value={runtimeId}
                onChange={(e) => {
                  const next = e.target.value as
                    | 'mock-offline'
                    | 'codex'
                    | 'openclaw'
                    | 'ollama'
                    | 'claude-api'
                    | 'claude-plan'
                    | 'gemini-api'
                    | 'antigravity-acp'
                    | 'kimi-acp'
                    | 'lmstudio'
                    | 'llamacpp'
                    | 'openrouter'
                  setDirty(true)
                  setRuntimeId(next)
                  if (next === 'codex') {
                    if (
                      runtimeSnapshot?.models.length &&
                      !runtimeSnapshot.models.some((m) => m.id === modelId)
                    ) {
                      setModelId(runtimeSnapshot.models[0].id)
                    }
                  } else if (next === 'ollama') {
                    setPermission('read-only')
                    if (ollamaStatus && ollamaStatus.models.length > 0) {
                      setModelId(ollamaStatus.models[0].id)
                    }
                  } else if (next === 'claude-api') {
                    setPermission('read-only')
                    if (claudeStatus && claudeStatus.models.length > 0) {
                      setModelId(claudeStatus.models[0].id)
                    }
                  } else if (next === 'claude-plan') {
                    setPermission('read-only')
                    const plan = providerCatalog.claudePlan?.models ?? []
                    setModelId((plan.find(m => m.id === 'sonnet') ?? plan[0])?.id ?? 'sonnet')
                    setEffort('medium')
                  } else if (next === 'antigravity-acp') {
                    setPermission('read-only')
                    if (antigravityModel) {
                      setModelId(antigravityModel.id)
                      if (antigravityModel.defaultEffort) setEffort(antigravityModel.defaultEffort)
                    }
                  } else if (next === 'gemini-api') {
                    setPermission('read-only')
                    if (geminiStatus && geminiStatus.models.length > 0) {
                      setModelId(geminiStatus.models[0].id)
                    }
                  } else if (
                    next === 'kimi-acp' ||
                    next === 'lmstudio' ||
                    next === 'llamacpp' ||
                    next === 'openrouter'
                  ) {
                    setPermission('read-only')
                  }
                }}
              >
                {(isMockMode || initialBot?.runtimeId === 'mock-offline') && <option value="mock-offline">Local Sandbox (Offline)</option>}
                <option value="codex">Codex (ChatGPT)</option>
                {initialBot?.runtimeId === 'openclaw' && <option value="openclaw">OpenClaw Gateway</option>}
                {initialBot?.runtimeId === 'ollama' && <option value="ollama">Ollama Local</option>}
                {!isMockMode && <option value="claude-plan">Claude (your Claude plan, via Claude Code)</option>}
                {initialBot?.runtimeId === 'claude-api' && <option value="claude-api">Anthropic Claude API (API-key billed)</option>}
                {initialBot?.runtimeId === 'gemini-api' && <option value="gemini-api">Google Gemini API (API key)</option>}
                {!isMockMode && <option value="antigravity-acp">Antigravity (Google AI subscription)</option>}
                {initialBot?.runtimeId === 'kimi-acp' && <option value="kimi-acp">Kimi Code ACP</option>}
                {initialBot?.runtimeId === 'lmstudio' && <option value="lmstudio">LM Studio (Local)</option>}
                {initialBot?.runtimeId === 'llamacpp' && <option value="llamacpp">llama.cpp Server (Local)</option>}
                {initialBot?.runtimeId === 'openrouter' && <option value="openrouter">OpenRouter API (API-key billed)</option>}
              </select>
                </label>
                <label className="gb-editor-field">
              Model
              <select
                data-testid="bot-model-select"
                value={runtimeId === 'antigravity-acp' ? antigravityModel?.id ?? modelId : modelId}
                onChange={(e) => {
                  setDirty(true)
                  setModelId(e.target.value)
                }}
              >
                {runtimeId === 'codex' ? (
                  runtimeSnapshot?.runtimeMode === 'codex' && runtimeSnapshot.models.length > 0 ? (
                    runtimeSnapshot.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {formatModelDisplayName(m.id, m.label)}
                      </option>
                    ))
                  ) : (
                    <option value={modelId}>
                      {runtimeSnapshot?.detail ?? 'Connect ChatGPT subscription in Settings'}
                    </option>
                  )
                ) : runtimeId === 'ollama' ? (
                  ollamaStatus && ollamaStatus.models.length > 0 ? (
                    ollamaStatus.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {formatModelDisplayName(m.id, m.label)}
                        {m.parameterSize ? ` (${m.parameterSize})` : ''}
                      </option>
                    ))
                  ) : (
                    <option value={modelId}>
                      {ollamaStatus?.available
                        ? 'No local Ollama models installed'
                        : 'Ollama unavailable (127.0.0.1:11434)'}
                    </option>
                  )
                ) : runtimeId === 'claude-api' ? (
                  claudeStatus && claudeStatus.models.length > 0 ? (
                    claudeStatus.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {formatModelDisplayName(m.id, m.label)}
                      </option>
                    ))
                  ) : (
                    <option value={modelId}>
                      {claudeStatus?.credentialConfigured
                        ? 'API-billed model discovery requires explicit opt-in'
                        : 'Configure Anthropic API key in Settings'}
                    </option>
                  )
                ) : runtimeId === 'antigravity-acp' ? (
                  antigravityModels.length > 0
                    ? antigravityModels.map(m => <option key={m.id} value={m.id}>{formatModelDisplayName(m.id, m.label)}</option>)
                    : <option value={modelId}>Connect Antigravity in Settings</option>
                ) : runtimeId === 'gemini-api' ? (
                  geminiStatus && geminiStatus.models.length > 0 ? (
                    geminiStatus.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {formatModelDisplayName(m.id, m.label)}
                      </option>
                    ))
                  ) : (
                    <option value={modelId}>
                      {geminiStatus?.credentialConfigured
                        ? 'API model discovery requires explicit opt-in'
                        : 'Configure Gemini API key in Settings'}
                    </option>
                  )
                ) : (
                  <>
                    {!providerEntry.models.some(m => m.id === modelId) && <option value={modelId}>
                      {providerEntry.models.length > 0 ? `${modelId} (not offered now)` : providerEntry.statusText}</option>}
                    {providerEntry.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </>
                )}
              </select>
                </label>
                <label className="gb-editor-field">
              Effort
              {(() => {
                const supportedEfforts: string[] =
                  runtimeId === 'antigravity-acp' ? antigravityModel?.efforts ?? [] : runtimeId === 'codex'
                    ? [
                        ...(runtimeSnapshot?.models.find((m) => m.id === modelId)?.efforts ??
                          runtimeSnapshot?.models[0]?.efforts ??
                          []),
                      ]
                    : runtimeId === 'mock-offline'
                      ? [
                          ...(MOCK_MODELS.find((m) => m.id === modelId)?.efforts ?? [
                            'low',
                            'medium',
                            'high',
                          ]),
                        ]
                      : [...(providerEntry.models.find((m) => m.id === modelId)?.efforts ?? [])]
                const effortDisabled = supportedEfforts.length === 0
                const selectedEffort =
                  supportedEfforts.length === 0 || supportedEfforts.includes(effort)
                    ? effort
                    : runtimeId === 'antigravity-acp' && antigravityModel
                      ? antigravityModel.defaultEffort
                      : supportedEfforts.includes('medium')
                      ? 'medium'
                      : supportedEfforts[0]
                return (
                  <select
                    data-testid="bot-effort-select"
                    value={selectedEffort}
                    disabled={effortDisabled}
                    title={
                      effortDisabled
                        ? 'Effort selection is not supported by this provider'
                        : undefined
                    }
                    onChange={(e) => {
                      setDirty(true)
                      setEffort(e.target.value)
                    }}
                  >
                    {effortDisabled ? (
                      <option value={effort}>Not supported by provider</option>
                    ) : (
                      supportedEfforts.map((eff) => (
                        <option key={eff} value={eff}>
                          {formatEffortOptionLabel(eff)}
                        </option>
                      ))
                    )}
                  </select>
                )
              })()}
                </label>
                <label className="gb-editor-field">
              Permission
              <select
                value={shownPermission}
                onChange={(e) => {
                  setDirty(true)
                  setPermission(e.target.value as PermissionMode)
                }}
              >
                <option value="read-only">Read Only</option>
                <option value="ask-approval" disabled={!allowedPermissions.includes('ask-approval')}>Ask Approval{!allowedPermissions.includes('ask-approval') ? ' (Unavailable)' : ''}</option>
                <option value="workspace" disabled={!allowedPermissions.includes('workspace')}>Workspace Auto{!allowedPermissions.includes('workspace') ? ' (Unavailable)' : ''}</option>
                {(permission === 'auto' || permission === 'full-access') && <option value={permission}>{permission === 'auto' ? 'Auto' : 'Bypass'}</option>}
                <option value="full-access" disabled>
                  Full access (not available)
                </option>
              </select>
                </label>
              </div>
              {(shownPermission === 'auto' || shownPermission === 'full-access') && (
                <p className="gb-editor-error" style={{ color: 'var(--gb-warning)', marginTop: 'var(--gb-space-2)' }}>
                  This bot acts on its own, without asking you, anywhere on this computer.
                </p>
              )}
            </div>

            <details className="gb-editor-section">
              <summary>Folder and project <span title={workspacePath}>{workspacePath === '~' ? 'Home folder' : workspacePath.split(/[\\/]/).filter(Boolean).at(-1) ?? workspacePath}</span></summary>
              <div className="gb-editor-section-body">
                {projects.length > 0 && (
                  <label className="gb-editor-field">
                    Project
                    <select value={projectId ?? ''}
                      onChange={(e) => {
                        const nextId = e.target.value || null
                        setDirty(true)
                        setProjectId(nextId)
                        const target = projects.find((p) => p.projectId === nextId)
                        if (target) setWorkspacePath(target.path)
                      }}>
                      <option value="">No project</option>
                      {projects.map((proj) => <option key={proj.projectId} value={proj.projectId}>{proj.name}</option>)}
                    </select>
                  </label>
                )}
                <div className="gb-editor-field">
                  Folder it works in
                  <div className="gb-editor-path">
                    <input type="text" name="bot-folder" aria-label="Folder it works in" value={workspacePath} aria-invalid={Boolean(folderError)}
                      onChange={(e) => { setDirty(true); setWorkspacePath(e.target.value); setFolderError(null) }} />
                    {canPickWorkspace && (
                      <button type="button" className="gb-btn-outline"
                        onClick={() => {
                          void onPickWorkspace().then((chosen) => {
                            if (chosen) {
                              setDirty(true)
                              setWorkspacePath(chosen)
                              setFolderError(null)
                            }
                          })
                        }}>
                        Choose
                      </button>
                    )}
                  </div>
                </div>
                {folderError && <p role="alert" className="gb-editor-error">{folderError}</p>}
              </div>
            </details>
          </div>

          <div className="gb-editor-foot">
            {errorMsg && <p role="alert" className="gb-editor-error">{errorMsg}</p>}
            {confirmDelete && mode === 'edit' && initialBot && onDelete ? (
              <DeleteBotConfirm name={initialBot.name} conversations={lostChats} groups={groupNames} busy={submitting}
                onKeep={() => setConfirmDelete(false)}
                onDelete={() => {
                  setSubmitting(true)
                  void onDelete(initialBot.id)
                    .then(() => onClose())
                    .catch((err) => setErrorMsg(err instanceof Error ? err.message : 'Delete failed'))
                    .finally(() => setSubmitting(false))
                }} />
            ) : confirmDiscard ? (
              <div role="alert" className="gb-editor-discard">
                <span>Discard unsaved changes?</span>
                <div className="gb-editor-chips">
                  <button type="button" className="gb-btn-outline" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
                  <button type="button" className="gb-btn-outline gb-btn-danger" onClick={onClose}>Discard</button>
                </div>
              </div>
            ) : (
              <>
                <div className="gb-editor-foot-start">
              {mode === 'edit' && initialBot && onDuplicate && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  disabled={submitting}
                  onClick={() => {
                    setSubmitting(true)
                    void onDuplicate(initialBot.id)
                      .then(() => onClose())
                      .catch((err) =>
                        setErrorMsg(err instanceof Error ? err.message : 'Duplicate failed'),
                      )
                      .finally(() => setSubmitting(false))
                  }}
                >
                  Duplicate
                </button>
              )}
              {mode === 'edit' && initialBot && onDelete && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  style={{ color: 'var(--gb-danger)' }}
                  disabled={submitting}
                  onClick={() => {
                    setConfirmDelete(true)
                    setLostChats(null)
                    void countConversations?.(initialBot.id).then(setLostChats).catch(() => {})
                  }}
                >
                  Delete
                </button>
              )}
                </div>
                <button type="button" className="gb-btn-outline" onClick={attemptClose}>
                  Cancel
                </button>
                <button type="submit" className="gb-btn-accent" disabled={submitting}>
                  {submitting ? 'Saving...' : mode === 'create' ? 'Create bot' : 'Save changes'}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}

/** What deleting a bot loses, with the final button far from the Delete that opened it. */
export function DeleteBotConfirm({ name, conversations, groups, busy, onKeep, onDelete }: {
  name: string; conversations: number | null; groups: string[]; busy: boolean; onKeep: () => void; onDelete: () => void
}) {
  const chats = conversations === null ? 'its conversations' : `${conversations} conversation${conversations === 1 ? '' : 's'}`
  return (
    <div role="alertdialog" aria-label={`Delete ${name}?`} className="gb-editor-discard">
      <span>
        Delete {name} and {chats}?{groups.length > 0 && <> It leaves {groups.length === 1 ? 'the group' : 'the groups'} {groups.join(', ')}.</>} This cannot be undone.
      </span>
      <div className="gb-editor-chips">
        <button type="button" className="gb-btn-outline" data-autofocus autoFocus onClick={onKeep}>Keep bot</button>
        <button type="button" className="gb-btn-outline gb-btn-danger" disabled={busy}
          // A double-click on Delete must not also confirm.
          onClick={event => { if (event.detail > 1) return; onDelete() }}>Delete bot</button>
      </div>
    </div>
  )
}
