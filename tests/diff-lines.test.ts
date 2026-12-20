import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyDiffLines, looksLikeDiff } from '../apps/desktop/src/components/diffLines.ts'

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
