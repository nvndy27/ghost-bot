import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import {
  BrainCircuit,
  ChevronDown,
  FolderGit2,
  Minimize2,
  PanelRight,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Terminal,
  Zap,
} from 'lucide-react'
import { useComposerTextareaHeight } from '../hooks/useComposerTextareaHeight.ts'
import {
  EMPTY_PROVIDER_CATALOG,
  resolveProviderEntry,
  type LiveProviderCatalog,
} from '../state/providerCatalog.ts'
import type { WorkspaceBot } from '../types/workspace.ts'
import { ComposerSendButton } from './ComposerSendButton.tsx'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface ChatComposerProps {
  bot: WorkspaceBot
  draft: string
  isStreaming: boolean
  isMockMode: boolean
  runtimeSnapshot: RuntimeSnapshot | null
  providerCatalog?: LiveProviderCatalog
  fastMode?: boolean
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
  onOpenContextPanel?: () => void
  onOpenTerminal?: () => void
  onSend: () => void
  onStop: () => void
}

const COMPOSER_PROVIDERS: readonly { id: string; label: string }[] = [
  { id: 'codex', label: 'Codex' },
  { id: 'claude-api', label: 'Claude' },
  { id: 'gemini-api', label: 'Gemini' },
  { id: 'ollama', label: 'Ollama' },
  { id: 'openclaw', label: 'OpenClaw' },
  { id: 'kimi-acp', label: 'Kimi' },
  { id: 'lmstudio', label: 'LM Studio' },
  { id: 'llamacpp', label: 'llama.cpp' },
  { id: 'openrouter', label: 'OpenRouter' },
]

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
  onOpenContextPanel,
  onOpenTerminal,
  onSend,
  onStop,
}: ChatComposerProps) {
  const textareaRef = useComposerTextareaHeight(draft)
  const [menuOpen, setMenuOpen] = useState(false)
  const [slashDismissed, setSlashDismissed] = useState(false)
  const [slashIndex, setSlashIndex] = useState(0)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const providerEntry = resolveProviderEntry(
    bot.runtimeId,
    isMockMode,
    runtimeSnapshot,
    providerCatalog,
  )
  const allowedPermissions = providerEntry.allowedPermissions
  const permissionVerified =
    bot.permission !== 'full-access' && allowedPermissions.includes(bot.permission)
  const providerReady = providerEntry.ready && permissionVerified
  const canSend = (isMockMode || providerReady) && !isStreaming && draft.trim().length > 0

  const activeModel =
    providerEntry.models.find((m) => m.id === bot.modelId) ??
    providerEntry.models[0] ??
    { id: bot.modelId, label: bot.modelId, efforts: [] }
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
      const perms: Array<{ id: PermissionMode; label: string; detail: string }> = [
        { id: 'read-only', label: 'Read Only', detail: 'Read-only inspection' },
        { id: 'ask-approval', label: 'Ask Approval', detail: 'Confirm writes & shell' },
        { id: 'workspace', label: 'Workspace Auto (Turbo)', detail: 'Auto within workspace' },
      ]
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
          label: eff.charAt(0).toUpperCase() + eff.slice(1),
          detail: eff === bot.effort ? 'Current' : 'Reasoning effort',
          kind: 'effort',
          onSelect: () => {
            onEffortChange(eff)
            onDraftChange('')
          },
        }))
    }

    const base: SlashOption[] = [
      ...(onModelChange
        ? [
            {
              id: 'cmd-model',
              label: '/model',
              detail: `Switch model (${cleanModelLabel(activeModel.label)})`,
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
      if (canSend) {
        onSend()
      }
    }
  }

  const hasMenuActions = Boolean(
    onOpenBotSettings || onOpenContextPanel || onOpenTerminal || onCompactSession || onNewChat,
  )

  return (
    <div className="gb-composer-wrap">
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
                  ) : opt.id === 'cmd-new' ? (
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
            if (canSend) onSend()
          }}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`Message ${bot.name} or type / for commands...`}
            aria-label={`Message ${bot.name}`}
            disabled={isStreaming}
          />

          <div className="gb-composer-footer">
            <div className="gb-composer-selectors">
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
                    </div>
                  )}
                </div>
              )}

              {hasMenuActions && <span className="gb-composer-divider" aria-hidden="true" />}

              {(onProviderChange || (onModelChange && onEffortChange)) && (
                <div className="gb-composer-runtime-pill" aria-label="Provider, model and reasoning">
                  <span
                    className={`gb-provider-status-dot${providerEntry.ready ? ' ready' : ''}`}
                    title={`${providerEntry.label}: ${providerEntry.detail}`}
                    aria-hidden="true"
                  />
                  {onProviderChange ? (
                    <span className="gb-compact-select-wrap">
                      <select
                        aria-label="Provider"
                        value={bot.runtimeId ?? 'mock-offline'}
                        disabled={isStreaming}
                        onChange={(e) => onProviderChange(e.target.value)}
                      >
                        {(isMockMode || !bot.runtimeId || bot.runtimeId === 'mock-offline' || bot.runtimeId === 'mock') && (
                          <option value={bot.runtimeId === 'mock' ? 'mock' : 'mock-offline'}>
                            Local
                          </option>
                        )}
                        {COMPOSER_PROVIDERS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={11} strokeWidth={ICON_STROKE} className="gb-select-chevron" aria-hidden="true" />
                    </span>
                  ) : (
                    <span className="gb-composer-provider-name">{providerEntry.label}</span>
                  )}

                  {onModelChange && (
                    <>
                      <span className="gb-composer-runtime-sep" aria-hidden="true">·</span>
                      <span className="gb-compact-select-wrap">
                        <select
                          aria-label="Model"
                          value={bot.modelId}
                          disabled={isStreaming || providerEntry.models.length === 0}
                          onChange={(e) => onModelChange(e.target.value)}
                        >
                          {providerEntry.models.length === 0 ? (
                            <option value={bot.modelId}>
                              {cleanModelLabel(bot.modelId)} ({providerEntry.statusText})
                            </option>
                          ) : (
                            <>
                              {!providerEntry.models.some((m) => m.id === bot.modelId) && (
                                <option value={bot.modelId}>{cleanModelLabel(bot.modelId)} (Unavailable)</option>
                              )}
                              {providerEntry.models.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {cleanModelLabel(m.label)}
                                </option>
                              ))}
                            </>
                          )}
                        </select>
                        <ChevronDown size={11} strokeWidth={ICON_STROKE} className="gb-select-chevron" aria-hidden="true" />
                      </span>
                    </>
                  )}

                  {onEffortChange && activeModel.efforts.length > 0 && (
                    <>
                      <span className="gb-composer-runtime-sep" aria-hidden="true">·</span>
                      <span className="gb-compact-select-wrap">
                        <select
                          aria-label="Reasoning effort"
                          value={activeModel.efforts.includes(bot.effort) ? bot.effort : activeModel.efforts[0]}
                          disabled={isStreaming}
                          onChange={(e) => onEffortChange(e.target.value)}
                        >
                          {activeModel.efforts.map((eff) => (
                            <option key={eff} value={eff}>
                              {eff === 'medium' ? 'Med' : eff.charAt(0).toUpperCase() + eff.slice(1)}
                            </option>
                          ))}
                        </select>
                        <ChevronDown size={11} strokeWidth={ICON_STROKE} className="gb-select-chevron" aria-hidden="true" />
                      </span>
                    </>
                  )}
                </div>
              )}

              {supportsFast && onToggleFastMode && (
                <button
                  type="button"
                  className={`gb-composer-fast-pill${fastMode ? ' active' : ''}`}
                  aria-pressed={fastMode}
                  title="Toggle Fast tier"
                  disabled={isStreaming}
                  onClick={onToggleFastMode}
                >
                  <Zap size={12} strokeWidth={2.2} aria-hidden="true" />
                  <span>Fast</span>
                </button>
              )}
            </div>

            <div className="gb-composer-inline-controls">
              {!isMockMode && !providerReady && (
                onOpenAccountsSettings ? (
                  <button
                    type="button"
                    className="gb-composer-status-btn"
                    title={`${providerEntry.detail} — Click to open Accounts & Providers`}
                    onClick={onOpenAccountsSettings}
                  >
                    {providerEntry.statusText}
                  </button>
                ) : (
                  <small
                    className="gb-muted"
                    style={{ fontSize: '11.5px' }}
                    title={providerEntry.detail}
                  >
                    {providerEntry.statusText}
                  </small>
                )
              )}
              <div className="gb-composer-select-wrap" title="Local execution permission mode">
                <ShieldCheck size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <select
                  aria-label="Permission mode"
                  value={bot.permission}
                  disabled={isStreaming}
                  onChange={(e) => onPermissionChange(e.target.value as PermissionMode)}
                >
                  <option value="read-only" disabled={!allowedPermissions.includes('read-only')}>
                    Read Only
                  </option>
                  <option
                    value="ask-approval"
                    disabled={!allowedPermissions.includes('ask-approval')}
                  >
                    Ask Approval
                  </option>
                  <option
                    value="workspace"
                    disabled={!allowedPermissions.includes('workspace')}
                  >
                    Workspace Auto (Turbo)
                  </option>
                  <option value="full-access" disabled>
                    Full Access (Policy Gated)
                  </option>
                </select>
                <ChevronDown size={11} strokeWidth={ICON_STROKE} className="gb-select-chevron" aria-hidden="true" />
              </div>
              <ComposerSendButton
                canSend={canSend}
                stopping={isStreaming}
                onStop={onStop}
                sendLabel="Send message"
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
