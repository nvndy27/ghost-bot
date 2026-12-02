import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import type { PermissionMode } from '@ghost-bot/shared-types/runtime'
import { FolderGit2, PanelRight, Plus, ShieldCheck, SlidersHorizontal, Terminal } from 'lucide-react'
import { useComposerTextareaHeight } from '../hooks/useComposerTextareaHeight.ts'
import { ComposerSendButton } from './ComposerSendButton.tsx'
import type { WorkspaceBot } from '../types/workspace.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface ChatComposerProps {
  bot: WorkspaceBot
  draft: string
  isStreaming: boolean
  isMockMode: boolean
  runtimeSnapshot: RuntimeSnapshot | null
  onDraftChange: (value: string) => void
  onModelChange?: (modelId: string) => void
  onEffortChange?: (effort: string) => void
  onPermissionChange: (mode: PermissionMode) => void
  onOpenBotSettings?: () => void
  onOpenContextPanel?: () => void
  onOpenTerminal?: () => void
  onSend: () => void
  onStop: () => void
}

export function ChatComposer({
  bot,
  draft,
  isStreaming,
  isMockMode,
  runtimeSnapshot,
  onDraftChange,
  onPermissionChange,
  onOpenBotSettings,
  onOpenContextPanel,
  onOpenTerminal,
  onSend,
  onStop,
}: ChatComposerProps) {
  const textareaRef = useComposerTextareaHeight(draft)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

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
    // Ignore Enter during IME composition (e.g. Vietnamese Telex/VNI, Japanese, Chinese).
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (canSend) {
        onSend()
      }
    }
  }

  const isCodexBot = bot.runtimeId === 'codex'
  const verifiedModes = runtimeSnapshot?.verifiedPermissionModes ?? []
  const permissionVerified =
    isMockMode ||
    (isCodexBot &&
      bot.permission !== 'full-access' &&
      verifiedModes.includes(bot.permission as 'read-only' | 'ask-approval' | 'workspace'))
  const liveCodexReady =
    !isMockMode &&
    isCodexBot &&
    runtimeSnapshot?.status === 'available' &&
    runtimeSnapshot?.authStatus === 'connected' &&
    permissionVerified
  const canSend = (isMockMode || liveCodexReady) && !isStreaming && draft.trim().length > 0

  const hasMenuActions = Boolean(onOpenBotSettings || onOpenContextPanel || onOpenTerminal)

  return (
    <div className="gb-composer-wrap">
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
          placeholder={`Message ${bot.name}...`}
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

            <div className="gb-composer-select-wrap" title="Execution permission mode">
              <ShieldCheck size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <select
                aria-label="Permission mode"
                value={bot.permission}
                disabled={isStreaming}
                onChange={(e) => onPermissionChange(e.target.value as PermissionMode)}
              >
                <option value="read-only">Read Only</option>
                <option
                  value="ask-approval"
                  disabled={!isMockMode && isCodexBot && !verifiedModes.includes('ask-approval')}
                >
                  Ask approval
                </option>
                <option
                  value="workspace"
                  disabled={!isMockMode && isCodexBot && !verifiedModes.includes('workspace')}
                >
                  Workspace Access
                </option>
                <option value="full-access" disabled>
                  Full Access (Disabled)
                </option>
              </select>
            </div>
          </div>

          <div className="gb-composer-inline-controls">
            <small className="gb-muted" style={{ fontSize: '11.5px' }}>
              {isMockMode
                ? 'Mock'
                : liveCodexReady
                  ? 'Ready'
                  : 'Offline'}
            </small>
            <ComposerSendButton
              canSend={canSend}
              stopping={isStreaming}
              onStop={onStop}
              sendLabel="Send message"
              stopLabel="Stop generation"
              disabledTitle={
                isMockMode
                  ? 'Type a message to send'
                  : liveCodexReady
                    ? 'Type a message to send'
                    : 'Codex runtime or permission mode unavailable'
              }
            />
          </div>
        </div>
      </form>
    </div>
  )
}
