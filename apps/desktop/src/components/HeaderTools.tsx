import { useEffect, useRef, useState } from 'react'
import type { AppInfoResponse, RuntimeSnapshot } from '@ghost-bot/shared-types/ipc'
import { Activity, Bell, Bot, FolderPlus, ListTodo, Plus, RefreshCw, Terminal, Users } from 'lucide-react'
import { formatUsageWindowLabel, listProviderNotifications, type LiveProviderCatalog } from '../state/providerCatalog.ts'
import type { BackgroundActivityItem } from '../state/promptQueue.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

// The parts a bot's header and a group's header share.

/** A popover under a header button: Escape and a press outside close it. */
function usePopover() {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      wrap.current?.querySelector('button')?.focus()
    }
    const onPointerDown = (event: MouseEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPointerDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onPointerDown) }
  }, [open])
  return { open, setOpen, wrap }
}

export function CreateMenu({ projectId, projectName, onCreateBot, onCreateTeam, onAddProject }: {
  /** Where the new bot or group goes: the project of the chat on screen. */
  projectId?: string | null
  projectName?: string | null
  onCreateBot?: (projectId?: string | null) => void
  onCreateTeam?: (projectId?: string | null) => void
  onAddProject?: () => void
}) {
  const { open, setOpen, wrap } = usePopover()
  return (
    <div className="gb-header-create-wrap" ref={wrap}>
      <IconButton
        label="Create"
        title="New bot, group or project"
        pressed={open}
        active={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Plus size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </IconButton>
      {open && (
        <div className="gb-popover-menu gb-popover-menu--left" role="menu" aria-label="Create">
          {onCreateBot && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onCreateBot(projectId ?? null)
              }}
            >
              <Bot size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>{projectId && projectName ? `New bot in ${projectName}` : 'New personal bot'}</span>
            </button>
          )}
          {onCreateTeam && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onCreateTeam(projectId ?? null)
              }}
            >
              <Users size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>{projectId && projectName ? `New group in ${projectName}` : 'New personal group'}</span>
            </button>
          )}
          {onAddProject && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                onAddProject()
              }}
            >
              <FolderPlus size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Add project folder</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function ActivityPill({ items, onSelect }: { items: BackgroundActivityItem[]; onSelect?: (item: BackgroundActivityItem) => void }) {
  const { open, setOpen, wrap } = usePopover()
  if (items.length === 0) return null
  const termCount = items.filter(
    (a) => a.kind === 'terminal',
  ).length
  const taskCount = items.length - termCount
  const summaryParts: string[] = []
  if (taskCount > 0) summaryParts.push(`${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}`)
  if (termCount > 0) {
    summaryParts.push(`${termCount} ${termCount === 1 ? 'terminal' : 'terminals'}`)
  }
  const summaryText = summaryParts.join(' · ')
  return (
    <div className="gb-activity-wrap" ref={wrap}>
      <button
        type="button"
        className={`gb-activity-pill${open ? ' active' : ''}`}
        data-testid="background-activity-pill"
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`${summaryText} running in background`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="gb-activity-dot" aria-hidden="true" />
        <span className="gb-activity-text">{summaryText}</span>
        <span className="gb-activity-count" aria-hidden="true">{items.length}</span>
      </button>
      {open && (
        <div
          className="gb-notif-popover gb-activity-popover"
          role="dialog"
          aria-label="Running background tasks and terminals"
        >
          <div className="gb-notif-head">
            <strong>Active in background</strong>
            <span className="gb-badge">{items.length} running</span>
          </div>
          <div className="gb-activity-list">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="gb-activity-row"
                onClick={() => {
                  setOpen(false)
                  onSelect?.(item)
                }}
              >
                <span className="gb-activity-row-icon" aria-hidden="true">
                  {item.kind === 'terminal' || item.kind === 'command' ? (
                    <Terminal size={13} strokeWidth={ICON_STROKE} />
                  ) : item.kind === 'task' ? (
                    <ListTodo size={13} strokeWidth={ICON_STROKE} />
                  ) : (
                    <Activity size={13} strokeWidth={ICON_STROKE} />
                  )}
                </span>
                <span className="gb-activity-row-body">
                  <span className="gb-activity-row-title">{item.title}</span>
                  <span className="gb-activity-row-detail">{item.detail}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function ProviderBell({ isMockMode, runtimeSnapshot, providerCatalog, appInfo, onRefreshProviders, onOpenAccountsSettings }: {
  isMockMode: boolean
  runtimeSnapshot: RuntimeSnapshot | null
  providerCatalog: LiveProviderCatalog
  appInfo: AppInfoResponse | null
  onRefreshProviders?: () => Promise<void> | void
  onOpenAccountsSettings?: () => void
}) {
  const { open, setOpen, wrap } = usePopover()
  const [refreshingProviders, setRefreshingProviders] = useState(false)
  const providerRows = listProviderNotifications(isMockMode, runtimeSnapshot, providerCatalog)
  const connectedCount = providerRows.filter((p) => p.ready).length
  return (
    <div className="gb-notif-wrap" ref={wrap}>
      <IconButton
        label="Provider status and updates"
        title="Providers and usage"
        pressed={open}
        active={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Bell size={ICON_SIZE.sm} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </IconButton>
      {!isMockMode && connectedCount > 0 && (
        <span className="gb-notif-dot" aria-hidden="true" />
      )}
      {open && (
        <div className="gb-notif-popover" role="dialog" aria-label="Providers, usage and updates">
          <div className="gb-notif-head">
            <div>
              <strong>
                Ghost Bot v{appInfo?.version && appInfo.version !== '0.0.0' ? appInfo.version : '0.2.0-dev'}
              </strong>
              <div className="gb-muted" style={{ fontSize: 11 }}>
                {appInfo ? `${appInfo.platform} · ${appInfo.arch} · ${appInfo.sandboxed ? 'Sandboxed' : 'Desktop'}` : 'Local workspace'}
              </div>
            </div>
            {onRefreshProviders && (
              <IconButton
                label="Refresh providers and usage"
                title="Check provider status & usage"
                disabled={refreshingProviders}
                onClick={async () => {
                  setRefreshingProviders(true)
                  try {
                    await onRefreshProviders()
                  } finally {
                    setRefreshingProviders(false)
                  }
                }}
              >
                <RefreshCw
                  size={14}
                  strokeWidth={ICON_STROKE}
                  className={refreshingProviders ? 'gb-spin' : undefined}
                  aria-hidden="true"
                />
              </IconButton>
            )}
          </div>

          {runtimeSnapshot && runtimeSnapshot.usageWindows.length > 0 && (
            <div className="gb-notif-section">
              <div className="gb-section-label" style={{ marginBottom: 4 }}>
                Codex / ChatGPT Quota
              </div>
              {runtimeSnapshot.usageWindows.map((win) => (
                <div key={win.label} className="gb-notif-row">
                  <span>{formatUsageWindowLabel(win.label)}</span>
                  <span className="gb-badge">
                    {win.usedPercent !== null ? `${Math.round(win.usedPercent)}% used` : 'Unknown'}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="gb-notif-section">
            <div className="gb-section-label" style={{ marginBottom: 4 }}>
              Providers ({connectedCount}/{providerRows.length} ready)
            </div>
            <div className="gb-notif-providers">
              {providerRows.map((p) => (
                <div key={p.runtimeId} className="gb-notif-row" title={p.detail}>
                  <span className="gb-icon-inline" style={{ gap: 6 }}>
                    <span className={`gb-provider-status-dot${p.ready ? ' ready' : ''}`} aria-hidden="true" />
                    <span>{p.label}</span>
                  </span>
                  <span className="gb-muted" style={{ fontSize: 11 }}>{p.statusText}</span>
                </div>
              ))}
            </div>
          </div>

          {onOpenAccountsSettings && (
            <button
              type="button"
              className="gb-btn-outline"
              style={{ width: '100%', fontSize: 12, marginTop: 6 }}
              onClick={() => {
                setOpen(false)
                onOpenAccountsSettings()
              }}
            >
              Manage accounts &amp; models
            </button>
          )}
        </div>
      )}
    </div>
  )
}
