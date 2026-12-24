import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import {
  BrainCircuit,
  CornerDownRight,
  FolderGit2,
  Minimize2,
  PanelRight,
  Paperclip,
  Pencil,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Terminal,
  X,
  Zap,
  SquareTerminal,
} from 'lucide-react'
import { CHAT_VIEW, readChatView, setChatView, type ChatViewKey } from '../state/chatView.ts'
import { useComposerTextareaHeight } from '../hooks/useComposerTextareaHeight.ts'
import type { QueuedPromptItem } from '../state/promptQueue.ts'
import {
  EMPTY_PROVIDER_CATALOG,
  matchProviderModel,
  providerModelLabel,
  resolveProviderEntry,
  type LiveProviderCatalog,
  providerSetup,
} from '../state/providerCatalog.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { ComposerMenuSelect, type ComposerMenuOption } from './ComposerMenuSelect.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { ComposerSendButton } from './ComposerSendButton.tsx'
import { attachmentProblem } from '@ghost-bot/shared-types/attachments'
import { AttachmentList, readChatFiles, type ChatFile } from './Attachments.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { chatModel } from '../workspace/workspaceEvents.ts'
import { chatSeesTerminal, listTerminals, maskSecrets, readTerminalOutput, setChatSeesTerminal, terminalContext } from '../workspace/terminalLink.ts'

export interface ChatComposerProps {
  bot: WorkspaceBot
  draft: string
  /** Each new value puts the cursor at the end of the message box, once it is on screen. */
  focusRequest?: number
  isStreaming: boolean
  isMockMode: boolean
  runtimeSnapshot: RuntimeSnapshot | null
  providerCatalog?: LiveProviderCatalog
  fastMode?: boolean
  queuedPrompts?: QueuedPromptItem[]
  onRemoveQueuedPrompt?: (id: string) => void
  /** Ends the running reply and sends this message next. */
  onSendQueuedNow?: (id: string) => void
  /** Stop was pressed and the reply has not ended yet. */
  stopping?: boolean
  /** Saves a queued message edited on its own row. */
  onEditQueuedPrompt?: (id: string, text: string) => void
  onClearQueue?: () => void
  onDraftChange: (value: string) => void
  onProviderChange?: (runtimeId: string) => void
  onModelChange?: (modelId: string) => void
  onEffortChange?: (effort: string) => void
  onToggleFastMode?: () => void
  onPermissionChange: (mode: PermissionMode) => void
  onCompactSession?: () => void
  onNewChat?: () => void
  onOpenBotSettings?: () => void
  onOpenAccountsSettings?: () => void
  /** Asks the providers again, after the person installed or signed in. */
  onRefreshProviders?: () => Promise<void> | void
  onOpenContextPanel?: () => void
  onOpenTerminal?: () => void
  /** The official Claude Code CLI is installed and can be opened from Ghost Terminal. */
  onSend: () => void
  onStop: () => void
  files?: ChatFile[]
  onFilesChange?: (update: (files: ChatFile[]) => ChatFile[]) => void
}

function ChatViewChoice({ view }: { view: ChatViewKey }) {
  const [value, setValue] = useState(() => readChatView(view))
  const { label, options } = CHAT_VIEW[view]
  return <div className="gb-view-choice" role="group" aria-label={label}>
    <span>{label}</span>
    <div>{options.map(([id, name]) => <button key={name} type="button" role="menuitemradio" aria-checked={value === id}
      onClick={() => { setChatView(view, id); setValue(id) }}>{name}</button>)}</div>
  </div>
}

const COMPOSER_PROVIDERS: readonly { id: string; label: string; subtitle: string }[] = [
  { id: 'codex', label: 'Codex', subtitle: 'ChatGPT subscription' },
  { id: 'claude-plan', label: 'Claude', subtitle: 'Your Claude plan, via Claude Code' },
  { id: 'claude-api', label: 'Claude API', subtitle: 'Anthropic API key, billed separately' },
  { id: 'gemini-api', label: 'Gemini', subtitle: 'API key, not AI Pro/Ultra' },
  { id: 'antigravity-acp', label: 'Antigravity', subtitle: 'Google AI subscription' },
]

function formatProviderBadge(statusText: string, ready: boolean): {
  badge: string
  dotState: 'ready' | 'pending' | 'off'
} {
  if (ready) return { badge: 'Ready', dotState: 'ready' }
  if (/opt-in/i.test(statusText)) return { badge: 'Opt-in', dotState: 'pending' }
  return { badge: 'Offline', dotState: 'off' }
}

