import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanOutput, pasteData, busyTerminals, noteInput, noteOutput } from '../apps/desktop/src/workspace/terminalLink.ts'

test('pasting into a terminal never presses Enter', () => {
  assert.equal(pasteData('ls -la\n', false), 'ls -la')
  assert.equal(pasteData('a\nb', false), null)
  assert.equal(pasteData('a\r\nb\n', true), '\x1b[200~a\rb\x1b[201~')
})

test('control characters cannot close the paste bracket', () => {
  assert.equal(pasteData('echo \x1b[201~\x03x', true), '\x1b[200~echo [201~x\x1b[201~')
})

test('attached output loses frames, rules and prompt icons', () => {
  assert.equal(cleanOutput('\uf07b /p> ls\n\u2500\u2500\u2500\u2500\n\n\n\nok   \n________'), '/p> ls\n\nok')
})

test('a pane is busy only while output keeps coming, and typing echo does not count', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  noteOutput('a', 10_000)
  assert.equal(busyTerminals().has('a'), false)
  noteOutput('a', 10_500); noteOutput('a', 10_900)
  assert.equal(busyTerminals().has('a'), true)
  t.mock.timers.tick(2000)
  assert.equal(busyTerminals().has('a'), false)
  noteInput('b', 20_000); noteOutput('b', 20_100); noteInput('b', 20_700); noteOutput('b', 20_800)
  assert.equal(busyTerminals().has('b'), false)
})
