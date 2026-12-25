import { useEffect, useRef, useState } from 'react'
import { MessageCircle, RotateCcw, Search, Trash2 } from 'lucide-react'
import type { SessionRecord, TeamRecordDto } from '@ghost-bot/shared-types/ipc'
import type { WorkspaceBot } from '../types/workspace.ts'
import { ICON_SIZE, ICON_STROKE, IconButton } from './IconButton.tsx'
import { TeamAvatar } from './TeamAvatar.tsx'
import { errorText, foldSearch, shortDate } from '../state/userText.ts'

/** Archived chats of any bot and archived groups: read, restore, delete. */
export interface ArchivedSource {
  chats: (botIds: string[]) => Promise<SessionRecord[]>
  groups: () => Promise<TeamRecordDto[]>
  restoreChat: (session: SessionRecord) => Promise<void>
  restoreGroup: (teamId: string) => Promise<void>
}

export type ArchivedDelete = { kind: 'chat'; session: SessionRecord } | { kind: 'chats'; sessions: SessionRecord[] } | { kind: 'group'; team: TeamRecordDto }

const icon = { size: ICON_SIZE.sm, strokeWidth: ICON_STROKE, 'aria-hidden': true } as const

export function ArchivedPanel({ source, bots, allBots, inScope, onDelete }: {
  source: ArchivedSource
  /** The bots whose chats are listed: those of one project, or the personal ones. */
  bots: WorkspaceBot[]
  allBots: WorkspaceBot[]
  /** Whether a group belongs to that project, or to no project. */
  inScope: (team: TeamRecordDto) => boolean
  /** Asks first, in a dialog of its own. */
  onDelete: (what: ArchivedDelete) => void
}) {
  const [tab, setTab] = useState<'chats' | 'groups'>('chats')
  const [query, setQuery] = useState('')
  const [chats, setChats] = useState<SessionRecord[] | null>(null)
  const [groups, setGroups] = useState<TeamRecordDto[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const live = useRef(true)
  const load = async () => {
    try {
      const [sessions, teams] = await Promise.all([source.chats(bots.map(bot => bot.id)), source.groups()])
      if (!live.current) return
      setChats(sessions)
      setGroups(teams.filter(inScope))
    } catch (err) { if (live.current) setError(errorText(err, 'The archive could not be read')) }
  }
  useEffect(() => { live.current = true; void load(); return () => { live.current = false } }, [])
  const restore = async (id: string, work: () => Promise<void>) => {
    setBusy(id)
    setError(null)
    try { await work(); await load() } catch (err) { setError(errorText(err, 'It could not be restored')) } finally { if (live.current) setBusy(null) }
  }
  const wanted = foldSearch(query.trim())
  const all = tab === 'chats' ? chats : groups
  const shownChats = (chats ?? []).filter(item => foldSearch(item.title).includes(wanted))
  const shownGroups = (groups ?? []).filter(item => foldSearch(item.name).includes(wanted))
  // A chat that belongs to a group or a routine stays until that is deleted.
  const deletable = (chats ?? []).filter(item => !item.linked)
  const nameOf = (id: string) => allBots.find(bot => bot.id === id)?.name ?? 'Removed bot'
  return <div className="gb-archive">
    <div className="gb-archive-head">
      <strong>Archived</strong>
      <span className="gb-seg" role="group" aria-label="Show">
        {(['chats', 'groups'] as const).map(value => <button key={value} type="button" aria-pressed={tab === value} onClick={() => { setTab(value); setQuery('') }}>
          {value === 'chats' ? 'Chats' : 'Groups'}{(value === 'chats' ? chats : groups) && ` ${(value === 'chats' ? chats : groups)!.length}`}</button>)}
      </span>
    </div>
    <label className="gb-find gb-find--raised"><Search {...icon} />
      <input data-autofocus value={query} onChange={event => setQuery(event.target.value)} aria-label={`Search archived ${tab}`} placeholder={`Search archived ${tab}`} /></label>
    {error && <p role="alert" className="gb-archive-note" data-error>{error}</p>}
    <div className="gb-archive-list">
      {tab === 'chats' ? shownChats.map(item => <ArchivedRow key={item.id} name={item.title} note={`${nameOf(item.agentId)} · ${shortDate(item.archivedAt ?? item.updatedAt)}`}
        mark={<MessageCircle {...icon} />} busy={busy === item.id} onRestore={() => void restore(item.id, () => source.restoreChat(item))}
        onDelete={() => onDelete({ kind: 'chat', session: item })} />)
        : shownGroups.map(item => <ArchivedRow key={item.id} name={item.name}
          note={[item.memberBotIds.map(nameOf).join(', '), item.archivedAt && shortDate(item.archivedAt)].filter(Boolean).join(' · ')}
          mark={<TeamAvatar appearance={item.appearance} memberIds={item.memberBotIds} bots={allBots} size={20} />} busy={busy === item.id}
          onRestore={() => void restore(item.id, () => source.restoreGroup(item.id))} onDelete={() => onDelete({ kind: 'group', team: item })} />)}
      {!(tab === 'chats' ? shownChats : shownGroups).length && !error && <p className="gb-archive-note">
        {!all ? 'Loading…' : all.length ? 'Nothing has that name' : tab === 'chats' ? 'No archived chats' : 'No archived groups'}</p>}
    </div>
    {tab === 'chats' && deletable.length > 0 && <button type="button" className="gb-list-row danger gb-archive-all" onClick={() => onDelete({ kind: 'chats', sessions: deletable })}>
      <Trash2 {...icon} />Delete all archived chats</button>}
  </div>
}

export function ArchivedRow({ name, note, mark, busy, onRestore, onDelete }: { name: string; note: string; mark: React.ReactNode; busy: boolean; onRestore: () => void; onDelete: () => void }) {
  return <div className="gb-archive-row">
    {mark}
    <span className="gb-archive-text"><span title={name}>{name}</span><small title={note}>{note}</small></span>
    <IconButton label={`Restore ${name}`} title="Restore" disabled={busy} onClick={onRestore}><RotateCcw {...icon} /></IconButton>
    <IconButton label={`Delete ${name}`} title="Delete" disabled={busy} onClick={onDelete}><Trash2 {...icon} /></IconButton>
  </div>
}
