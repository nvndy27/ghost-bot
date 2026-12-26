import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { PersistedMessage, SessionRecord } from '@ghost-bot/shared-types/ipc'
import { Archive, ArchiveRestore, Check, CheckCheck, ChevronDown, Pencil, Search, SquarePen, Trash2, X } from 'lucide-react'
import { AskDialog, useTopLayer } from './AskDialog.tsx'
import { useFloating } from './Menu.tsx'
import { useModalDialog } from '../hooks/useModalDialog.ts'
import { foldSearch, errorText, shortDate } from '../state/userText.ts'
import type { ToolStep } from '../types/workspace.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { AssistantMessage, ToolActivityCard, UserMessage } from './MessageList.tsx'

export interface ConversationMenuProps {
  /** The bot's name with its marks: pressing it opens the list. */
  trigger: ReactNode
  label: string
  title: string
  botId: string
  sessions: SessionRecord[]
  /** Undefined until they have been read. */
  archivedSessions?: SessionRecord[]
  activeSessionId?: string | null
  /** True opens the menu on its Archived tab, once; `onArchivedShown` takes it back. */
  archivedRequest?: boolean
  onArchivedShown?: () => void
  /** The menu opened: read both lists again. */
  onLoadArchived?: () => void
  onSelectSession: (sessionId: string) => void
  onNewChat?: () => void
  onRenameSession?: (sessionId: string, title: string) => Promise<void> | void
  onArchiveSession?: (sessionId: string) => Promise<void> | void
  onRestoreSession?: (sessionId: string) => Promise<void> | void
  /** Rejects when the conversation could not be deleted; the dialog shows why. */
  onDeleteSession?: (sessionId: string) => Promise<void>
  onDeleteArchived?: () => Promise<void>
  /** Stops a chat's running reply and resolves once it has stopped, before it is archived or deleted. */
  onStopRun?: (runId: string) => Promise<void>
  onMarkSessionRead?: (sessionId: string) => Promise<void> | void
}

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

/** What a chat's row says besides its name: a reply being written, a new one, or a stop. */
function RunMark({ session }: { session: SessionRecord }) {
  if (session.activeRunId) return <i className="pp-spin" role="img" title="Running" aria-label="Running" />
  if (!session.unread) return null
  if (session.lastCompletedRunStatus === 'failed') return <span className="gb-badge">Failed</span>
  if (session.lastCompletedRunStatus === 'awaiting_approval') return <span className="gb-badge">Approval</span>
  return <i className="gb-new-dot" role="img" title="New reply" aria-label="New reply" />
}

