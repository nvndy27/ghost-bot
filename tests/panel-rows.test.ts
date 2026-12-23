import test from 'node:test'
import assert from 'node:assert/strict'
import { groupRows, parseClosed, type PanelRow, type PanelState } from '../apps/desktop/src/workspace/panelRows.ts'

const row = (id: string, state: PanelState): PanelRow => ({ agent: 'claude', state, members: [{ id }] as never })

test('broken stored folding is ignored instead of breaking the terminal', () => {
  assert.deepEqual([...parseClosed('["a","b"]')], ['a', 'b'])
  for (const stored of [null, '', '{oops', '{"a":1}', '5', 'null', '[1,null]']) assert.equal(parseClosed(stored).size, 0, String(stored))
})

test('few terminals keep a line each; many group by kind and state but never hide one that waits', () => {
  const few = [row('a', 'Idle'), row('b', 'Idle')]
  assert.equal(groupRows(few).length, 2)
  const many = [row('a', 'Idle'), row('b', 'Idle'), row('c', 'Waiting for you'), row('d', 'Waiting for you'), row('e', 'Done')]
  assert.deepEqual(groupRows(many).map(line => line.members.map(member => member.id)), [['a', 'b'], ['c'], ['d'], ['e']])
})
