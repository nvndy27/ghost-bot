import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyDiffLines, diffRows, looksLikeDiff } from '../apps/desktop/src/components/diffLines.ts'

const diff = '--- a/f\n+++ b/f\n@@ -1,2 +1,2 @@\n context\n - [x] list item\n-old\n+new\n+- [ ] added list item'

test('unified diff lines are classified and keep their text', () => {
  const kinds = classifyDiffLines(diff).map(line => line.kind)
  assert.deepEqual(kinds, ['meta', 'meta', 'hunk', 'ctx', 'ctx', 'del', 'add', 'add'])
  assert.equal(classifyDiffLines(diff).map(line => line.text).join('\n'), diff)
})

test('plain commands are never tinted, even if a line starts with a dash', () => {
  assert.equal(looksLikeDiff('git push origin main'), false)
  assert.ok(classifyDiffLines('rm -rf build\n-v\n+x').every(line => line.kind === 'ctx'))
})

const rows = (text: string) => diffRows(text).map(row => [row.kind, row.text, row.old, row.now])

test('a removed "-- comment" and an added "++ x" line are lines of the hunk, with the right numbers after them', () => {
  const sql = '@@ -1,3 +1,4 @@\n select 1\n--- old comment\n+-- new comment\n+++ counter\n x'
  assert.deepEqual(rows(sql), [
    ['hunk', '@@ -1,3 +1,4 @@', undefined, undefined],
    ['ctx', ' select 1', 1, 1],
    ['del', '--- old comment', 2, undefined],
    ['add', '+-- new comment', undefined, 2],
    ['add', '+++ counter', undefined, 3],
    ['ctx', ' x', 3, 4],
  ])
})

test('file headers stay meta, a missing count means 1, and hunks are numbered in order', () => {
  const text = 'diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -3 +3 @@\n-a\n+b\n@@ -10,2 +10,2 @@\n c\n-d\n+e'
  const out = diffRows(text)
  assert.deepEqual(out.slice(0, 4).map(row => row.kind), ['ctx', 'ctx', 'meta', 'meta'])
  assert.deepEqual(out.slice(4).map(row => [row.kind, row.old, row.now, row.hunk]), [
    ['hunk', undefined, undefined, 0], ['del', 3, undefined, 0], ['add', undefined, 3, 0],
    ['hunk', undefined, undefined, 1], ['ctx', 10, 10, 1], ['del', 11, undefined, 1], ['add', undefined, 11, 1],
  ])
})

test('a new file, "No newline", a cut-off diff and a header that undercounts never throw or misnumber', () => {
  assert.deepEqual(rows('new file mode 100644\n@@ -0,0 +1,2 @@\n+a\n+b\n\\ No newline at end of file\n').slice(1), [
    ['hunk', '@@ -0,0 +1,2 @@', undefined, undefined], ['add', '+a', undefined, 1], ['add', '+b', undefined, 2],
    ['meta', '\\ No newline at end of file', undefined, undefined], ['ctx', '', undefined, undefined],
  ])
  assert.deepEqual(rows('@@ -1,5 +1,5 @@\n a\n-b').map(row => row[2]), [undefined, 1, 2])
  // The old test's header says 2 lines but has 4: lines past the count are classified as before, without numbers.
  assert.deepEqual(diffRows(diff).map(row => row.kind), classifyDiffLines(diff).map(line => line.kind))
  assert.equal(diffRows(diff).at(-1)!.now, undefined)
})

test('conflict hunks, binary files and plain text have no line numbers', () => {
  assert.ok(diffRows('@@@ -1,2 -1,2 +1,3 @@@\n  a\n++b').every(row => row.old === undefined && row.now === undefined))
  assert.ok(diffRows('Binary files a/x.png and b/x.png differ').every(row => row.old === undefined && row.now === undefined))
  assert.deepEqual(diffRows('No differences.'), [{ kind: 'ctx', text: 'No differences.' }])
})
