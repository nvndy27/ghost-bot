import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { DiffText } from '../components/DiffText.tsx'
import { numberedRows, type DiffRow } from '../components/diffLines.ts'
import { NOTE_LIMIT, NOTE_TEXT_LIMIT, deleteNotes, deletedNotes, draftsFor, formatNotes, isUnsaved, noteRange, notesFor, placeNote, setDraft, settleNote, undoDelete, updateNotes, watchNotes, type DiffNote, type NoteDraft } from '../state/diffNotes.ts'
import { currentChat, requestWorkspace, watchChat } from './workspaceEvents.ts'

export const useNotes = (key: string) => useSyncExternalStore(watchNotes, () => notesFor(key))
const useDrafts = (key: string) => useSyncExternalStore(watchNotes, () => draftsFor(key))
const useOpenChat = () => useSyncExternalStore(watchChat, currentChat)
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const rangeLabel = (side: DiffNote['side'], start: number, end: number) =>
  (side === 'old' ? 'Removed line' : 'Line') + (start === end ? ` ${start}` : `s ${start}-${end}`)
const rowLabel = (row: DiffRow) =>
  `${row.kind === 'add' ? 'Added line' : row.kind === 'del' ? 'Removed line' : 'Line'} ${row.now ?? row.old}: ${row.text.slice(1)}`
const pickable = (row: DiffRow | undefined) => row !== undefined && (row.old !== undefined || row.now !== undefined)

