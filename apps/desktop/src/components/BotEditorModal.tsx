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
import { MOCK_MODELS } from '../data/mockWorkspace.ts'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import type { AvatarStatus, WorkspaceBot } from '../types/workspace.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

const AVATAR_STATES: AvatarStatus[] = [
  'idle',
  'thinking',
  'working',
  'approval',
  'sleeping',
  'completed',
  'error',
]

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
  const [previewState, setPreviewState] = useState<AvatarStatus>('idle')
  const [dirty, setDirty] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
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
    setPreviewState('idle')
      setDirty(false)
      setConfirmDiscard(false)
      setConfirmDelete(false)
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
    if (!trimmedName) {
      setErrorMsg('Bot name is required.')
      return
    }
    if (!workspacePath.trim()) {
      setErrorMsg('Workspace path is required.')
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
      <div
        ref={modalRef}
        tabIndex={-1}
        className="gb-modal"
        style={{ maxWidth: '560px' }}
      >
        <div className="gb-modal-head">
          <strong>{mode === 'create' ? 'Create bot' : `Edit ${initialBot?.name ?? 'bot'}`}</strong>
          <IconButton label="Close bot editor" onClick={attemptClose}>
            <X size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </IconButton>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{ padding: '14px 18px', overflowY: 'auto', display: 'grid', gap: '10px' }}
        >
          {errorMsg && (
            <div
              role="alert"
              style={{
                padding: '7px 10px',
                borderRadius: '8px',
                border: '1px solid var(--gb-danger)',
                color: 'var(--gb-danger)',
                fontSize: '12.5px',
              }}
            >
              {errorMsg}
            </div>
          )}

          {confirmDiscard && (
            <div
              role="alert"
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--gb-border)',
                background: 'var(--gb-surface)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '12.5px',
              }}
            >
              <span>Discard unsaved changes?</span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  className="gb-btn-outline"
                  onClick={() => setConfirmDiscard(false)}
                >
                  Keep editing
                </button>
                <button type="button" className="gb-btn-accent" onClick={onClose}>
                  Discard
                </button>
              </div>
            </div>
          )}

          {/* Compact Identity + Avatar Header */}
          <div
            style={{
              background: 'var(--gb-surface)',
              borderRadius: '10px',
              padding: '10px 12px',
              display: 'grid',
              gap: '9px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <BotAvatar
                config={avatar}
                status={previewState}
                size={60}
                label="Bot avatar live preview"
              />
              <div style={{ flex: 1, display: 'grid', gap: '7px', minWidth: 0 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: '8px' }}>
                  <label style={{ display: 'grid', gap: '3px', fontSize: '12px' }}>
                    <span>Bot name *</span>
                    <input
                      type="text"
                      data-autofocus
                      required
                      maxLength={60}
                      value={name}
                      onChange={(e) => {
                        setDirty(true)
                        setName(e.target.value)
                      }}
                      placeholder="e.g. Security Auditor"
                    />
                  </label>
                  <label style={{ display: 'grid', gap: '3px', fontSize: '12px' }}>
                    <span>Short description</span>
                    <input
                      type="text"
                      maxLength={160}
                      value={description}
                      onChange={(e) => {
                        setDirty(true)
                        setDescription(e.target.value)
                      }}
                      placeholder="Role summary"
                    />
                  </label>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    flexWrap: 'wrap',
                  }}
                >
                  {avatar.kind !== 'custom' ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {AVATAR_COLOR_PALETTE.slice(0, 8).map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Color ${hex}`}
                          aria-pressed={presetAvatar.color.toLowerCase() === hex.toLowerCase()}
                          onClick={() => updatePreset({ color: hex })}
                          style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '50%',
                            padding: 0,
                            background: hex,
                            border:
                              presetAvatar.color.toLowerCase() === hex.toLowerCase()
                                ? '2px solid var(--gb-text)'
                                : '1px solid var(--gb-border)',
                          }}
                        />
                      ))}
                    </div>
                  ) : (
                    <small className="gb-muted" style={{ fontSize: '11px' }}>
                      Custom SVG active
                    </small>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                    {avatar.kind !== 'custom' && (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        style={{ padding: '2px 8px', fontSize: '11.5px' }}
                        onClick={handleRandomize}
                      >
                        Randomize
                      </button>
                    )}
                    <label
                      className="gb-btn-outline"
                      style={{
                        padding: '2px 8px',
                        fontSize: '11.5px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: canImportSvg ? 'pointer' : 'not-allowed',
                        opacity: canImportSvg ? 1 : 0.5,
                      }}
                    >
                      <span>Import SVG</span>
                      <input
                        type="file"
                        accept=".svg,image/svg+xml"
                        disabled={!canImportSvg}
                        onChange={(e) => void handleSvgFileChange(e)}
                        style={{ display: 'none' }}
                        aria-label="Import custom SVG avatar"
                      />
                    </label>
                    <button
                      type="button"
                      className={avatarCustomizeOpen ? 'gb-btn-accent' : 'gb-btn-outline'}
                      style={{ padding: '2px 8px', fontSize: '11.5px' }}
                      aria-expanded={avatarCustomizeOpen}
                      onClick={() => setAvatarCustomizeOpen((prev) => !prev)}
                    >
                      {avatarCustomizeOpen ? 'Hide avatar' : 'Customize'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {avatarCustomizeOpen && (
              <div
                style={{
                  paddingTop: '8px',
                  borderTop: '1px solid var(--gb-border)',
                  display: 'grid',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className={avatar.kind !== 'custom' ? 'gb-btn-accent' : 'gb-btn-outline'}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => updatePreset({})}
                    >
                      Preset
                    </button>
                    {avatar.kind !== 'custom' && (
                      <button
                        type="button"
                        className="gb-btn-outline"
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        onClick={handleResetAvatar}
                      >
                        Reset
                      </button>
                    )}
                  </div>
                  {avatar.kind !== 'custom' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                      <small className="gb-muted" style={{ fontSize: '11px' }}>State:</small>
                      {AVATAR_STATES.map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={previewState === st ? 'gb-btn-accent' : 'gb-btn-outline'}
                          style={{ padding: '1px 6px', fontSize: '10.5px' }}
                          onClick={() => setPreviewState(st)}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {avatar.kind !== 'custom' && (
                  <>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
                        gap: '5px',
                      }}
                    >
                      {avatarPresets.map((p) => {
                        const selected = presetAvatar.shape === p.id
                        return (
                          <button
                            key={p.id}
                            type="button"
                            aria-label={`Shape ${p.name}`}
                            aria-pressed={selected}
                            onClick={() => updatePreset({ shape: p.id })}
                            style={{
                              border: selected
                                ? '2px solid var(--gb-accent)'
                                : '1px solid var(--gb-border)',
                              padding: '4px',
                              display: 'flex',
                              justifyContent: 'center',
                            }}
                          >
                            <BotAvatar
                              config={{ ...presetAvatar, shape: p.id, animation: false }}
                              size={26}
                            />
                          </button>
                        )
                      })}
                    </div>

                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span>Eyes</span>
                        <select
                          aria-label="Avatar eyes"
                          value={presetAvatar.eyes}
                          onChange={(e) => updatePreset({ eyes: e.target.value as AvatarEyeStyle })}
                        >
                          <option value="classic">Classic</option>
                          <option value="round">Round</option>
                          <option value="happy">Happy</option>
                          <option value="sleepy">Sleepy</option>
                        </select>
                      </label>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span>Tilt ({presetAvatar.rotation}°)</span>
                        <input
                          type="range"
                          aria-label="Avatar rotation"
                          min={-20}
                          max={20}
                          value={presetAvatar.rotation}
                          onChange={(e) => updatePreset({ rotation: Number(e.target.value) })}
                        />
                      </label>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <input
                          type="checkbox"
                          checked={presetAvatar.animation}
                          onChange={(e) => updatePreset({ animation: e.target.checked })}
                        />
                        <span>Animate</span>
                      </label>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <label style={{ display: 'grid', gap: '3px', fontSize: '12.5px' }}>
            <span>Instructions</span>
            <textarea
              rows={2}
              maxLength={4000}
              value={instructions}
              onChange={(e) => {
                setDirty(true)
                setInstructions(e.target.value)
              }}
              placeholder="System instructions and behavior"
            />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <label style={{ display: 'grid', gap: '4px', fontSize: '12.5px' }}>
              <span>Runtime</span>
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

            <label style={{ display: 'grid', gap: '4px', fontSize: '12.5px' }}>
              <span>
                {runtimeId === 'ollama'
                  ? 'Model (Ollama)'
                  : runtimeId === 'claude-api'
                    ? 'Model (Claude API)'
                    : runtimeId === 'gemini-api'
                      ? 'Model (Gemini API)'
                      : 'Model'}
              </span>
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

            <label style={{ display: 'grid', gap: '4px', fontSize: '12.5px' }}>
              <span>Effort</span>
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

            <label style={{ display: 'grid', gap: '4px', fontSize: '12.5px' }}>
              <span>Permission</span>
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
                  Full Access (Policy Gated)
                </option>
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gap: '6px', fontSize: '12.5px' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: projects.length > 0 ? '180px 1fr' : '1fr',
                gap: '8px',
                alignItems: 'end',
              }}
            >
              {projects.length > 0 && (
                <label style={{ display: 'grid', gap: '3px' }}>
                  <span>Project scope</span>
                  <select
                    value={projectId ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value || null
                      setDirty(true)
                      setProjectId(nextId)
                      if (nextId) {
                        const target = projects.find((p) => p.projectId === nextId)
                        if (target) setWorkspacePath(target.path)
                      }
                    }}
                  >
                    <option value="">Personal (No project)</option>
                    {projects.map((proj) => (
                      <option key={proj.projectId} value={proj.projectId}>
                        {proj.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div style={{ display: 'grid', gap: '3px' }}>
                <span>Workspace path</span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    style={{ flex: 1, minWidth: 0 }}
                    value={workspacePath}
                    onChange={(e) => {
                      setDirty(true)
                      setWorkspacePath(e.target.value)
                    }}
                  />
                  {canPickWorkspace && (
                    <button
                      type="button"
                      className="gb-btn-outline"
                      style={{ padding: '0 10px', whiteSpace: 'nowrap' }}
                      onClick={() => {
                        void onPickWorkspace().then((chosen) => {
                          if (chosen) {
                            setDirty(true)
                            setWorkspacePath(chosen)
                          }
                        })
                      }}
                    >
                      Choose
                    </button>
                  )}
                </div>
              </div>
            </div>

            {mode === 'create' && projectId && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span className="gb-muted" style={{ fontSize: '11.5px' }}>
                  Quick-fill role (optional):
                </span>
                {PROJECT_BOT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    className="gb-btn-outline"
                    style={{ padding: '2px 8px', fontSize: '11.5px' }}
                    onClick={() => {
                      setDirty(true)
                      const keep = (field: 'name' | 'description' | 'instructions') => (typed: string) =>
                        !typed.trim() || PROJECT_BOT_TEMPLATES.some((other) => other[field] === typed) ? tpl[field] : typed
                      setName(keep('name'))
                      setDescription(keep('description'))
                      setInstructions(keep('instructions'))
                      updatePreset({ shape: tpl.shape, color: tpl.color })
                    }}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              marginTop: '4px',
              paddingTop: '12px',
              borderTop: '1px solid var(--gb-border)',
            }}
          >
            <div style={{ display: 'flex', gap: '6px' }}>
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
              {mode === 'edit' && initialBot && onDelete && !confirmDelete && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  style={{ color: 'var(--gb-danger)' }}
                  disabled={submitting}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete
                </button>
              )}
              {mode === 'edit' && initialBot && onDelete && confirmDelete && (
                <button
                  type="button"
                  className="gb-btn-outline"
                  style={{ borderColor: 'var(--gb-danger)', color: 'var(--gb-danger)' }}
                  disabled={submitting}
                  onClick={() => {
                    setSubmitting(true)
                    void onDelete(initialBot.id)
                      .then(() => onClose())
                      .catch((err) =>
                        setErrorMsg(err instanceof Error ? err.message : 'Delete failed'),
                      )
                      .finally(() => setSubmitting(false))
                  }}
                >
                  Confirm delete
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button type="button" className="gb-btn-outline" onClick={attemptClose}>
                Cancel
              </button>
              <button type="submit" className="gb-btn-accent" disabled={submitting}>
                {submitting ? 'Saving...' : mode === 'create' ? 'Create bot' : 'Save changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
