import type { DiffRow } from '../components/diffLines.ts'
import { maskSecrets } from '../workspace/terminalLink.ts'

/** A person's remark on lines of an uncommitted diff, until it goes into a chat draft. */
export interface DiffNote {
  id: string
  path: string
  /** 'old' only when every chosen line is a removed one. */
  side: 'new' | 'old'
  start: number
  end: number
  /** The chosen diff lines as shown, with their + - or space mark. */
  quote: string[]
  text: string
  /** Written on the staged half of the file's changes. A file can have a staged and an unstaged half at once. */
  staged?: boolean
  /** Not found in the other half either: only then is it outdated. */
  missed?: boolean
  /** Not found in the diff last shown for this file, or the file has no changes any more. */
  outdated?: boolean
}

export const NOTE_LIMIT = 50
export const NOTE_TEXT_LIMIT = 2000
export const DRAFT_LIMIT = 30_000

// In memory only: the quoted lines are the person's code. Keyed by project and worktree.
const store = new Map<string, readonly DiffNote[]>()
const watchers = new Set<() => void>()
const NONE: readonly DiffNote[] = []

/** A note still being written, new or an edit. Kept here so that no other click, tab or refresh can lose it. */
export type NoteDraft = Pick<DiffNote, 'path' | 'side' | 'start' | 'end' | 'quote'> & { staged: boolean; text: string; noteId?: string; /** The saved text an edit started from. */ from: string }
const drafts = new Map<string, readonly NoteDraft[]>()
const NO_DRAFTS: readonly NoteDraft[] = []
export const isUnsaved = (draft: NoteDraft) => Boolean(draft.text.trim()) && draft.text !== draft.from
export const draftsFor = (key: string) => drafts.get(key) ?? NO_DRAFTS
/** At most one per half of a file; undefined ends it. */
export function setDraft(key: string, path: string, staged: boolean, draft: NoteDraft | undefined): void {
  const next = draftsFor(key).filter(item => item.path !== path || item.staged !== staged)
  if (draft) next.push(draft)
  if (next.length) drafts.set(key, next)
  else drafts.delete(key)
  changed()
}

/** The notes deleted last, for a few seconds, so a slip can be undone. */
let deleted: { key: string; notes: readonly DiffNote[]; timer: ReturnType<typeof setTimeout> } | undefined
export const deletedNotes = (key: string) => deleted?.key === key ? deleted.notes : NONE
export function deleteNotes(key: string, gone: (note: DiffNote) => boolean): void {
  const notes = notesFor(key).filter(gone)
  if (!notes.length) return
  if (deleted) clearTimeout(deleted.timer)
  deleted = { key, notes, timer: setTimeout(() => { deleted = undefined; changed() }, 8000) }
  updateNotes(key, list => list.filter(note => !gone(note)))
}
export function undoDelete(key: string): void {
  if (deleted?.key !== key) return
  const { notes, timer } = deleted
  clearTimeout(timer)
  deleted = undefined
  updateNotes(key, list => [...list, ...notes])
}

export const notesKey = (projectId: string, worktreeId: string) => projectId + ':' + worktreeId
export const notesFor = (key: string) => store.get(key) ?? NONE
export const hasUnsentNotes = () => store.size > 0 || [...drafts.values()].some(list => list.some(isUnsaved))
export function watchNotes(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => { watchers.delete(watcher) }
}
export function updateNotes(key: string, update: (notes: readonly DiffNote[]) => readonly DiffNote[]): void {
  const before = notesFor(key), next = update(before)
  if (next === before) return
  if (next.length) store.set(key, next)
  else store.delete(key)
  changed()
}
function changed(): void { for (const watcher of watchers) watcher() }

/** Notes keep to the half of the file they were written on, and move with it when all of it is staged or unstaged. */
export function followStaging(notes: readonly DiffNote[], files: readonly { path: string; staged: boolean; unstaged: boolean }[]): readonly DiffNote[] {
  let moved = false
  const next = notes.map(note => {
    const file = files.find(item => item.path === note.path)
    // A file with no changes left has no diff to show its notes in.
    if (!file) { if (note.outdated) return note; moved = true; return { ...note, outdated: true } }
    if (file.staged === file.unstaged || Boolean(note.staged) === file.staged) return note
    moved = true
    return { ...note, staged: file.staged, missed: undefined }
  })
  return moved ? next : notes
}

/** A note still being written goes where its file went, unless another one is being written there. */
export function draftsFollowStaging(key: string, files: readonly { path: string; staged: boolean; unstaged: boolean }[]): void {
  for (const draft of draftsFor(key)) {
    const file = files.find(item => item.path === draft.path)
    if (!file || file.staged === file.unstaged || draft.staged === file.staged) continue
    if (draftsFor(key).some(item => item.path === draft.path && item.staged === file.staged)) continue
    setDraft(key, draft.path, draft.staged, undefined)
    setDraft(key, draft.path, file.staged, { ...draft, staged: file.staged })
  }
}