/** The diff of one half of an uncommitted file, where a person can write notes on its lines for the bot. */
export function DiffWithNotes({ text, path, staged, split, className, notesKey }: {
  text: string; path: string; staged: boolean; /** The file also has changes in the other half. */ split: boolean; className?: string; notesKey: string }) {
  const rows = useMemo(() => numberedRows(text), [text])
  const all = useNotes(notesKey)
  const notes = useMemo(() => all.filter(note => note.path === path && (!split || Boolean(note.staged) === staged)), [all, path, split, staged])
  const places = useMemo(() => new Map(notes.map(note => [note.id, placeNote(rows, note)])), [rows, notes])
  const draft = useDrafts(notesKey).find(item => item.path === path && item.staged === staged)
  const first = rows.findIndex(row => pickable(row))
  const [active, setActive] = useState(first)
  const [selected, setSelected] = useState<readonly [number, number]>()
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<number | null>(null)
  const focusRow = useRef<number | null>(null)
  const hint = useId()
  const full = all.length >= NOTE_LIMIT

  useEffect(() => { if (!pickable(rows[active])) setActive(first) }, [rows])
  // A note follows its code when the diff changes, or is marked outdated; the new numbers go to the chat.
  useEffect(() => {
    updateNotes(notesKey, list => {
      const next = list.map(note => notes.some(item => item.id === note.id) ? settleNote(rows, note, split) : note)
      return next.some((note, index) => note !== list[index]) ? next : list
    })
  }, [rows, notesKey, path, split, staged])
  useEffect(() => {
    if (focusRow.current === null) return
    box.current?.querySelector<HTMLElement>(`[data-row="${focusRow.current}"]`)?.focus()
    focusRow.current = null
  })

  // Several lines are chosen inside one hunk: going past its edge stops there.
  const clamp = (anchor: number, to: number) => {
    let at = anchor
    const step = to > anchor ? 1 : -1
    while (at !== to && pickable(rows[at + step]) && rows[at + step]!.hunk === rows[anchor]!.hunk) at += step
    return at
  }
  /** A note being written is never thrown away by another click: that one gets the cursor back instead. */
  const writingFirst = () => {
    if (!draft || !isUnsaved(draft)) return false
    const area = box.current?.querySelector<HTMLTextAreaElement>('.gb-diff-note textarea')
    area?.scrollIntoView({ block: 'nearest' }); area?.focus()
    return true
  }
  const write = (next: NoteDraft | undefined) => setDraft(notesKey, path, staged, next)
  const open = (from: number, to: number) => {
    if (writingFirst()) return
    const [a, b] = [Math.min(from, to), Math.max(from, to)]
    const range = noteRange(rows, a, b)
    if (!range) return
    setSelected([a, b]); setActive(b); write({ path, staged, text: '', from: '', ...range })
  }
  const close = (row: number) => { write(undefined); setSelected(undefined); setActive(row); focusRow.current = row }
  const rowAt = (target: EventTarget | null) => Number((target as Element | null)?.closest?.('[data-row]')?.getAttribute('data-row') ?? -1)

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || !(event.target as Element).closest('.gb-diff-add')) return
    const row = rowAt(event.target)
    if (!pickable(rows[row])) return
    event.preventDefault()
    if (event.shiftKey) {
      const anchor = selected?.[0] ?? active
      return open(anchor, pickable(rows[anchor]) ? clamp(anchor, row) : row)
    }
    drag.current = row
    setSelected([row, row])
    let end = row
    const over = (move: globalThis.MouseEvent) => {
      const at = rowAt(move.target)
      if (at >= 0 && drag.current !== null) { end = clamp(drag.current, at); setSelected([drag.current, end]) }
    }
    window.addEventListener('mouseover', over)
    window.addEventListener('mouseup', () => {
      window.removeEventListener('mouseover', over)
      if (drag.current !== null) open(drag.current, end)
      drag.current = null
    }, { once: true })
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const row = rowAt(event.target)
    if (row < 0 || !(event.target as Element).matches('[data-row]')) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      if (event.shiftKey) {
        const anchor = selected?.[0] ?? row
        const end = clamp(anchor, row + step)
        setSelected([anchor, end]); setActive(end); focusRow.current = end
        return
      }
      let next = row + step
      while (rows[next] && !pickable(rows[next])) next += step
      if (!rows[next]) return
      setSelected(undefined); setActive(next); focusRow.current = next
    } else if ((event.key === 'Enter' || event.key.toLowerCase() === 'c') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      open(selected?.[0] ?? row, selected?.[1] ?? row)
    } else if (event.key === 'Escape' && selected) {
      event.preventDefault(); event.stopPropagation()
      setSelected(undefined)
    }
  }

  const save = (value: string, row: number) => {
    if (!draft) return
    saveDraft(notesKey, draft, value, draftRow === undefined && !draft.noteId)
    close(row)
  }
  const edit = (note: DiffNote) => {
    if (!writingFirst()) write({ path, staged, noteId: note.id, text: note.text, from: note.text, side: note.side, start: note.start, end: note.end, quote: note.quote })
  }
  const remove = (note: DiffNote, row: number) => {
    if (draft && draft.noteId !== note.id && writingFirst()) return
    deleteNotes(notesKey, item => item.id === note.id); close(row)
  }
  const editor = (row: number) => draft && <NoteEditor key={draft.noteId ?? 'new'} label={rangeLabel(draft.side, draft.start, draft.end)} initial={draft.from} text={draft.text}
    full={full && !draft.noteId} onChange={text => write({ ...draft, text })} onSave={value => save(value, row)} onCancel={() => close(row)} />
  const card = (note: DiffNote, row: number) => draft?.noteId === note.id ? editor(row)
    : <NoteCard key={note.id} note={note} onEdit={() => edit(note)} onDelete={() => remove(note, row)} />
  const byRow = new Map<number, DiffNote[]>()
  for (const note of notes) {
    const place = places.get(note.id)
    if (place) byRow.set(place.row, [...(byRow.get(place.row) ?? []), note])
  }
  const outdated = notes.filter(note => !places.get(note.id))
  // Lines this new note is on, found again after a refresh; undefined when they are gone from the diff.
  const draftRow = draft && !draft.noteId ? placeNote(rows, { ...draft, id: '' })?.row : undefined
  const lost = draft && !draft.noteId && draftRow === undefined ? draft : undefined

  return <div ref={box} className="gb-diff-notes" onMouseDown={onMouseDown} onKeyDown={onKeyDown}>
    <p id={hint} className="wt-sr-only">Arrow keys move between lines, Shift with arrows chooses more lines, Enter or C writes a note.</p>
    <DiffText path={path} testId="project-git-diff" className={className} text={text} notes={{
      active, selected, describedBy: hint, label: rowLabel,
      before: (outdated.length > 0 || lost) && <div className="gb-diff-notes-outdated" aria-label="Notes no longer in this diff">
        {lost && <><p>These lines changed while you were writing.</p><Quote lines={lost.quote} />{editor(active)}</>}
        {outdated.map(note => card(note, active))}</div>,
      after: index => {
        const here = byRow.get(index)
        if (!here && draftRow !== index) return null
        return <>
          {here?.map(note => card(note, index))}
          {draftRow === index && editor(index)}
        </>
      },
    }} />
  </div>
}

