import test from 'node:test'
import assert from 'node:assert/strict'
import { countState, parseClosed, pickerGroups, shownBranches } from '../apps/desktop/src/workspace/panelRows.ts'


test('broken stored folding is ignored instead of breaking the terminal', () => {
  assert.deepEqual([...parseClosed('["a","b"]')], ['a', 'b'])
  for (const stored of [null, '', '{oops', '{"a":1}', '5', 'null', '[1,null]']) assert.equal(parseClosed(stored).size, 0, String(stored))
})

test('the left panel lists main, where you stand and where terminals run; nothing else of eight worktrees', () => {
  const tree = [{ kind: 'linked', id: 'a' }, { kind: 'primary', id: 'main' }, ...Array.from({ length: 6 }, (_, at) => ({ kind: 'linked', id: `w${at}` }))]
  const busy = new Set(['w3'])
  assert.deepEqual(shownBranches(tree, undefined, entry => busy.has(entry.id)).map(entry => entry.id), ['main', 'w3'])
  assert.deepEqual(shownBranches(tree, tree[0], () => false).map(entry => entry.id), ['main', 'a'])
})

test('the picker puts worktrees with terminals or where you stand first', () => {
  const [a, b, c] = ['a', 'b', 'c']
  assert.deepEqual(pickerGroups([a, b, c], c, entry => entry === b ? 2 : 0), { used: ['b', 'c'], idle: ['a'] })
  assert.equal(countState('Disconnected'), 'Ended')
})
