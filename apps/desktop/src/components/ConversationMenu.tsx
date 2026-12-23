import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SessionRecord } from '@ghost-bot/shared-types/ipc'
import { Archive, ArchiveRestore, Check, CheckCheck, ChevronDown, MessageSquare, Pencil, Search, Trash2, X } from 'lucide-react'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import { foldSearch, friendlyError } from '../state/userText.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'

export interface ConversationMenuProps {
  botId: string
  sessions: SessionRecord[]
  /** Undefined until they have been read. */
  archivedSessions?: SessionRecord[]
  activeSessionId?: string | null
  /** Each new number opens the menu on its Archived tab. */
  archivedRequest?: number
  onLoadArchived?: () => void
  onSelectSession: (sessionId: string) => void
  onNewChat?: () => void
  onRenameSession?: (sessionId: string, title: string) => Promise<void> | void
  onArchiveSession?: (sessionId: string) => Promise<void> | void
  onRestoreSession?: (sessionId: string) => Promise<void> | void
  /** Rejects when the conversation could not be deleted; the dialog shows why. */
  onDeleteSession?: (sessionId: string) => Promise<void>
  onDeleteArchived?: () => Promise<void>
  onMarkSessionRead?: (sessionId: string) => Promise<void> | void
}

const icon = { size: 13, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

function shortDate(iso: string): string {
  const date = new Date(iso)
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function formatRunIndicator(s: SessionRecord): string | null {
  if (s.activeRunId) return 'Running'
  if (s.unread) {
    if (s.lastCompletedRunStatus === 'failed') return 'Failed'
    if (s.lastCompletedRunStatus === 'awaiting_approval') return 'Approval'
    if (s.lastCompletedRunStatus === 'completed') return 'Done'
    return 'Unread'
  }
  return null
}

export function DeleteChatsDialog({ title, note, onDelete, onClose }: {
  title: string
  note?: string
  onDelete: () => Promise<void>
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useModalDialog(true, ref, () => { if (!busy) onClose() })
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await onDelete()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? friendlyError(err.message) : 'The chat could not be deleted')
      setBusy(false)
    }
  }
  return (
    <div className="gb-modal-backdrop" role="alertdialog" aria-modal="true" aria-labelledby="gb-delete-title" aria-describedby="gb-delete-text">
      <div ref={ref} tabIndex={-1} className="gb-modal gb-delete-dialog">
        <strong id="gb-delete-title">{title}</strong>
        <p id="gb-delete-text">You can't undo this. Files in the project are not touched.{note && ` ${note}`}</p>
        {error && <p role="alert" className="gb-delete-error">{error}</p>}
        <div className="gb-delete-actions">
          <button type="button" className="gb-btn-outline" data-autofocus disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="gb-btn-outline gb-btn-danger" disabled={busy} onClick={() => void confirm()}>
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** The bot's conversations: switch, rename, archive, restore, delete. */
export function ConversationMenu({
  botId, sessions, archivedSessions, activeSessionId, archivedRequest = 0, onLoadArchived, onSelectSession, onNewChat,
  onRenameSession, onArchiveSession, onRestoreSession, onDeleteSession, onDeleteArchived, onMarkSessionRead,
}: ConversationMenuProps) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'chats' | 'archived'>('chats')
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<SessionRecord | 'archived' | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)

  const show = (next: 'chats' | 'archived') => {
    setTab(next)
    setQuery('')
    setEditingId(null)
  }
  useEffect(() => {
    setOpen(false)
    setDeleting(null)
  }, [botId])
  // After the effect above, so a request that also changes the bot still ends open.
  useEffect(() => {
    if (!archivedRequest) return
    show('archived')
    setOpen(true)
  }, [archivedRequest])
  useEffect(() => {
    if (open) onLoadArchived?.()
  }, [open, botId])
  useEffect(() => {
    if (open) searchRef.current?.focus()
  }, [open, tab])

  useEffect(() => {
    if (!open || deleting) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (editingId) setEditingId(null)
      else setOpen(false)
    }
    const onPointerDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onPointerDown)
    }
  }, [open, deleting, editingId])

  const during = async (sessionId: string, work: () => Promise<void> | void) => {
    setBusyId(sessionId)
    try { await work() } finally { setBusyId(null) }
  }
  const submitRename = async (sessionId: string) => {
    const title = editTitle.trim()
    if (title && onRenameSession) await during(sessionId, () => onRenameSession(sessionId, title))
    setEditingId(null)
  }

  const unread = sessions.filter((s) => s.unread && s.id !== activeSessionId).length
  const archivedTab = tab === 'archived'
  const all = archivedTab ? archivedSessions : sessions
  const shown = (all ?? []).filter((s) => foldSearch(s.title).includes(foldSearch(query.trim())))
  const deletable = (archivedSessions ?? []).filter((s) => !s.linked).length
  const kept = (archivedSessions ?? []).length - deletable

  return (
    <div className="gb-conv-popover-wrap" ref={wrapRef}>
      <IconButton
        label="Manage conversations"
        title="Chats"
        pressed={open}
        active={open}
        onClick={() => {
          show('chats')
          setOpen(!open)
        }}
      >
        <ChevronDown {...icon} />
      </IconButton>
      {unread > 0 && (
        <span className="gb-unread-pill" aria-label={`${unread} unread conversation${unread === 1 ? '' : 's'}`}>{unread}</span>
      )}
      {open && (
        <div className="gb-conv-popover" role="dialog" aria-label="Conversations">
          <div className="gb-conv-popover-head">
            <div className="gb-context-tabs gb-conv-tabs" role="tablist" aria-label="Conversations">
              <button type="button" role="tab" aria-selected={!archivedTab} className={`gb-context-tab${archivedTab ? '' : ' active'}`} onClick={() => show('chats')}>
                Chats <span>{sessions.length}</span>
              </button>
              <button type="button" role="tab" aria-selected={archivedTab} className={`gb-context-tab${archivedTab ? ' active' : ''}`} onClick={() => show('archived')}>
                Archived {archivedSessions && <span>{archivedSessions.length}</span>}
              </button>
            </div>
            {onNewChat && !archivedTab && (
              <button
                type="button"
                className="gb-btn-outline gb-btn-sm"
                onClick={() => {
                  onNewChat()
                  setOpen(false)
                }}
              >
                <MessageSquare {...icon} />
                New
              </button>
            )}
          </div>
          <div className="gb-search-wrap gb-conv-search">
            <Search size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} className="gb-search-icon" aria-hidden="true" />
            <input
              ref={searchRef}
              className="gb-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name"
              aria-label={archivedTab ? 'Search archived chats' : 'Search chats'}
            />
          </div>
          <div className="gb-conv-list" role="list">
            {shown.map((s) => {
              const isActive = !archivedTab && s.id === activeSessionId
              const indicator = archivedTab ? null : formatRunIndicator(s)
              const isBusy = busyId === s.id
              if (editingId === s.id) {
                return (
                  <div key={s.id} role="listitem" className="gb-conv-item" data-session-id={s.id}>
                    <form
                      className="gb-conv-rename"
                      onSubmit={(e) => {
                        e.preventDefault()
                        void submitRename(s.id)
                      }}
                    >
                      <input type="text" value={editTitle} maxLength={120} aria-label="Rename conversation" onChange={(e) => setEditTitle(e.target.value)} autoFocus />
                      <IconButton label="Save title" type="submit" disabled={isBusy}><Check {...icon} /></IconButton>
                      <IconButton label="Cancel rename" onClick={() => setEditingId(null)} disabled={isBusy}><X {...icon} /></IconButton>
                    </form>
                  </div>
                )
              }
              const line = (
                <>
                  <span className="gb-conv-title" title={s.title}>
                    {s.title}
                  </span>
                  {indicator && <span className="gb-badge">{indicator}</span>}
                  <time className="gb-muted" dateTime={s.archivedAt ?? s.updatedAt} title={s.archivedAt ? `Archived ${new Date(s.archivedAt).toLocaleString()}` : undefined}>
                    {shortDate(s.archivedAt ?? s.updatedAt)}
                  </time>
                </>
              )
              return (
                <div key={s.id} role="listitem" className={`gb-conv-item${isActive ? ' active' : ''}`} data-session-id={s.id}>
                  {archivedTab ? <div className="gb-conv-select">{line}</div> : (
                    <button
                      type="button"
                      className="gb-conv-select"
                      aria-current={isActive || undefined}
                      onClick={() => {
                        onSelectSession(s.id)
                        setOpen(false)
                      }}
                    >
                      {line}
                    </button>
                  )}
                  <div className="gb-conv-actions">
                    {archivedTab ? onRestoreSession && (
                      <IconButton label={`Restore ${s.title}`} title="Restore" disabled={isBusy} onClick={() => void during(s.id, () => onRestoreSession(s.id))}>
                        <ArchiveRestore {...icon} />
                      </IconButton>
                    ) : (
                      <>
                        {s.unread && onMarkSessionRead && (
                          <IconButton label={`Mark ${s.title} read`} title="Mark read" disabled={isBusy} onClick={() => void during(s.id, () => onMarkSessionRead(s.id))}>
                            <CheckCheck {...icon} />
                          </IconButton>
                        )}
                        {onRenameSession && (
                          <IconButton
                            label={`Rename ${s.title}`}
                            title="Rename"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingId(s.id)
                              setEditTitle(s.title)
                            }}
                          >
                            <Pencil {...icon} />
                          </IconButton>
                        )}
                        {onArchiveSession && (
                          <IconButton label={`Archive ${s.title}`} title="Archive" disabled={isBusy} onClick={() => void during(s.id, () => onArchiveSession(s.id))}>
                            <Archive {...icon} />
                          </IconButton>
                        )}
                      </>
                    )}
                    {onDeleteSession && (
                      <IconButton label={`Delete ${s.title}`} title="Delete" disabled={isBusy} onClick={() => setDeleting(s)}>
                        <Trash2 {...icon} />
                      </IconButton>
                    )}
                  </div>
                </div>
              )
            })}
            {shown.length === 0 && (
              <p className="gb-conv-empty gb-muted">
                {!all ? 'Loading…' : all.length ? 'No chat has that name' : archivedTab ? 'No archived chats' : 'No chats'}
              </p>
            )}
          </div>
          {archivedTab && onDeleteArchived && deletable > 0 && (
            <div className="gb-conv-foot">
              <button type="button" className="gb-btn-outline gb-btn-sm gb-btn-danger" onClick={() => setDeleting('archived')}>
                <Trash2 {...icon} />
                Delete all archived
              </button>
            </div>
          )}
        </div>
      )}
      {deleting && createPortal(
        <DeleteChatsDialog
          title={deleting === 'archived' ? `Delete ${deletable} archived ${deletable === 1 ? 'chat' : 'chats'}?` : `Delete "${deleting.title}"?`}
          note={deleting === 'archived' && kept ? `${kept} more ${kept === 1 ? 'belongs' : 'belong'} to a group or a routine and will stay.` : undefined}
          onDelete={async () => {
            await (deleting === 'archived' ? onDeleteArchived?.() : onDeleteSession?.(deleting.id))
            // The button that opened the dialog is gone with its row.
            window.setTimeout(() => searchRef.current?.focus())
          }}
          onClose={() => setDeleting(null)}
        />, document.body)}
    </div>
  )
}