/** Saves what is being written; a new note whose lines are gone is kept as outdated. */
function saveDraft(notesKey: string, draft: NoteDraft, value: string, outdated: boolean) {
  const text = value.trim().slice(0, NOTE_TEXT_LIMIT)
  if (!text) return
  const { path, staged, side, start, end, quote, noteId } = draft
  updateNotes(notesKey, list => noteId ? list.map(note => note.id === noteId ? { ...note, text } : note)
    : list.length >= NOTE_LIMIT ? list : [...list, { id: crypto.randomUUID(), path, staged, side, start, end, quote, text, ...(outdated ? { outdated } : {}) }])
}

const Quote = ({ lines }: { lines: readonly string[] }) =>
  <pre className="gb-diff-note-quote" aria-label="Lines the note was written on">{lines.map(line => line.replace(/\r$/, '')).join('\n')}</pre>

function NoteCard({ note, file, onEdit, onDelete }: { note: DiffNote; /** Shown where the card stands outside its file. */ file?: string; onEdit: () => void; onDelete: () => void }) {
  const label = rangeLabel(note.side, note.start, note.end)
  return <div className="gb-diff-note" data-outdated={note.outdated || undefined}>
    <header>
      <strong>{file ? `${file}, ${label.toLowerCase()}` : label}</strong>
      {note.outdated && <span className="gb-diff-note-tag">Outdated</span>}
      <button type="button" className="wt-icon" aria-label={`Edit note on ${label.toLowerCase()}`} title="Edit note" onClick={onEdit}><Pencil size={13} aria-hidden="true" /></button>
      <button type="button" className="wt-icon" aria-label={`Delete note on ${label.toLowerCase()}`} title="Delete note" onClick={onDelete}><Trash2 size={13} aria-hidden="true" /></button>
    </header>
    {note.outdated && <Quote lines={note.quote} />}
    <p>{note.text}</p>
  </div>
}

function NoteEditor({ label, initial, text, full, onChange, onSave, onCancel }: { label: string; initial: string; text: string; full?: boolean; onChange: (text: string) => void; onSave: (text: string) => void; onCancel: () => void }) {
  const [asking, setAsking] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const box = area.current; box?.focus(); box?.setSelectionRange(box.value.length, box.value.length) }, [])
  // Keys and clicks here belong to the note, not to the diff lines around it.
  return <div className="gb-diff-note gb-diff-note--editing" role="group" aria-label={`Note on ${label.toLowerCase()}`}
    onMouseDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <label><strong>{label}</strong>
      <textarea ref={area} rows={3} maxLength={NOTE_TEXT_LIMIT} value={text} placeholder="Write a note for the bot"
        onChange={event => { onChange(event.currentTarget.value); setAsking(false) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return // an input method is still forming the word
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); if (text.trim() && !full) onSave(text) }
          if (event.key === 'Escape') {
            event.preventDefault()
            if (text.trim() && text !== initial && !asking) setAsking(true)
            else onCancel()
          }
        }} /></label>
    {asking && <p role="alert">Discard this note? Press Esc again, or keep typing.</p>}
    {full && <p role="status">You can keep {NOTE_LIMIT} notes. Add them to the chat or delete some.</p>}
    <div>
      <button type="button" className="wt-action wt-action-primary" disabled={!text.trim() || full} onClick={() => onSave(text)}>Save note</button>
      <button type="button" className="wt-action" onClick={onCancel}>Cancel</button>
      <small>Ctrl+Enter saves</small>
    </div>
  </div>
}

