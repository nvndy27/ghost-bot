import assert from 'node:assert/strict'
import test from 'node:test'
import { matchMembers, mentionQuery } from '../apps/desktop/src/state/mentions.ts'

const members = ['Auto', 'Chief of Staff', 'Anh', 'An', 'Đức'].map((name) => ({ name }))
const names = (query: string) => matchMembers(members, query).map((member) => member.name)

test('members are matched by the start of their name, A to Z', () => {
  assert.deepEqual(names('A'), ['An', 'Anh', 'Auto'])
  assert.deepEqual(names('au'), ['Auto'])
  assert.deepEqual(names('duc'), ['Đức'])
  assert.deepEqual(names('st'), ['Chief of Staff'])
  assert.deepEqual(names('chief of'), ['Chief of Staff'])
  assert.deepEqual(names('nh'), [])
  assert.deepEqual(names('an '), [])
})

test('only an @ that starts a word opens the list', () => {
  assert.deepEqual(mentionQuery('hi @Au', 6), { start: 3, query: 'Au' })
  assert.deepEqual(mentionQuery('@', 1), { start: 0, query: '' })
  assert.equal(mentionQuery('a@b.com', 7), null)
  assert.equal(mentionQuery('@ home', 6), null)
})
