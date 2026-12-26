import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import {
  Camera,
  Columns2,
  Cpu,
  Folder,
  Minimize2,
  Paperclip,
  RefreshCw,
  Settings2,
  Plus,
  ShieldCheck,
  SquarePen,
  SquareTerminal,
  Zap,
  type LucideIcon,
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
import { PermissionMenu } from './EditorParts.tsx'
import { MenuButton, MenuItem } from './Menu.tsx'
import { ModelPicker, type ComposerMenuOption } from './ModelPicker.tsx'
import { ComposerSendButton } from './ComposerSendButton.tsx'
import { attachmentProblem } from '@ghost-bot/shared-types/attachments'
import { AttachmentList, readChatFiles, type ChatFile } from './Attachments.tsx'
import { QueuedMessages } from './QueuedMessages.tsx'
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
  onOpenTerminal?: () => void
  /** Opens the real-app check of the bot's project (HANDOFF-3, C2). */
  onOpenCheck?: () => void
  /** The official Claude Code CLI is installed and can be opened from Ghost Terminal. */
  onSend: () => void
  onStop: () => void
  files?: ChatFile[]
  onFilesChange?: (update: (files: ChatFile[]) => ChatFile[]) => void
}

function ChatViewChoice({ view }: { view: ChatViewKey }) {
  const [value, setValue] = useState(() => readChatView(view))
  const { label, options } = CHAT_VIEW[view]
  return <div className="gb-view-choice">
    <span>{label}</span>
    <div className="gb-seg" role="group" aria-label={label}>{options.map(([id, name]) => <button key={name} type="button" role="menuitemradio" aria-checked={value === id}
      onClick={() => { setChatView(view, id); setValue(id) }}>{name}</button>)}</div>
  </div>
}

const COMPOSER_PROVIDERS: readonly { id: string; label: string; subtitle: string }[] = [
  { id: 'codex', label: 'ChatGPT', subtitle: 'Codex' },
  { id: 'claude-plan', label: 'Claude', subtitle: 'Claude Code' },
  { id: 'claude-api', label: 'Claude API', subtitle: 'API key, billed separately' },
  { id: 'gemini-api', label: 'Gemini', subtitle: 'API key, not AI Pro/Ultra' },
  { id: 'antigravity-acp', label: 'Google AI', subtitle: 'Antigravity' },
]

