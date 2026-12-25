import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diffRows } from '../apps/desktop/src/components/diffLines.ts'
import { deletedNotes, deleteNotes, draftsFollowStaging, draftsFor, followStaging, isUnsaved, setDraft, settleNote, undoDelete, formatNotes, hasUnsentNotes, noteRange, notesFor, placeNote, quoteForChat, updateNotes, type DiffNote } from '../apps/desktop/src/state/diffNotes.ts'

const diff = '@@ -10,4 +10,5 @@\n a\n-return sum(items)\n+return sum(items) * 1.1\n+log()\n b\n c'
const rows = diffRows(diff)
const note = (range: NonNullable<ReturnType<typeof noteRange>>, extra: Partial<DiffNote> = {}): DiffNote =>
  ({ id: 'n', path: 'src/cart.ts', text: 'Do not hard-code 1.1.', ...range, ...extra })

test('a selection gives new-side numbers, removed-only lines give old ones, and hunks or headers cannot be chosen', () => {
  assert.deepEqual(noteRange(rows, 2, 3), { side: 'new', start: 11, end: 11, quote: ['-return sum(items)', '+return sum(items) * 1.1'] })
  assert.deepEqual(noteRange(rows, 2, 2), { side: 'old', start: 11, end: 11, quote: ['-return sum(items)'] })
  assert.deepEqual(noteRange(rows, 5, 3)?.start, 11)
  assert.equal(noteRange(rows, 0, 1), null)
  const two = diffRows('@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-c\n+d')
  assert.equal(noteRange(two, 2, 4), null, 'one hunk only')
})

test('a note stays, follows its code when lines move, and is outdated when the code is gone or found twice', () => {
  const n = note(noteRange(rows, 3, 4)!)
  assert.deepEqual(placeNote(rows, n), { row: 4, start: 11, end: 12 })
  const moved = diffRows('@@ -1,2 +1,4 @@\n+import x\n+\n a\n@@ -10,4 +12,5 @@\n a\n-return sum(items)\n+return sum(items) * 1.1\n+log()\n b')
  assert.deepEqual(placeNote(moved, n), { row: 8, start: 13, end: 14 })
  assert.equal(placeNote(diffRows('@@ -10,2 +10,2 @@\n a\n-b\n+c'), n), null)
  const twice = diffRows('@@ -1,2 +1,4 @@\n+return sum(items) * 1.1\n+log()\n a\n@@ -9,2 +13,4 @@\n+return sum(items) * 1.1\n+log()\n b')
  assert.equal(placeNote(twice, n), null)
  // Found twice, but one place is where it was: it stays.
  const here = note(noteRange(twice, 1, 2)!)
  assert.deepEqual(placeNote(twice, here), { row: 2, start: 1, end: 2 })
})

test('an added line that became context and a CRLF line still match; a removed line only matches a removed line', () => {
  const n = note(noteRange(rows, 3, 3)!)
  assert.deepEqual(placeNote(diffRows('@@ -11,2 +11,3 @@\n return sum(items) * 1.1\r\n+x\n y'), n), { row: 1, start: 11, end: 11 })
  const removed = note(noteRange(rows, 2, 2)!)
  assert.equal(placeNote(diffRows('@@ -11 +11 @@\n return sum(items)'), removed), null)
  assert.deepEqual(placeNote(diffRows('@@ -20 +20,0 @@\n-return sum(items)'), removed), { row: 1, start: 20, end: 20 })
})

