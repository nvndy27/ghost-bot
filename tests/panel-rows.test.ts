import test from 'node:test'
import assert from 'node:assert/strict'
import { groupRows, type PanelRow, type PanelState } from '../apps/desktop/src/workspace/panelRows.ts'

const row = (id: string, state: PanelState): PanelRow => ({ agent: 'claude', state, members: [{ id }] as never })

test('few terminals keep a line each; many group by kind and state but never hide one that waits', () => {
  const few = [row('a', 'Idle'), row('b', 'Idle')]
  assert.equal(groupRows(few).length, 2)
  const many = [row('a', 'Idle'), row('b', 'Idle'), row('c', 'Waiting for you'), row('d', 'Waiting for you'), row('e', 'Done')]
  assert.deepEqual(groupRows(many).map(line => line.members.map(member => member.id)), [['a', 'b'], ['c'], ['d'], ['e']])
})