function formatProviderBadge(statusText: string, ready: boolean): {
  badge: string
  dotState: 'ready' | 'pending' | 'off'
} {
  if (ready) return { badge: '', dotState: 'ready' }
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
  icon: LucideIcon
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
  onOpenTerminal,
  onOpenCheck,
  onSend,
  onStop,
  files = [],
  onFilesChange,
  focusRequest,
}: ChatComposerProps) {
  const textareaRef = useComposerTextareaHeight(draft)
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
          icon: Cpu,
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
          icon: ShieldCheck,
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
          icon: Settings2,
          onSelect: () => {
            onEffortChange(eff)
            onDraftChange('')
          },
        }))
    }

    const pick = (action: () => void) => () => { onDraftChange(''); action() }
    const terminals = listTerminals()
    const base: SlashOption[] = [
      ...(onModelChange ? [{ id: 'cmd-model', label: '/model', icon: Cpu, onSelect: () => onDraftChange('/model '),
        detail: matchedModel ? cleanModelLabel(matchedModel.label) : providerEntry.statusText }] : []),
      ...(onEffortChange && activeModel.efforts.length > 0 ? [{ id: 'cmd-effort', label: '/effort', icon: Settings2, onSelect: () => onDraftChange('/effort '),
        detail: formatEffortLabel(bot.effort) }] : []),
      { id: 'cmd-permissions', label: '/permissions', icon: ShieldCheck, detail: permissionName(bot.permission, bot.runtimeId)[0], onSelect: () => onDraftChange('/permissions ') },
      ...(supportsFast && onToggleFastMode ? [{ id: 'cmd-fast', label: '/fast', icon: Zap, detail: fastMode ? 'On' : 'Off', onSelect: pick(onToggleFastMode) }] : []),
      ...(onCompactSession ? [{ id: 'cmd-compact', label: '/compact', icon: Minimize2, detail: 'Summarize this chat', onSelect: pick(onCompactSession) }] : []),
      ...(onNewChat ? [{ id: 'cmd-new', label: '/new', icon: SquarePen, detail: 'Start a new chat', onSelect: pick(onNewChat) },
        { id: 'cmd-clear', label: '/clear', icon: RefreshCw, detail: 'Old chat stays in history', onSelect: pick(onNewChat) }] : []),
      // One entry per open terminal; the output lands in the draft so it can be checked before sending.
      // Listed even with no terminal, so typing /output never sends it to the model as a message.
      ...(terminals.length ? [] : [{ id: 'output:none', label: '/output', icon: SquareTerminal, detail: 'Open a terminal first', onSelect: () => onDraftChange('') }]),
      ...terminals.map((pane) => ({
        id: `output:${pane.id}`, label: '/output', icon: SquareTerminal, detail: terminals.length > 1 ? `Attach output of ${pane.label}` : 'Attach terminal output',
        onSelect: () => {
          const output = maskSecrets(readTerminalOutput(pane.id)).replace(/```/g, "'''")
          onDraftChange(output ? `Terminal "${pane.label}" output:\n\`\`\`\n${output}\n\`\`\`\n` : '')
        },
      })),
      ...(onOpenTerminal ? [{ id: 'cmd-terminal', label: '/terminal', icon: Columns2, detail: 'Go to Terminal', onSelect: pick(onOpenTerminal) }] : []),
      ...(onOpenCheck ? [{ id: 'cmd-check', label: '/check', icon: Camera, detail: 'Real-app check', onSelect: pick(onOpenCheck) }] : []),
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
    onOpenCheck,
    onPermissionChange,
    onToggleFastMode,
    providerEntry.models,
    slashDismissed,
    supportsFast,
  ])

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

  const hasMenuActions = Boolean(onOpenBotSettings || onOpenTerminal || onCompactSession || onNewChat)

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

  return (
    <div className="gb-composer-wrap" ref={wrap}>
      <div className="gb-composer-shell">
        {slashOptions.length > 0 && (
          <div className="gb-menu gb-slash-palette" role="listbox" aria-label="Slash commands">
            {slashOptions.map((opt, idx) => <button key={opt.id} type="button" role="option" aria-selected={idx === slashIndex} className="gb-list-row"
              ref={idx === slashIndex ? (row) => row?.scrollIntoView({ block: 'nearest' }) : undefined}
              onMouseDown={(e) => { e.preventDefault(); opt.onSelect() }}>
              <opt.icon size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" /><span className="gb-grow">{opt.label}</span><small title={opt.detail}>{opt.detail}</small></button>)}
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
          <QueuedMessages label="Queued follow-up prompts" note={`Queued (${queuedPrompts.length}), sent when this reply ends`} items={queuedPrompts}
            onClear={onClearQueue} onEdit={onEditQueuedPrompt} onRemove={onRemoveQueuedPrompt} onSendNow={stopping ? undefined : onSendQueuedNow}
            onEditLeft={(text) => onDraftChange(draft.trim() ? `${draft.trimEnd()}\n${text}` : text)} />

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
                <MenuButton label="Open composer actions" title="Actions" width={300} icon={<Plus size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />}>
                  {(close) => <>
                    {onOpenBotSettings && <MenuItem icon={Folder} label={bot.workspacePath ? 'Change project' : 'Link a project'} note={bot.workspacePath?.split(/[\\/]/).filter(Boolean).at(-1)}
                      onSelect={() => { close(); onOpenBotSettings() }} />}
                    {onCompactSession && <MenuItem icon={Minimize2} label="Compact conversation" note="/compact" onSelect={() => { close(); onCompactSession() }} />}
                    {onOpenTerminal && <MenuItem icon={SquareTerminal} label="Open Terminal" note="/terminal" onSelect={() => { close(); onOpenTerminal() }} />}
                    <hr />
                    {(Object.keys(CHAT_VIEW) as ChatViewKey[]).map((key) => <ChatViewChoice key={key} view={key} />)}
                  </>}
                </MenuButton>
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
              <PermissionMenu name={bot.name} runtimeId={bot.runtimeId} value={bot.permission} modes={allowedPermissions} disabled={isStreaming} onChange={onPermissionChange} />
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