test('the draft lists notes by file then line, masks keys, keeps fences whole and marks outdated notes', () => {
  const text = formatNotes([
    note(noteRange(rows, 3, 4)!, { id: 'b', path: 'src/price.ts', outdated: true, text: 'Add a test.' }),
    note(noteRange(rows, 2, 3)!, { id: 'a', text: 'Read the tax rate from settings.' }),
    note({ side: 'old', start: 13, end: 14, quote: ['-const key = "sk-abcdefghijklmnopqrstu"', '-x = ```'] }, { id: 'c', text: 'Why?' }),
  ], { project: 'shop', branch: 'feat/cart' })
  assert.match(text, /^Please address these review notes on the uncommitted changes in shop \(branch feat\/cart\)\./)
  assert.ok(text.indexOf('1. src/cart.ts, line 11\n') < text.indexOf('2. src/cart.ts, removed lines 13-14\n'))
  assert.ok(text.includes('3. src/price.ts, lines 11-12 (no longer in the current diff)\n```diff\n+return sum(items) * 1.1\n+log()\n```\nAdd a test.'))
  assert.ok(!text.includes('sk-abcdefghijklmnopqrstu'))
  assert.ok(text.includes('"[hidden]" marks text Ghost Bot masked'))
  assert.ok(text.includes("-x = '''"))
  assert.equal((text.match(/```/g) ?? []).length, 6)
  assert.ok(!formatNotes([note(noteRange(rows, 3, 3)!)], { project: 'shop', branch: null }).includes('[hidden]'))
  assert.ok(!formatNotes([note(noteRange(rows, 3, 3)!)], { project: 'shop', branch: null }).includes('(branch'))
})

test('long quotes keep their head and tail within 40 lines and 2,000 characters', () => {
  const many = quoteForChat(Array.from({ length: 65 }, (_, i) => '+line ' + i))
  assert.equal(many.lines.length, 41)
  assert.equal(many.lines[20], '... 25 lines left out ...')
  assert.equal(many.lines.at(-1), '+line 64')
  const wide = quoteForChat(Array.from({ length: 30 }, () => '+' + 'x'.repeat(200)))
  assert.ok(wide.lines.join('\n').length <= 2100)
  assert.match(wide.lines.find(line => line.startsWith('...'))!, /lines left out/)
  assert.ok(quoteForChat(['+' + 'y'.repeat(5000)]).lines[0]!.length <= 1001)
})

test('the store is per worktree and empties itself', () => {
  updateNotes('p:w', notes => [...notes, note(noteRange(rows, 3, 3)!)])
  assert.equal(notesFor('p:w').length, 1)
  assert.equal(notesFor('p:other').length, 0)
  assert.equal(hasUnsentNotes(), true)
  updateNotes('p:w', () => [])
  assert.equal(hasUnsentNotes(), false)
})

test('a note keeps to its half of the file, follows it when all is staged, and is outdated only when neither half has it', () => {
  const n = note(noteRange(rows, 3, 4)!)
  const both = [{ path: n.path, staged: true, unstaged: true }]
  assert.deepEqual(followStaging([n], [{ path: n.path, staged: true, unstaged: false }])[0]!.staged, true)
  const same = [n]
  assert.equal(followStaging(same, both), same)
  assert.equal(followStaging([n], [])[0]!.outdated, true)
  // Staged outside the app, then the file changed again: the unstaged half no longer has the line, the staged half does.
  const other = diffRows('@@ -1 +1 @@\n-a\n+b')
  const missed = settleNote(other, n, true)
  assert.deepEqual([missed.staged, missed.outdated], [true, undefined])
  assert.deepEqual([settleNote(rows, missed, true).staged, settleNote(rows, missed, true).outdated], [true, undefined])
  assert.equal(settleNote(other, missed, true).outdated, true)
  assert.equal(settleNote(other, n, false).outdated, true)
  assert.equal(settleNote(rows, n, true), n)
})

test('text being written outlives the editor, and counts as unsent', () => {
  const range = noteRange(rows, 3, 3)!
  setDraft('p:d', 'src/cart.ts', false, { path: 'src/cart.ts', staged: false, text: 'half a tho', from: '', ...range })
  assert.equal(draftsFor('p:d')[0]!.text, 'half a tho')
  assert.equal(hasUnsentNotes(), true)
  setDraft('p:d', 'src/cart.ts', true, { path: 'src/cart.ts', staged: true, text: 'same', from: 'same', ...range })
  assert.deepEqual(draftsFor('p:d').map(isUnsaved), [true, false])
  setDraft('p:d', 'src/cart.ts', false, undefined); setDraft('p:d', 'src/cart.ts', true, undefined)
  assert.equal(hasUnsentNotes(), false)
})

test('a deleted note can be brought back for a few seconds', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  updateNotes('p:u', () => [note(noteRange(rows, 3, 3)!)])
  deleteNotes('p:u', () => true)
  assert.equal(notesFor('p:u').length, 0)
  undoDelete('p:u')
  assert.equal(notesFor('p:u').length, 1)
  deleteNotes('p:u', () => true)
  t.mock.timers.tick(8000)
  assert.equal(deletedNotes('p:u').length, 0)
  undoDelete('p:u')
  assert.equal(notesFor('p:u').length, 0)
})

test('a note still being written moves with its file when all of it is staged, and never over another one', () => {
  const range = noteRange(rows, 2, 3)!, path = 'src/cart.ts'
  const write = (staged: boolean, text: string) => setDraft('p:s', path, staged, { path, staged, text, from: '', ...range })
  write(false, 'half a tho')
  draftsFollowStaging('p:s', [{ path, staged: true, unstaged: true }])
  assert.equal(draftsFor('p:s')[0]!.staged, false, 'the file has both halves: the note stays')
  draftsFollowStaging('p:s', [{ path, staged: true, unstaged: false }])
  assert.deepEqual(draftsFor('p:s').map(draft => [draft.staged, draft.text]), [[true, 'half a tho']])
  write(false, 'another')
  draftsFollowStaging('p:s', [{ path, staged: false, unstaged: true }])
  assert.deepEqual(draftsFor('p:s').map(draft => [draft.staged, draft.text]), [[true, 'half a tho'], [false, 'another']])
  setDraft('p:s', path, true, undefined); setDraft('p:s', path, false, undefined)
})