/** How many notes wait in this worktree, the one button that puts them all in the chat's message box, and the notes no open diff can show. */
export function NotesBar({ notesKey, projectId, project, branch, changed, open, onOpen, brief }: {
  notesKey: string; projectId: string; project: string; branch?: string | null
  /** Files with changes now; a note on any other file is listed here. Undefined until they are known. */
  changed?: ReadonlySet<string>
  /** The diff on screen, whose own draft needs no reminder. */
  open?: { path: string; staged: boolean }
  onOpen: (target: { path: string; staged: boolean }) => void
  /** Under an open diff: the panel beside it already lists those other notes. */
  brief?: boolean
}) {
  const notes = useNotes(notesKey)
  const drafts = useDrafts(notesKey)
  const removed = useSyncExternalStore(watchNotes, () => deletedNotes(notesKey))
  const chat = useOpenChat()
  const [refused, setRefused] = useState('')
  const [clearing, setClearing] = useState(false)
  useEffect(() => { setRefused('') }, [notes.length, chat?.botId])
  const gone = (path: string) => changed !== undefined && !changed.has(path)
  const homeless = notes.filter(note => gone(note.path))
  const adrift = drafts.filter(draft => gone(draft.path) && !homeless.some(note => note.id === draft.noteId))
  const unfinished = drafts.filter(draft => isUnsaved(draft) && !gone(draft.path) && !(open?.path === draft.path && open.staged === draft.staged))
  if (!notes.length && !unfinished.length && !adrift.length && !removed.length) return null
  const files = new Set(notes.map(note => note.path)).size
  const add = () => {
    let answered = false
    requestWorkspace({ kind: 'draft', text: formatNotes(notes, { project, branch }), done: why => {
      answered = true
      // The draft holds them now; on a refusal they stay here.
      if (why) setRefused(why)
      else updateNotes(notesKey, () => [])
    } })
    if (!answered) setRefused('Open a bot chat to use these notes.')
  }
  const editor = (draft: NoteDraft) => <NoteEditor key={draft.path + draft.staged} label={`${draft.path}, ${rangeLabel(draft.side, draft.start, draft.end).toLowerCase()}`}
    initial={draft.from} text={draft.text} full={notes.length >= NOTE_LIMIT && !draft.noteId}
    onChange={text => setDraft(notesKey, draft.path, draft.staged, { ...draft, text })}
    onSave={value => { saveDraft(notesKey, draft, value, true); setDraft(notesKey, draft.path, draft.staged, undefined) }}
    onCancel={() => setDraft(notesKey, draft.path, draft.staged, undefined)} />
  return <div className="wt-notes-bar" role="group" aria-label="Diff notes">
    {!brief && (homeless.length > 0 || adrift.length > 0) && <div className="wt-notes-homeless" role="group" aria-label="Notes on files with no changes left">
      <small>On files with no changes left:</small>
      {homeless.map(note => {
        const draft = drafts.find(item => item.noteId === note.id)
        return draft ? editor(draft) : <NoteCard key={note.id} note={note} file={note.path} onDelete={() => deleteNotes(notesKey, item => item.id === note.id)}
          onEdit={() => setDraft(notesKey, note.path, Boolean(note.staged), { path: note.path, staged: Boolean(note.staged), noteId: note.id, text: note.text, from: note.text, side: note.side, start: note.start, end: note.end, quote: note.quote })} />
      })}
      {adrift.map(editor)}
    </div>}
    {unfinished.map(draft => <div key={draft.path + draft.staged} className="wt-notes-unfinished">
      <span>Unfinished note in {draft.path.slice(draft.path.lastIndexOf('/') + 1)}</span>
      <button type="button" className="wt-action" onClick={() => onOpen({ path: draft.path, staged: draft.staged })}>Continue</button></div>)}
    {removed.length > 0 && <div className="wt-notes-unfinished"><span role="status">{plural(removed.length, 'note')} deleted</span>
      <button type="button" className="wt-action" onClick={() => undoDelete(notesKey)}>Undo</button></div>}
    {notes.length > 0 && <>
      <span role="status">{plural(notes.length, 'note')} in {plural(files, 'file')}</span>
      {clearing ? <>
        <span>Delete all notes?</span>
        <button type="button" className="wt-action" onClick={() => { deleteNotes(notesKey, () => true); setClearing(false) }}>Delete</button>
        <button type="button" className="wt-action" autoFocus onClick={() => setClearing(false)}>Keep</button>
      </> : <>
        <button type="button" className="wt-action wt-action-primary" disabled={!chat} onClick={add}>{chat ? `Add to chat with ${chat.name}` : 'Add to chat'}</button>
        <button type="button" className="wt-action" onClick={() => setClearing(true)}>Clear</button>
      </>}
      {!chat && <small>Open a bot chat to use these notes.</small>}
      {chat && chat.projectId !== projectId && <small>{chat.name} {chat.projectId ? 'works in another project' : 'has no project'}. Check before sending.</small>}
      {refused && <small role="alert">{refused}</small>}
    </>}
  </div>
}