/** An archived chat, read-only: its messages, no box. Restore it to write in it again. */
function ArchivedChatView({ session, onRestore, onClose }: { session: SessionRecord; onRestore?: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [messages, setMessages] = useState<PersistedMessage[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useTopLayer(ref)
  useModalDialog(true, ref, onClose)
  useEffect(() => {
    let live = true
    void window.ghostBot?.listMessages({ sessionId: session.id, limit: 200 })
      .then((res) => { if (live) setMessages(res.messages) })
      .catch((err: unknown) => { if (live) setError(errorText(err, 'The chat could not be opened.')) })
    return () => { live = false }
  }, [session.id])
  return (
    <div className="gb-modal-backdrop" popover="manual" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} tabIndex={-1} className="gb-modal gb-archived-view" role="dialog" aria-modal="true" aria-labelledby="gb-archived-title">
        <div className="gb-modal-head">
          <strong id="gb-archived-title">{session.title}</strong>
          <span className="gb-badge">Archived · read-only</span>
          {onRestore && <button type="button" className="gb-btn-outline gb-btn-sm" onClick={onRestore}>Restore to write</button>}
          <IconButton label="Close" onClick={onClose}><X size={ICON_SIZE.md} strokeWidth={ICON_STROKE} aria-hidden="true" /></IconButton>
        </div>
        <div className="gb-archived-messages">
          {error ? <p role="alert">{error}</p> : !messages ? <p className="gb-muted">Loading…</p>
            : !messages.length ? <p className="gb-muted">No messages.</p>
            : messages.map((m) => m.role === 'user'
              ? <UserMessage key={m.id} text={m.text} time={new Date(m.createdAt).toLocaleString()} />
              : <div key={m.id} className="gb-archived-reply">
                {Array.isArray(m.meta?.tools) && m.meta.tools.length > 0 && <ToolActivityCard tools={m.meta.tools as ToolStep[]} />}
                <AssistantMessage text={m.text} />
              </div>)}
        </div>
      </div>
    </div>
  )
}

/** The bot's conversations: switch, rename, archive, restore, delete. */
export function ConversationMenu({
  trigger, label, title, botId, sessions, archivedSessions, activeSessionId, archivedRequest = false, onArchivedShown, onLoadArchived, onSelectSession, onNewChat,
  onRenameSession, onArchiveSession, onRestoreSession, onDeleteSession, onDeleteArchived, onMarkSessionRead, onStopRun,
}: ConversationMenuProps) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<'chats' | 'archived'>('chats')
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [asked, setDeleting] = useState<SessionRecord | 'archived' | null>(null)
  // A reply may start or end while the question is open.
  const deleting = asked && asked !== 'archived' ? sessions.find((s) => s.id === asked.id) ?? asked : asked
  const [renameError, setRenameError] = useState<string | null>(null)
  const [confirmArchive, setConfirmArchive] = useState<string | null>(null)
  const [viewing, setViewing] = useState<SessionRecord | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  useFloating(open, buttonRef, boxRef)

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
    onArchivedShown?.()
  }, [archivedRequest])
  useEffect(() => {
    if (open) onLoadArchived?.()
  }, [open, botId])
  useEffect(() => {
    if (open) searchRef.current?.focus()
  }, [open, tab])

  useEffect(() => {
    if (!open || deleting || viewing) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (editingId) setEditingId(null)
      else { setOpen(false); buttonRef.current?.focus() }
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
  }, [open, deleting, editingId, viewing])

  const during = async (sessionId: string, work: () => Promise<void> | void) => {
    setBusyId(sessionId)
    try { await work() } finally { setBusyId(null) }
  }
  const submitRename = async (sessionId: string) => {
    const title = editTitle.trim()
    if (!title) { setRenameError('Give the chat a name.'); return }
    if (onRenameSession) await during(sessionId, () => onRenameSession(sessionId, title))
    setEditingId(null)
  }
  const stopFirst = async (s: SessionRecord) => { if (s.activeRunId && onStopRun) await onStopRun(s.activeRunId) }
  const archive = (s: SessionRecord) => {
    if (s.activeRunId && confirmArchive !== s.id) { setConfirmArchive(s.id); return }
    setConfirmArchive(null)
    void during(s.id, async () => { await stopFirst(s); await onArchiveSession?.(s.id) })
  }

  const unread = sessions.filter((s) => s.unread && s.id !== activeSessionId).length
  const archivedTab = tab === 'archived'
  const all = archivedTab ? archivedSessions : sessions
  const shown = (all ?? []).filter((s) => foldSearch(s.title).includes(foldSearch(query.trim())))
  const deletable = (archivedSessions ?? []).filter((s) => !s.linked).length
  const kept = (archivedSessions ?? []).length - deletable

  return (
    <div className="gb-conv-popover-wrap" ref={wrapRef}>
      <button ref={buttonRef} type="button" className="gb-chat-switch" aria-label={label} title={title} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { show('chats'); setOpen(!open) }}>
        {trigger}<ChevronDown size={ICON_SIZE.xs} strokeWidth={ICON_STROKE} aria-hidden="true" /></button>
      {unread > 0 && (
        <span className="gb-unread-pill" aria-label={`${unread} unread conversation${unread === 1 ? '' : 's'}`}>{unread}</span>
      )}
      {open && (
        <div ref={boxRef} popover="manual" className="gb-menu gb-menu--float gb-conv-popover" role="dialog" aria-label="Conversations">
          <div className="gb-conv-popover-head">
            <div className="gb-seg" role="group" aria-label="Chats">
              <button type="button" aria-pressed={!archivedTab} onClick={() => show('chats')}>Chats {sessions.length}</button>
              <button type="button" aria-pressed={archivedTab} onClick={() => show('archived')}>Archived {archivedSessions?.length}</button>
            </div>
            {onNewChat && <button type="button" className="gb-btn" onClick={() => { onNewChat(); setOpen(false) }}><SquarePen {...icon} />New chat</button>}
          </div>
          <label className="gb-find gb-find--raised"><Search {...icon} />
            <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label={archivedTab ? 'Search archived chats' : 'Search chats'} /></label>
          <div className="gb-conv-list" role="list">
            {shown.map((s) => {
              const isActive = !archivedTab && s.id === activeSessionId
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
                      <input type="text" value={editTitle} maxLength={120} aria-label="Rename conversation" aria-invalid={Boolean(renameError)}
                        onChange={(e) => { setEditTitle(e.target.value); setRenameError(null) }} autoFocus
                        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditingId(null) } }} />
                      <IconButton label="Save title" type="submit" disabled={isBusy}><Check {...icon} /></IconButton>
                      <IconButton label="Cancel rename" onClick={() => setEditingId(null)} disabled={isBusy}><X {...icon} /></IconButton>
                    </form>
                    {renameError && <p role="alert" className="gb-conv-error">{renameError}</p>}
                  </div>
                )
              }
              const line = (
                <>
                  <span className="gb-conv-title" title={s.title}>
                    {s.title}
                  </span>
                  {!archivedTab && <RunMark session={s} />}
                  <time className="gb-muted" dateTime={s.archivedAt ?? s.updatedAt} title={s.archivedAt ? `Archived ${new Date(s.archivedAt).toLocaleString()}` : undefined}>
                    {shortDate(s.archivedAt ?? s.updatedAt)}
                  </time>
                </>
              )
              return (
                <div key={s.id} role="listitem" className={`gb-conv-item${isActive ? ' active' : ''}${archivedTab ? ' archived' : ''}`} data-session-id={s.id}>
                  {archivedTab ? <button type="button" className="gb-conv-select" title="Open read-only" onClick={() => setViewing(s)}>{line}</button> : confirmArchive === s.id ? (
                    <div className="gb-conv-select gb-conv-confirm" role="alert">
                      <span>Stop the reply, then archive?</span>
                      <button type="button" className="gb-btn-outline gb-btn-sm" disabled={isBusy} onClick={() => archive(s)}>Stop and archive</button>
                      <button type="button" className="gb-btn-outline gb-btn-sm" onClick={() => setConfirmArchive(null)}>Cancel</button>
                    </div>
                  ) : (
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
                              setRenameError(null)
                            }}
                          >
                            <Pencil {...icon} />
                          </IconButton>
                        )}
                        {onArchiveSession && (
                          <IconButton label={`Archive ${s.title}`} title={s.activeRunId ? 'Stop and archive' : 'Archive'} disabled={isBusy} onClick={() => archive(s)}>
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
              <button type="button" className="gb-list-row danger" onClick={() => setDeleting('archived')}><Trash2 {...icon} />Delete all archived</button>
            </div>
          )}
        </div>
      )}
      {viewing && createPortal(
        <ArchivedChatView session={viewing} onClose={() => setViewing(null)}
          onRestore={onRestoreSession && (() => { const id = viewing.id; setViewing(null); void during(id, () => onRestoreSession(id)) })} />, document.body)}
      {deleting && createPortal(
        <AskDialog
          title={deleting === 'archived' ? `Delete ${deletable} archived ${deletable === 1 ? 'chat' : 'chats'}?` : `Delete "${deleting.title}"?`}
          text="You can't undo this."
          note={`Files in the project are not touched.${deleting === 'archived' && kept ? ` ${kept} more ${kept === 1 ? 'belongs' : 'belong'} to a group or a routine and will stay.` : ''}`}
          confirm={deleting !== 'archived' && deleting.activeRunId ? 'Stop and delete' : 'Delete'} failed="The chat could not be deleted"
          onConfirm={async () => {
            if (deleting !== 'archived') await stopFirst(deleting)
            await (deleting === 'archived' ? onDeleteArchived?.() : onDeleteSession?.(deleting.id))
            // The button that opened the dialog is gone with its row.
            window.setTimeout(() => searchRef.current?.focus())
          }}
          onClose={() => setDeleting(null)}
        />, document.body)}
    </div>
  )
}
