import assert from 'node:assert/strict'
import test from 'node:test'
import { appendDraft, draftKeyFor, migrateBotDraftToSession } from '../apps/desktop/src/state/chatDrafts.ts'

test('draft keys follow the session once there is one', () => {
  assert.equal(draftKeyFor('bot-1', null), 'bot:bot-1')
  assert.equal(draftKeyFor('bot-1', 'sess-9'), 'session:sess-9')
  assert.equal(draftKeyFor(null, null), 'bot:')
})

test('text typed before the session id arrives moves to the session draft', () => {
  const before = { 'bot:bot-1': 'Review the dashboard loader when I send this.' }
  const after = migrateBotDraftToSession(before, 'bot-1', 'sess-9')
  assert.equal(after['session:sess-9'], 'Review the dashboard loader when I send this.')
  assert.equal(after['bot:bot-1'], undefined)
  assert.deepEqual(before, { 'bot:bot-1': 'Review the dashboard loader when I send this.' }, 'input is not mutated')
})

test('an existing session draft is never overwritten and nothing changes without text', () => {
  const existing = { 'bot:bot-1': 'typed early', 'session:sess-9': 'already here' }
  assert.equal(migrateBotDraftToSession(existing, 'bot-1', 'sess-9'), existing)
  const empty = { 'bot:bot-1': '' }
  assert.equal(migrateBotDraftToSession(empty, 'bot-1', 'sess-9'), empty)
  const other = { 'bot:bot-2': 'another bot' }
  assert.equal(migrateBotDraftToSession(other, 'bot-1', 'sess-9'), other)
})

test('a draft for a different bot is left alone when a session is assigned', () => {
  const drafts = { 'bot:bot-1': 'one', 'bot:bot-2': 'two' }
  const after = migrateBotDraftToSession(drafts, 'bot-1', 'sess-9')
  assert.equal(after['bot:bot-2'], 'two')
  assert.equal(after['session:sess-9'], 'one')
})

test('notes are added after an existing draft with one blank line, never in place of it', () => {
  assert.equal(appendDraft('', 'notes'), 'notes')
  assert.equal(appendDraft('  \n', 'notes'), 'notes')
  assert.equal(appendDraft('Fix the cart', 'notes'), 'Fix the cart\n\nnotes')
  assert.equal(appendDraft('Fix the cart\n', 'notes'), 'Fix the cart\n\nnotes')
  assert.equal(appendDraft('Fix the cart\n\n', 'notes'), 'Fix the cart\n\nnotes')
})
