import { useEffect, useRef, useState } from 'react'
import { Archive, RotateCcw, Trash2 } from 'lucide-react'
import type { TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import { ICON_STROKE } from './IconButton.tsx'
import { friendlyError, shortDate } from '../state/userText.ts'

type Props = {
  bots: readonly { id: string; name: string }[]
  loadArchived: () => Promise<TeamRecordDto[]>
  onRestore: (teamId: string) => Promise<void>
  onDelete: (teamId: string) => Promise<void>
}

/** "Archived" beside Groups: archived groups with Restore, and Delete that asks first. */
export function ArchivedGroupsMenu({ bots, loadArchived, onRestore, onDelete }: Props) {
  const [open, setOpen] = useState(false)
  const [groups, setGroups] = useState<TeamRecordDto[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const wrap = useRef<HTMLDivElement>(null)

  const reload = () => loadArchived().then(setGroups, (err: unknown) => setError(friendlyError(err instanceof Error ? err.message : String(err))))
  useEffect(() => {
    if (!open) return
    setError(null)
    void reload()
    const outside = (event: MouseEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', outside)
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('mousedown', outside); window.removeEventListener('keydown', escape) }
  }, [open])

  const act = async (teamId: string, action: (id: string) => Promise<void>) => {
    setBusy(teamId)
    setError(null)
    try {
      await action(teamId)
      await reload()
    } catch (err) {
      setError(friendlyError(err instanceof Error ? err.message : String(err)))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="gb-archived-groups" ref={wrap}>
      <button type="button" className="gb-row-action-btn" aria-expanded={open} aria-haspopup="dialog"
        aria-label="Archived groups" title="Archived groups" onClick={() => setOpen(value => !value)}>
        <Archive size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
      </button>
      {open && (
        <div className="gb-popover-menu gb-archived-groups-menu" role="dialog" aria-label="Archived groups">
          {groups === null && !error && <p className="gb-muted gb-delete-warning">Loading...</p>}
          {groups?.length === 0 && <p className="gb-muted gb-delete-warning">No archived groups.</p>}
          {groups?.map(team => <ArchivedGroupRow key={team.id} team={team} busy={busy === team.id}
            members={team.memberBotIds.map(id => bots.find(bot => bot.id === id)?.name ?? 'Removed bot')}
            onRestore={() => void act(team.id, onRestore)} onDelete={() => void act(team.id, onDelete)} />)}
          {error && <p role="alert" className="gb-delete-warning gb-archived-groups-error">{error}</p>}
        </div>
      )}
    </div>
  )
}

export function ArchivedGroupRow({ team, members = [], busy, onRestore, onDelete }: { team: TeamRecordDto; members?: string[]; busy: boolean; onRestore: () => void; onDelete: () => void }) {
  const [asking, setAsking] = useState(false)
  if (asking) {
    return (
      <div className="gb-archived-group" role="alertdialog" aria-label={`Delete ${team.name}?`}>
        <p className="gb-delete-warning">Delete {team.name} for good? Its runs and messages go too. This cannot be undone.</p>
        <div className="gb-archived-group-actions">
          <button type="button" data-autofocus autoFocus onClick={() => setAsking(false)}>Cancel</button>
          <button type="button" className="danger" disabled={busy}
            // A double-click on Delete must not also confirm.
            onClick={event => { if (event.detail > 1) return; onDelete() }}>
            <Trash2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" /><span>Delete forever</span>
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="gb-archived-group">
      <span className="gb-archived-group-name" title={team.name}>{team.name}</span>
      <span className="gb-muted gb-archived-group-note" title={members.join(', ')}>
        {team.archivedAt && <time dateTime={team.archivedAt} title={new Date(team.archivedAt).toLocaleString()}>Archived {shortDate(team.archivedAt)}</time>}
        {members.length > 0 && ` · ${members.join(', ')}`}</span>
      <div className="gb-archived-group-actions">
        <button type="button" disabled={busy} onClick={onRestore}>
          <RotateCcw size={13} strokeWidth={ICON_STROKE} aria-hidden="true" /><span>Restore</span>
        </button>
        <button type="button" className="danger" disabled={busy} aria-label={`Delete ${team.name}`} onClick={() => setAsking(true)}>
          <Trash2 size={13} strokeWidth={ICON_STROKE} aria-hidden="true" /><span>Delete</span>
        </button>
      </div>
    </div>
  )
}