function formatEffortRange(efforts: readonly string[]): string | undefined {
  if (efforts.length === 0) return undefined
  if (efforts.length === 1) return formatEffortLabel(efforts[0])
  return `${formatEffortLabel(efforts[0])} – ${formatEffortLabel(efforts[efforts.length - 1])}`
}

/** Each provider keeps the names its own tool uses. */
const PERMISSION_NAMES: Record<string, Partial<Record<PermissionMode, [string, string]>>> = {
  'claude-plan': {
    'read-only': ['Plan', 'Reads the project and plans'], 'ask-approval': ['Ask', 'Asks you before edits and commands'],
    workspace: ['Accept edits', 'Edits project files · no commands'], auto: ['Auto', 'Runs commands · anywhere on this computer'],
    'full-access': ['Bypass', 'No checks · anywhere on this computer'],
  },
  codex: { 'read-only': ['Read only', 'No changes'], 'ask-approval': ['Ask', 'Asks before changes and commands'], workspace: ['Workspace', 'Works inside the project'] },
  'antigravity-acp': { 'read-only': ['Read only', 'No changes'], workspace: ['Accept edits', 'Edits project files · shared folders hidden'],
    auto: ['Auto', 'Runs commands · anywhere on this computer'], 'full-access': ['Skip permissions', 'No checks · anywhere on this computer'] },
}
const DEFAULT_PERMISSION_NAMES: Record<PermissionMode, [string, string]> = {
  'read-only': ['Read Only', 'Read-only inspection'], 'ask-approval': ['Ask Approval', 'Review tool actions'],
  workspace: ['Workspace Auto', 'Scoped to workspace'], auto: ['Auto', 'Runs commands'], 'full-access': ['Full Access', 'Full host access'],
}
/** The modes in the order every list shows them: the chat menu and the default in Settings. */
export const PERMISSION_ORDER: readonly PermissionMode[] = ['read-only', 'ask-approval', 'workspace', 'auto', 'full-access']
export const permissionName = (mode: PermissionMode, runtimeId?: string) =>
  PERMISSION_NAMES[runtimeId ?? '']?.[mode] ?? DEFAULT_PERMISSION_NAMES[mode] ?? DEFAULT_PERMISSION_NAMES['ask-approval']

export function formatEffortLabel(effort: string): string {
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
      return 'Extra'
    case 'max':
      return 'Max'
    case 'ultra':
      return 'Ultra'
    default:
      return effort.charAt(0).toUpperCase() + effort.slice(1)
  }
}

function cleanModelLabel(label: string): string {
  return label.replace(/\s*\(Mock\)$/i, '').trim()
}

interface SlashOption {
  id: string
  label: string
  detail: string
  kind: 'command' | 'model' | 'permission' | 'effort'
  onSelect: () => void
}

