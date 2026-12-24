import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import { DiffText } from '../components/DiffText.tsx'
import { numberedRows, type DiffRow } from '../components/diffLines.ts'
import { NOTE_LIMIT, NOTE_TEXT_LIMIT, formatNotes, noteRange, notesFor, placeNote, updateNotes, watchNotes, type DiffNote } from '../state/diffNotes.ts'
import { currentChat, requestWorkspace, watchChat } from './workspaceEvents.ts'

export const useNotes = (key: string) => useSyncExternalStore(watchNotes, () => notesFor(key))
const useOpenChat = () => useSyncExternalStore(watchChat, currentChat)
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
const rangeLabel = (side: DiffNote['side'], start: number, end: number) =>
  (side === 'old' ? 'Removed line' : 'Line') + (start === end ? ` ${start}` : `s ${start}-${end}`)
const rowLabel = (row: DiffRow) =>
  `${row.kind === 'add' ? 'Added line' : row.kind === 'del' ? 'Removed line' : 'Line'} ${row.now ?? row.old}: ${row.text.slice(1)}`
const pickable = (row: DiffRow | undefined) => row !== undefined && (row.old !== undefined || row.now !== undefined)

type Editing = { from: number; to: number; noteId?: string; text: string }

/** The diff of one uncommitted file, where a person can write notes on its lines for the bot. */
export function DiffWithNotes({ text, path, className, notesKey }: { text: string; path: string; className?: string; notesKey: string }) {
  const rows = useMemo(() => numberedRows(text), [text])
  const all = useNotes(notesKey)
  const notes = useMemo(() => all.filter(note => note.path === path), [all, path])
  const places = useMemo(() => new Map(notes.map(note => [note.id, placeNote(rows, note)])), [rows, notes])
  const first = rows.findIndex(row => pickable(row))
  const [active, setActive] = useState(first)
  const [selected, setSelected] = useState<readonly [number, number]>()
  const [editing, setEditing] = useState<Editing>()
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<number | null>(null)
  const focusRow = useRef<number | null>(null)
  const hint = useId()
  const full = all.length >= NOTE_LIMIT

  useEffect(() => { if (!pickable(rows[active])) setActive(first) }, [rows])
  // A note follows its code when the diff changes, or is marked outdated; the new numbers go to the chat.
  useEffect(() => {
    updateNotes(notesKey, list => {
      let changed = false
      const next = list.map(note => {
        if (note.path !== path) return note
        const place = placeNote(rows, note)
        const moved = place ? { ...note, start: place.start, end: place.end, outdated: false } : { ...note, outdated: true }
        if (moved.start === note.start && moved.end === note.end && moved.outdated === Boolean(note.outdated)) return note
        changed = true
        return moved
      })
      return changed ? next : list
    })
  }, [rows, notesKey, path])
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
  const open = (from: number, to: number) => {
    // A note being written is never thrown away by another click.
    if (editing?.text.trim()) return box.current?.querySelector<HTMLTextAreaElement>('.gb-diff-note textarea')?.focus()
    const [a, b] = [Math.min(from, to), Math.max(from, to)]
    setSelected([a, b]); setActive(b); setEditing({ from: a, to: b, text: '' })
  }
  const close = (row: number) => { setEditing(undefined); setSelected(undefined); setActive(row); focusRow.current = row }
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

  const save = (value: string) => {
    if (!editing) return
    const body = value.trim().slice(0, NOTE_TEXT_LIMIT)
    if (editing.noteId) updateNotes(notesKey, list => list.map(note => note.id === editing.noteId ? { ...note, text: body } : note))
    else {
      const range = noteRange(rows, editing.from, editing.to)
      if (!range || full) return
      updateNotes(notesKey, list => [...list, { id: crypto.randomUUID(), path, text: body, ...range }])
    }
    close(editing.to)
  }
  const edit = (note: DiffNote, row: number) => setEditing({ from: row, to: row, noteId: note.id, text: note.text })
  const remove = (note: DiffNote, row: number) => { updateNotes(notesKey, list => list.filter(item => item.id !== note.id)); close(row) }

  const card = (note: DiffNote, row: number) => {
    const label = rangeLabel(note.side, note.start, note.end)
    if (editing?.noteId === note.id) return <NoteEditor key={note.id} label={label} initial={note.text} onSave={save} onCancel={() => close(row)} />
    return <div key={note.id} className="gb-diff-note" data-outdated={note.outdated || undefined}>
      <header>
        <strong>{label}</strong>
        {note.outdated && <span className="gb-diff-note-tag">Outdated</span>}
        <button type="button" className="wt-icon" aria-label={`Edit note on ${label.toLowerCase()}`} title="Edit note" onClick={() => edit(note, row)}><Pencil size={13} aria-hidden="true" /></button>
        <button type="button" className="wt-icon" aria-label={`Delete note on ${label.toLowerCase()}`} title="Delete note" onClick={() => remove(note, row)}><Trash2 size={13} aria-hidden="true" /></button>
      </header>
      {note.outdated && <pre className="gb-diff-note-quote" aria-label="Lines the note was written on">{note.quote.map(line => line.replace(/\r$/, '')).join('\n')}</pre>}
      <p>{note.text}</p>
    </div>
  }
  const byRow = new Map<number, DiffNote[]>()
  for (const note of notes) {
    const place = places.get(note.id)
    if (place) byRow.set(place.row, [...(byRow.get(place.row) ?? []), note])
  }
  const outdated = notes.filter(note => !places.get(note.id))
  const newRange = editing && !editing.noteId ? noteRange(rows, editing.from, editing.to) : null

  return <div ref={box} className="gb-diff-notes" onMouseDown={onMouseDown} onKeyDown={onKeyDown}>
    <p id={hint} className="wt-sr-only">Arrow keys move between lines, Shift with arrows chooses more lines, Enter or C writes a note.</p>
    <DiffText path={path} testId="project-git-diff" className={className} text={text} notes={{
      active, selected, describedBy: hint, label: rowLabel,
      before: outdated.length > 0 && <div className="gb-diff-notes-outdated" aria-label="Notes no longer in this diff">
        {outdated.map(note => card(note, active))}</div>,
      after: index => {
        const here = byRow.get(index)
        const writing = newRange && editing?.to === index
        if (!here && !writing) return null
        return <>
          {here?.map(note => card(note, index))}
          {writing && <NoteEditor key="new" label={rangeLabel(newRange.side, newRange.start, newRange.end)} initial="" full={full}
            onChange={value => setEditing(current => current && { ...current, text: value })}
            onSave={save} onCancel={() => close(index)} />}
        </>
      },
    }} />
  </div>
}

