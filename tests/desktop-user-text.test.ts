import assert from 'node:assert/strict'
import { test } from 'node:test'
import { foldSearch, friendlyError, slashCommand } from '../apps/desktop/src/state/userText.ts'

test('search ignores Vietnamese marks', () => {
  assert.ok(foldSearch('Trợ lý Đỏ').includes(foldSearch('tro ly do')))
})

test('raw errors become sentences, unknown ones keep their words', () => {
  assert.equal(friendlyError("Error invoking remote method 'ghost:runs:start': Error: socket hang up"),
    'The connection was lost. Check the network, then try again.')
  assert.equal(friendlyError('API Error: 529 {"type":"error"}'), 'The provider is overloaded right now. Try again in a minute.')
  assert.equal(friendlyError("You've hit your session limit · resets 3:40am"), "You've hit your session limit · resets 3:40am")
})

test('a path is not a slash command', () => {
  assert.equal(slashCommand('/foo bar'), 'foo')
  assert.equal(slashCommand('/usr/bin is missing'), undefined)
})