export function ChatComposer({
  bot,
  draft,
  isStreaming,
  isMockMode,
  runtimeSnapshot,
  providerCatalog = EMPTY_PROVIDER_CATALOG,
  fastMode = false,
  queuedPrompts = [],
  onRemoveQueuedPrompt,
  onSendQueuedNow,
  stopping = false,
  onEditQueuedPrompt,
  onClearQueue,
  onDraftChange,
  onProviderChange,
  onModelChange,
  onEffortChange,
  onToggleFastMode,
  onPermissionChange,
  onCompactSession,
  onNewChat,
  onOpenBotSettings,
  onOpenAccountsSettings,
  onRefreshProviders,
  onOpenContextPanel,
  onOpenTerminal,
  onSend,
  onStop,
  files = [],
  onFilesChange,
  focusRequest,
}: ChatComposerProps) {
  const textareaRef = useComposerTextareaHeight(draft)
  const [queueEdit, setQueueEdit] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => {
    if (!focusRequest) return
    let frame = 0, tries = 0
    // Coming from Terminal, the chat is still hidden for a frame or two.
    const place = () => {
      const box = textareaRef.current
      if (box && box.offsetParent !== null) {
        box.focus()
        box.setSelectionRange(box.value.length, box.value.length)
        box.scrollTop = box.scrollHeight
      } else if (++tries < 60) frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [focusRequest])
  const [menuOpen, setMenuOpen] = useState(false)
  const [slashDismissed, setSlashDismissed] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const [readError, setReadError] = useState('')
  const addFiles = (picked: FileList | File[]) => {
    const list = [...picked]
    if (!list.length || !onFilesChange) return
    setReadError('')
    void readChatFiles(list).then(added => onFilesChange(current => [...current, ...added]))
      .catch(() => setReadError('A file could not be read.'))
  }
  // Dropping anywhere on the conversation attaches, not only on the text box.
  useEffect(() => {
    const area = wrap.current?.parentElement
    if (!area) return
    const over = (event: DragEvent) => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault() }
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer?.files.length) return
      event.preventDefault()
      addFiles(event.dataTransfer.files)
    }
    area.addEventListener('dragover', over)
    area.addEventListener('drop', drop)
    return () => { area.removeEventListener('dragover', over); area.removeEventListener('drop', drop) }
  })
  const [seesTerminal, setSeesTerminal] = useState(chatSeesTerminal)
  const [slashIndex, setSlashIndex] = useState(0)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const providerEntry = resolveProviderEntry(
    bot.runtimeId,
    isMockMode,
    runtimeSnapshot,
    providerCatalog,
  )
  const allowedPermissions = providerEntry.allowedPermissions
  const permissionVerified = allowedPermissions.includes(bot.permission)
  const providerReady = providerEntry.ready && permissionVerified
  const hasDraftText = draft.trim().length > 0
  const fileProblem = readError || (files.length && isMockMode ? 'Offline preview cannot send files.'
    : files.length && isStreaming ? 'Files can be sent after this reply finishes.'
    : attachmentProblem(bot.runtimeId ?? '', files))
  const canSend = (isMockMode || providerReady) && !isStreaming && (hasDraftText || files.length > 0) && !fileProblem
  const canQueue = (isMockMode || providerReady) && isStreaming && hasDraftText && !files.length
  const canSubmit = canSend || canQueue

  const matchedModel =
    matchProviderModel(providerEntry, bot.modelId) ?? providerEntry.models[0] ?? null
  const activeModel = matchedModel ?? { id: '', label: '', efforts: [] as string[], serviceTiers: [] as string[] }
  const supportsFast = Boolean(
    (isMockMode || bot.runtimeId === 'codex') &&
      activeModel.serviceTiers?.includes('fast'),
  )

  useEffect(() => {
    if (!draft.startsWith('/')) {
      setSlashDismissed(false)
    }
    setSlashIndex(0)
  }, [draft])

  const slashOptions = useMemo((): SlashOption[] => {
    if (slashDismissed || isStreaming || !draft.startsWith('/') || draft.includes('\n')) {
      return []
    }
    const raw = draft.slice(1)
    const spaceIdx = raw.indexOf(' ')
    const cmdPrefix = (spaceIdx === -1 ? raw : raw.slice(0, spaceIdx)).toLowerCase()
    const arg = spaceIdx === -1 ? '' : raw.slice(spaceIdx + 1).trim().toLowerCase()

    if (spaceIdx !== -1 && cmdPrefix === 'model' && onModelChange) {
      return providerEntry.models
        .filter((m) => m.id.toLowerCase().includes(arg) || m.label.toLowerCase().includes(arg))
        .slice(0, 8)
        .map((m) => ({
          id: `model:${m.id}`,
          label: cleanModelLabel(m.label),
          detail: m.id === bot.modelId ? 'Current' : m.id,
          kind: 'model',
          onSelect: () => {
            onModelChange(m.id)
            onDraftChange('')
          },
        }))
    }

    if (spaceIdx !== -1 && (cmdPrefix === 'permissions' || cmdPrefix === 'perm')) {
      const perms = allowedPermissions.map(id => {
        const [label, detail] = permissionName(id, bot.runtimeId)
        return { id, label, detail }
      })
      return perms
        .filter((p) => allowedPermissions.includes(p.id))
        .filter((p) => p.id.includes(arg) || p.label.toLowerCase().includes(arg))
        .map((p) => ({
          id: `perm:${p.id}`,
          label: p.label,
          detail: p.id === bot.permission ? `${p.detail} · Active` : p.detail,
          kind: 'permission',
          onSelect: () => {
            onPermissionChange(p.id)
            onDraftChange('')
          },
        }))
    }

    if (spaceIdx !== -1 && cmdPrefix === 'effort' && onEffortChange && activeModel.efforts.length > 0) {
      return activeModel.efforts
        .filter((e) => e.toLowerCase().includes(arg))
        .map((eff) => ({
          id: `effort:${eff}`,
          label: formatEffortLabel(eff),
          detail: eff === bot.effort ? 'Current' : 'Reasoning effort',
          kind: 'effort',
          onSelect: () => {
            onEffortChange(eff)
            onDraftChange('')
          },
        }))
    }

    const base: SlashOption[] = [
      // One entry per open terminal; the output lands in the draft so it can be checked before sending.
      // Listed even with no terminal, so typing /output never sends it to the model as a message.
      ...(listTerminals().length ? [] : [{
        id: 'output:none',
        label: '/output',
        detail: 'Open a terminal first, then attach its output',
        kind: 'command' as const,
        onSelect: () => onDraftChange(''),
      }]),
      ...listTerminals().map((pane) => ({
        id: `output:${pane.id}`,
        label: '/output',
        detail: `Attach recent output of ${pane.label}`,
        kind: 'command' as const,
        onSelect: () => {
          const output = maskSecrets(readTerminalOutput(pane.id)).replace(/```/g, "'''")
          onDraftChange(output ? `Terminal "${pane.label}" output:\n\`\`\`\n${output}\n\`\`\`\n` : '')
        },
      })),
      ...(onModelChange
        ? [
            {
              id: 'cmd-model',
              label: '/model',
              detail: matchedModel
                ? `Switch model (${cleanModelLabel(matchedModel.label)})`
                : providerEntry.statusText,
              kind: 'command' as const,
              onSelect: () => onDraftChange('/model '),
            },
          ]
        : []),
      {
        id: 'cmd-permissions',
        label: '/permissions',
        detail: `Change permission mode (${bot.permission})`,
        kind: 'command',
        onSelect: () => onDraftChange('/permissions '),
      },
      ...(onEffortChange && activeModel.efforts.length > 0
        ? [
            {
              id: 'cmd-effort',
              label: '/effort',
              detail: `Set reasoning effort (${bot.effort})`,
              kind: 'command' as const,
              onSelect: () => onDraftChange('/effort '),
            },
          ]
        : []),
      ...(supportsFast && onToggleFastMode
        ? [
            {
              id: 'cmd-fast',
              label: '/fast',
              detail: fastMode ? 'Disable ChatGPT Fast tier' : 'Enable ChatGPT Fast tier',
              kind: 'command' as const,
              onSelect: () => {
                onToggleFastMode()
                onDraftChange('')
              },
            },
          ]
        : []),
      ...(onCompactSession
        ? [
            {
              id: 'cmd-compact',
              label: '/compact',
              detail: 'Compact conversation into summarized session',
              kind: 'command' as const,
              onSelect: () => {
                onDraftChange('')
                onCompactSession()
              },
            },
          ]
        : []),
      ...(onNewChat
        ? [
            {
              id: 'cmd-new',
              label: '/new',
              detail: 'Start a fresh conversation',
              kind: 'command' as const,
              onSelect: () => {
                onDraftChange('')
                onNewChat()
              },
            },
          ]
        : []),
      ...(onNewChat
        ? [
            {
              id: 'cmd-clear',
              label: '/clear',
              detail: 'Clear the chat (the old one stays in history)',
              kind: 'command' as const,
              onSelect: () => {
                onDraftChange('')
                onNewChat()
              },
            },
          ]
        : []),
      ...(onOpenTerminal
        ? [
            {
              id: 'cmd-terminal',
              label: '/terminal',
              detail: 'Switch to Ghost Terminal workspace',
              kind: 'command' as const,
              onSelect: () => {
                onDraftChange('')
                onOpenTerminal()
              },
            },
          ]
        : []),
    ]

    return base.filter((item) => item.label.slice(1).includes(cmdPrefix))
  }, [
    activeModel.efforts,
    activeModel.label,
    allowedPermissions,
    bot.effort,
    bot.modelId,
    bot.permission,
    draft,
    fastMode,
    isStreaming,
    onCompactSession,
    onDraftChange,
    onEffortChange,
    onModelChange,
    onNewChat,
    onOpenTerminal,
    onPermissionChange,
    onToggleFastMode,
    providerEntry.models,
    slashDismissed,
    supportsFast,
  ])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return

    if (slashOptions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSlashIndex((i) => (i + 1) % slashOptions.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSlashIndex((i) => (i - 1 + slashOptions.length) % slashOptions.length)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setSlashDismissed(true)
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault()
        slashOptions[slashIndex]?.onSelect()
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (canSubmit) {
        onSend()
      } else if (!isMockMode && !providerEntry.ready && draft.trim()) {
        onOpenAccountsSettings?.()
      }
    }
  }

  const hasMenuActions = Boolean(
    onOpenBotSettings || onOpenContextPanel || onOpenTerminal || onCompactSession || onNewChat,
  )

  const activeRuntimeId = bot.runtimeId ?? 'mock-offline'
  const showLocalOption =
    isMockMode && (activeRuntimeId === 'mock-offline' || activeRuntimeId === 'mock')
  const providerOptions: ComposerMenuOption[] = [
    ...(showLocalOption
      ? [
          {
            value: activeRuntimeId === 'mock' ? 'mock' : 'mock-offline',
            label: 'Local',
            detail: 'Offline sandbox',
            badge: 'Mock',
            dotState: 'ready' as const,
          },
        ]
      : []),
    ...COMPOSER_PROVIDERS.filter(p => (!isMockMode || (p.id !== 'antigravity-acp' && p.id !== 'claude-plan'))
      // The API-key providers are offered only to a bot that already uses one.
      && (!p.id.endsWith('-api') || p.id === activeRuntimeId)).map((p) => {
      const entry = resolveProviderEntry(p.id, isMockMode, runtimeSnapshot, providerCatalog)
      const status = formatProviderBadge(entry.statusText, entry.ready)
      return {
        value: p.id,
        label: p.label,
        detail: p.subtitle,
        badge: status.badge,
        dotState: status.dotState,
      }
    }),
  ]
  const currentProviderLabel =
    providerOptions.find((p) => p.value === activeRuntimeId)?.label ?? providerEntry.label

  const modelOptions: ComposerMenuOption[] = providerEntry.models.map((m) => ({
    value: m.id,
    label: cleanModelLabel(m.label),
    detail: formatEffortRange(m.efforts),
    ...(m.serviceTiers?.includes('fast') ? { badge: 'Fast' } : {}),
  }))
  const currentModelValue = matchedModel?.id ?? ''
  chatModel.runtimeId = activeRuntimeId
  chatModel.model = currentModelValue
  const currentModelLabel = cleanModelLabel(providerModelLabel(providerEntry, bot.modelId))

  const currentEffort = activeModel.efforts.includes(bot.effort)
    ? bot.effort
    : (matchedModel?.defaultEffort ?? activeModel.efforts[0] ?? bot.effort)
  const effortOptions: ComposerMenuOption[] = activeModel.efforts.map((eff) => ({
    value: eff,
    label: formatEffortLabel(eff),
    ...(eff === matchedModel?.defaultEffort ? { detail: 'Provider default' } : {}),
  }))

  // Only what this provider can really enforce is listed.
  const permissionOptions: ComposerMenuOption[] = PERMISSION_ORDER.filter(value => allowedPermissions.includes(value)).map(value => {
    const [label, detail] = permissionName(value, bot.runtimeId)
    return { value, label, detail }
  })

  return (
    <div className="gb-composer-wrap" ref={wrap}>
      <div className="gb-composer-shell">
        {slashOptions.length > 0 && (
          <div className="gb-slash-palette" role="listbox" aria-label="Slash commands">
            {slashOptions.map((opt, idx) => (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={idx === slashIndex}
                className={`gb-slash-item${idx === slashIndex ? ' active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  opt.onSelect()
                }}
              >
                <span className="gb-slash-item-main">
                  {opt.kind === 'model' ? (
                    <Sparkles size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  ) : opt.kind === 'permission' ? (
                    <ShieldCheck size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  ) : opt.kind === 'effort' ? (
                    <BrainCircuit size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  ) : opt.id === 'cmd-fast' ? (
                    <Zap size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  ) : opt.id === 'cmd-compact' ? (
                    <Minimize2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  ) : opt.id === 'cmd-new' || opt.id === 'cmd-clear' ? (
                    <SquarePen size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  ) : opt.id === 'cmd-terminal' ? (
                    <Terminal size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  ) : (
                    <Sparkles size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  )}
                  <strong>{opt.label}</strong>
                </span>
                <span className="gb-muted gb-slash-detail">{opt.detail}</span>
              </button>
            ))}
          </div>
        )}

        <form
          className="gb-composer gb-composer--floating"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSubmit) onSend()
          }}
        >
          {files.length > 0 && <AttachmentList files={files} onRemove={(id) => onFilesChange?.(current => current.filter(file => file.id !== id))} />}
          {fileProblem && <p className="gb-composer-limit over" role="alert">{fileProblem}</p>}
          {queuedPrompts.length > 0 && (
            <div className="gb-composer-queue" aria-label="Queued follow-up prompts">
              <div className="gb-composer-queue-head">
                <span>Queued ({queuedPrompts.length}), sent when this reply ends</span>
                {onClearQueue && (
                  <button
                    type="button"
                    className="gb-composer-queue-clear"
                    onClick={onClearQueue}
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="gb-composer-queue-list">
                {queuedPrompts.map((item) => queueEdit?.id === item.id && onEditQueuedPrompt ? (
                  <div key={item.id} className="gb-composer-queue-item gb-composer-queue-editing">
                    <CornerDownRight size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <textarea
                      className="gb-composer-queue-input"
                      aria-label="Edit queued message"
                      autoFocus
                      rows={Math.min(4, queueEdit.text.split('\n').length)}
                      value={queueEdit.text}
                      onChange={(event) => setQueueEdit({ id: item.id, text: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setQueueEdit(null) }
                        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                          event.preventDefault()
                          onEditQueuedPrompt(item.id, queueEdit.text)
                          setQueueEdit(null)
                        }
                      }}
                    />
                    <button type="button" className="gb-composer-queue-clear" onClick={() => { onEditQueuedPrompt(item.id, queueEdit.text); setQueueEdit(null) }}>Save</button>
                    <button type="button" className="gb-composer-queue-clear" onClick={() => setQueueEdit(null)}>Cancel</button>
                  </div>
                ) : (
                  <div key={item.id} className="gb-composer-queue-item" title={item.text}>
                    <CornerDownRight size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span className="gb-composer-queue-text">{item.text}</span>
                    {onSendQueuedNow && !stopping && (
                      <button type="button" className="gb-composer-queue-clear gb-composer-send-now" title="Stop this reply and send the message now" onClick={() => onSendQueuedNow(item.id)}>
                        Stop and send
                      </button>
                    )}
                    {onEditQueuedPrompt && (
                      <button
                        type="button"
                        className="gb-composer-queue-action"
                        aria-label="Edit queued prompt"
                        title="Edit here"
                        onClick={() => setQueueEdit({ id: item.id, text: item.text })}
                      >
                        <Pencil size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      </button>
                    )}
                    {onRemoveQueuedPrompt && (
                      <button
                        type="button"
                        className="gb-composer-queue-action"
                        aria-label="Remove queued prompt"
                        title="Remove from queue"
                        onClick={() => onRemoveQueuedPrompt(item.id)}
                      >
                        <X size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={(e) => { if (e.clipboardData.files.length && !e.clipboardData.getData('text')) { e.preventDefault(); addFiles(e.clipboardData.files) } }}
            placeholder={
              isStreaming
                ? `Type next prompt to queue for ${bot.name}...`
                : `Message ${bot.name} or type / for commands...`
            }
            aria-label={`Message ${bot.name}`}
          />

          {draft.length > 28_000 && (
            <p className={draft.length > 32_000 ? 'gb-composer-limit over' : 'gb-composer-limit'} role="status">
              {draft.length.toLocaleString()} / 32,000 characters. Save long text as a file in the project and ask the bot to read it.
            </p>
          )}
          <div className="gb-composer-footer">
            <div className="gb-composer-selectors">
              {onFilesChange && <>
                <input ref={picker} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files ?? []); e.target.value = '' }} />
                <IconButton label="Attach files" title="Attach images or text files" onClick={() => picker.current?.click()}>
                  <Paperclip size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </IconButton>
              </>}
              {hasMenuActions && (
                <div className="gb-composer-plus-wrap" ref={menuRef}>
                  <IconButton
                    label="Open composer actions"
                    title="Actions"
                    pressed={menuOpen}
                    onClick={() => setMenuOpen((prev) => !prev)}
                  >
                    <Plus size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  </IconButton>
                  {menuOpen && (
                    <div className="gb-popover-menu gb-popover-menu--up" role="menu" aria-label="Composer actions">
                      {onOpenBotSettings && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            onOpenBotSettings()
                          }}
                        >
                          <FolderGit2 size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          <span>{bot.workspacePath ? 'Change linked project' : 'Link project workspace'}</span>
                        </button>
                      )}
                      {onOpenContextPanel && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            onOpenContextPanel()
                          }}
                        >
                          <PanelRight size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          <span>Open Preview &amp; Browser</span>
                        </button>
                      )}
                      {onCompactSession && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            onCompactSession()
                          }}
                        >
                          <Minimize2 size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          <span>Compact conversation (/compact)</span>
                        </button>
                      )}
                      {onOpenBotSettings && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            onOpenBotSettings()
                          }}
                        >
                          <SlidersHorizontal size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          <span>Bot instructions &amp; identity</span>
                        </button>
                      )}
                      {onOpenTerminal && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false)
                            onOpenTerminal()
                          }}
                        >
                          <Terminal size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          <span>Open Ghost Terminal</span>
                        </button>
                      )}
                      <div className="gb-popover-sep" role="separator" />
                      {(Object.keys(CHAT_VIEW) as ChatViewKey[]).map((key) => <ChatViewChoice key={key} view={key} />)}
                    </div>
                  )}
                </div>
              )}

              {hasMenuActions && <span className="gb-composer-divider" aria-hidden="true" />}

              {(onProviderChange || (onModelChange && onEffortChange)) ? (
                <ModelPicker
                  provider={{ value: activeRuntimeId, label: currentProviderLabel, options: providerOptions, onChange: onProviderChange }}
                  model={{ value: currentModelValue, label: matchedModel || !providerEntry.ready ? currentModelLabel : '', options: modelOptions, emptyMessage: providerEntry.detail, onChange: onModelChange }}
                  effort={{ value: currentEffort, label: formatEffortLabel(currentEffort), options: effortOptions, defaultValue: matchedModel?.defaultEffort, onChange: onEffortChange }}
                  fast={supportsFast && onToggleFastMode ? { on: Boolean(fastMode), onToggle: onToggleFastMode } : undefined}
                  disabled={isStreaming}
                  onOpenAccounts={onOpenAccountsSettings}
                  setup={isMockMode || providerEntry.ready ? undefined : providerSetup(providerEntry, onOpenAccountsSettings, onRefreshProviders)}
                />
              ) : (
                <span className="gb-composer-provider-name">{providerEntry.label}</span>
              )}
            </div>

            <div className="gb-composer-inline-controls" data-permission={bot.permission}>
              {listTerminals().length > 0 && <button type="button" className="gb-composer-terminal" aria-pressed={seesTerminal}
                title={seesTerminal ? 'Recent terminal output is sent with your message. Click to stop.' : 'Terminal output is not sent. Click to include it.'}
                onClick={() => {
                  if (!seesTerminal && !localStorage.getItem('ghost-chat-terminal-explained')) {
                    const preview = terminalContext(600).trim() || '(the terminals have no output yet)'
                    if (!window.confirm(`Recent terminal output will go to the model with each message. Text that looks like a key is hidden.\n\nThis would be sent now:\n\n${preview.slice(-1500)}`)) return
                    localStorage.setItem('ghost-chat-terminal-explained', '1')
                  }
                  setChatSeesTerminal(!seesTerminal); setSeesTerminal(!seesTerminal)
                }}>
                <SquareTerminal size={13} aria-hidden="true" /> Terminal</button>}
              <ComposerMenuSelect
                ariaLabel="Permission mode"
                title={`Permission modes for ${providerEntry.label}`}
                headerLabel="Permission mode"
                searchable={false}
                value={bot.permission}
                displayLabel={permissionName(bot.permission, bot.runtimeId)[0]}
                options={permissionOptions}
                disabled={isStreaming}
                align="right"
                variant="pill"
                prefix={<ShieldCheck size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />}
                onChange={(val) => onPermissionChange(val as PermissionMode)}
              />
              <ComposerSendButton
                canSend={canSend}
                canQueue={canQueue}
                stopping={isStreaming}
                ending={stopping}
                onStop={onStop}
                sendLabel="Send message"
                queueLabel={bot.runtimeId === 'claude-plan' || bot.runtimeId === 'codex' ? 'Send into this reply' : 'Queue next prompt'}
                stopLabel="Stop generation"
                disabledTitle={
                  isMockMode
                    ? 'Type a message to send'
                    : providerReady
                      ? 'Type a message to send'
                      : providerEntry.detail
                }
              />
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