function NoteEditor({ label, initial, full, onChange, onSave, onCancel }: { label: string; initial: string; full?: boolean; onChange?: (text: string) => void; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial)
  const [asking, setAsking] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { area.current?.focus() }, [])
  // Keys and clicks here belong to the note, not to the diff lines around it.
  return <div className="gb-diff-note gb-diff-note--editing" role="group" aria-label={`Note on ${label.toLowerCase()}`}
    onMouseDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <label><strong>{label}</strong>
      <textarea ref={area} rows={3} maxLength={NOTE_TEXT_LIMIT} value={text} placeholder="Write a note for the bot"
        onChange={event => { setText(event.currentTarget.value); onChange?.(event.currentTarget.value); setAsking(false) }}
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

/** How many notes wait in this worktree, and the one button that puts them all in the chat's message box. */
export function NotesBar({ notesKey, projectId, project, branch }: { notesKey: string; projectId: string; project: string; branch?: string | null }) {
  const notes = useNotes(notesKey)
  const chat = useOpenChat()
  const [refused, setRefused] = useState('')
  const [clearing, setClearing] = useState(false)
  useEffect(() => { setRefused('') }, [notes.length, chat?.botId])
  if (!notes.length) return null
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
  return <div className="wt-notes-bar" role="group" aria-label="Diff notes">
    <span role="status">{plural(notes.length, 'note')} in {plural(files, 'file')}</span>
    {clearing ? <>
      <span>Delete all notes?</span>
      <button type="button" className="wt-action" onClick={() => { updateNotes(notesKey, () => []); setClearing(false) }}>Delete</button>
      <button type="button" className="wt-action" autoFocus onClick={() => setClearing(false)}>Keep</button>
    </> : <>
      <button type="button" className="wt-action wt-action-primary" disabled={!chat} onClick={add}>{chat ? `Add to chat with ${chat.name}` : 'Add to chat'}</button>
      <button type="button" className="wt-action" onClick={() => setClearing(true)}>Clear</button>
    </>}
    {!chat && <small>Open a bot chat to use these notes.</small>}
    {chat && chat.projectId !== projectId && <small>{chat.name} {chat.projectId ? 'works in another project' : 'has no project'}. Check before sending.</small>}
    {refused && <small role="alert">{refused}</small>}
  </div>
}