/** A note against the diff of its half, as last read. `split`: the file has staged and unstaged changes at once. */
export function settleNote(rows: readonly DiffRow[], note: DiffNote, split: boolean): DiffNote {
  const place = placeNote(rows, note)
  if (place) return place.start === note.start && place.end === note.end && !note.outdated && !note.missed ? note
    : { ...note, start: place.start, end: place.end, outdated: undefined, missed: undefined }
  if (note.outdated) return note
  // Staged since it was written, and the file changed again: look in the other half before calling it outdated.
  return split && !note.missed ? { ...note, staged: !note.staged, missed: true } : { ...note, outdated: true }
}

/** The selection's note fields: numbers on the new side, unless only removed lines are chosen. */
export function noteRange(rows: readonly DiffRow[], from: number, to: number): Pick<DiffNote, 'side' | 'start' | 'end' | 'quote'> | null {
  const chosen = rows.slice(Math.min(from, to), Math.max(from, to) + 1)
  if (!chosen.length || chosen.some(row => row.old === undefined && row.now === undefined) || new Set(chosen.map(row => row.hunk)).size > 1) return null
  const side = chosen.every(row => row.kind === 'del') ? 'old' : 'new'
  const numbers = chosen.flatMap(row => (side === 'old' ? row.old : row.now) ?? [])
  return { side, start: numbers[0]!, end: numbers.at(-1)!, quote: chosen.map(row => row.text) }
}

// A + line becomes a context line once its change is committed, and a CRLF file keeps its \r.
const bare = (line: string) => line.slice(1).replace(/\r$/, '')

/**
 * Where a note sits in this diff: the index of its last row and its numbers now. Its own place if the
 * code there still matches, else the only other place with the same code; never a guess between two.
 */
export function placeNote(rows: readonly DiffRow[], note: DiffNote): { row: number; start: number; end: number } | null {
  const want = note.quote.map(bare)
  const found: { row: number; start: number; end: number }[] = []
  for (let i = 0; i + want.length <= rows.length; i++) {
    if (rows[i]!.hunk === undefined || bare(rows[i]!.text) !== want[0]) continue
    const range = noteRange(rows, i, i + want.length - 1)
    if (!range || !range.quote.every((line, k) => bare(line) === want[k])) continue
    // A removed line has no other side to move to.
    if ((note.side === 'old') !== (range.side === 'old')) continue
    if (range.start === note.start && range.end === note.end) return { row: i + want.length - 1, start: range.start, end: range.end }
    found.push({ row: i + want.length - 1, start: range.start, end: range.end })
  }
  return found.length === 1 ? found[0]! : null
}

const QUOTE_LINES = 40
const QUOTE_CHARS = 2000

/** The quote as it may leave the diff: no keys, no fence breaks, no \r, at most 40 lines and 2,000 characters. */
export function quoteForChat(quote: readonly string[]): { lines: string[]; hidden: boolean } {
  const raw = quote.map(line => line.replace(/\r$/, '')).join('\n').replace(/```/g, "'''")
  const masked = maskSecrets(raw).split('\n')
  let head = masked, tail: string[] = [], cut = 0
  if (masked.length > QUOTE_LINES) { head = masked.slice(0, QUOTE_LINES / 2); tail = masked.slice(-QUOTE_LINES / 2); cut = masked.length - QUOTE_LINES }
  while (head.length + tail.length > 2 && [...head, ...tail].join('\n').length > QUOTE_CHARS) {
    if (head.length > tail.length) head = head.slice(0, -1)
    else tail = tail.slice(1)
    cut++
  }
  const clip = (line: string) => line.length > QUOTE_CHARS / 2 ? line.slice(0, QUOTE_CHARS / 2) + '…' : line
  const lines = [...head.map(clip), ...(cut ? [`... ${cut} line${cut === 1 ? '' : 's'} left out ...`] : []), ...tail.map(clip)]
  return { lines, hidden: masked.join('\n') !== raw }
}

const lineLabel = (note: DiffNote) =>
  `${note.side === 'old' ? 'removed ' : ''}line${note.start === note.end ? ' ' + note.start : `s ${note.start}-${note.end}`}`

/** The draft text for every note, by file then line. It starts with a word, so it is never a slash command. */
export function formatNotes(notes: readonly DiffNote[], where: { project: string; branch?: string | null }): string {
  const sorted = [...notes].sort((a, b) => a.path.localeCompare(b.path) || a.start - b.start)
  let hidden = false
  const items = sorted.map((note, index) => {
    const quote = quoteForChat(note.quote)
    hidden ||= quote.hidden
    return `${index + 1}. ${note.path}, ${lineLabel(note)}${note.outdated ? ' (no longer in the current diff)' : ''}\n` +
      '```diff\n' + quote.lines.join('\n') + '\n```\n' + note.text.trim()
  })
  const head = `Please address these review notes on the uncommitted changes in ${where.project}` +
    `${where.branch ? ` (branch ${where.branch})` : ''}. Line numbers may have moved; go by the quoted code.` +
    (hidden ? ' "[hidden]" marks text Ghost Bot masked, so read the file for the real line.' : '')
  return [head, ...items].join('\n\n')
}
