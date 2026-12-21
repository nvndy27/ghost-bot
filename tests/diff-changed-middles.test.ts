import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changedMiddles, classifyDiffLines } from '../apps/desktop/src/components/diffLines.ts'

test('paired lines mark only the part that changed', () => {
  const lines = classifyDiffLines('@@ -1 +1 @@\n-const a = 1\n+const a = 22')
  assert.deepEqual([...changedMiddles(lines)], [[1, [10, 11]], [2, [10, 12]]])
})

test('uneven or unrelated blocks are not paired', () => {
  assert.equal(changedMiddles(classifyDiffLines('@@ -1 +1,2 @@\n-a\n+b\n+c')).size, 0)
  assert.equal(changedMiddles(classifyDiffLines('@@ -1 +1 @@\n-abc\n+xyz')).size, 0)
})
