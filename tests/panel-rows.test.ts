import test from 'node:test'
import assert from 'node:assert/strict'
import { groupByKind, parseClosed, type PanelRow, type PanelState } from '../apps/desktop/src/workspace/panelRows.ts'

const row = (id: string, agent: PanelRow['agent'], state: PanelState): PanelRow => ({ agent, state, session: { id } as never })

test('broken stored folding is ignored instead of breaking the terminal', () => {
  assert.deepEqual([...parseClosed('["a","b"]')], ['a', 'b'])
  for (const stored of [null, '', '{oops', '{"a":1}', '5', 'null', '[1,null]']) assert.equal(parseClosed(stored).size, 0, String(stored))
})

test('terminals are counted per open kind and state: running, needs you, ended, idle, done', () => {
  const kinds = groupByKind([row('x', 'codex', 'Idle'), row('t', undefined, 'Exited'), row('a', 'claude', 'Working'),
    row('w', 'claude', 'Waiting for you'), row('d', 'claude', 'Done'), row('b', 'claude', 'Working')])
  assert.deepEqual(kinds.map(kind => [kind.agent, kind.states.map(group => [group.state, group.members.map(item => item.session.id).join()])]), [
    ['claude', [['Working', 'a,b'], ['Waiting for you', 'w'], ['Done', 'd']]], [undefined, [['Ended', 't']]], ['codex', [['Idle', 'x']]]])
  assert.deepEqual(groupByKind([]), [])
})
