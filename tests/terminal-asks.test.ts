import assert from 'node:assert/strict'
import { test } from 'node:test'
import { agentState, paneQuestion, questionLine, runPrompt, waitingFor } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { registerTerminal, terminalContext } from '../apps/desktop/src/workspace/terminalLink.ts'

// Codex 0.180.0 on Windows, seen in the app at three widths.
const wide = `Folder access
C:\\Users\\me\\shop

Trust this folder? Codex can read, edit, and run files here, subject to your permission
settings. Folder settings can run code automatically, even without a model request. Continue
only if you trust these files. Your trust decision will be saved.

› 1. Trust and continue
  2. Back to Agent Command Center

enter continue · esc back · ctrl+c quit`
const half = `Folder access
C:\\Users\\me\\shop

Trust this folder? Codex can read, edit, and
run files here, subject to your permission
settings. Folder settings can run code
automatically, even without a model request.
Continue only if you trust these files. Your
trust decision will be saved.

› 1. Trust and continue
  2. Back to Agent Command Center

enter continue · esc back · ctrl+c quit`
const narrow = `Trust this
folder?
Codex can
read, edit,
and run
files here.
Your trust
decision
will be
saved.

› 1. Trust and
     continue
  2. Back to
     Agent
     Command
     Center

enter
continue ·
esc back`

function pane(id: string, screen: string) {
  const sent: string[] = [], lines = screen.split('\n')
  const release = registerTerminal(id, { label: 'Codex 4', projectId: 'p', agent: 'codex', send: async (data: string) => { sent.push(data) },
    terminal: () => ({ rows: lines.length, modes: { bracketedPasteMode: true }, buffer: { active: { length: lines.length, viewportY: 0, baseY: 0,
      getLine: (row: number) => ({ isWrapped: false, translateToString: () => lines[row] ?? '' }) } } }) as never })
  return { sent, release }
}

test('a prompt never reaches a pane that asks to trust the folder, however narrow it is', async () => {
  for (const [name, screen] of Object.entries({ wide, half, narrow })) {
    assert.equal(waitingFor(screen), 'question', name)
    const { sent, release } = pane(name, screen)
    await runPrompt('ask-' + name, 'Codex 4', 'git status', 'p', () => {}, { poll: 1, quiet: 1, limit: 50 })
    assert.deepEqual(sent, [], name)
    assert.equal(agentState('ask-' + name)?.phase, 'error', name)
    release()
  }
})
test('the question itself is shown, not only its keys', () => {
  const { release } = pane('shown', half)
  const question = paneQuestion('shown')!
  assert.match(question.text, /^Trust this folder\? Codex can read/)
  assert.doesNotMatch(question.text, /esc back/)
  assert.match(questionLine(question), /^Trust this folder\?/)
  release()
})
test('in a very narrow pane the question is put back together', () => {
  const { release } = pane('thin', narrow)
  assert.equal(questionLine(paneQuestion('thin')!), 'Trust this folder?')
  release()
})
test('a pane back at its shell prompt asks nothing, though the old question is still on screen', () => {
  assert.equal(waitingFor(`${wide}\nPS C:\\Users\\me\\shop>`), null)
  assert.equal(waitingFor('Trust this folder?\n❯ No, exit\n  Yes, I trust this folder\nenter to confirm · esc to cancel\nme@pc:~/shop$ '), null)
  assert.equal(waitingFor('Overwrite C:\\a.txt? (y/n)'), 'question')
  assert.equal(waitingFor('Trust this folder?\n❯'), 'question', 'an agent also draws ❯')
})
test('after a change of width the question is read from the rows, not from lines joined with old pieces', () => {
  const lines = ['  Trust this folder? Codex can', '  read, edit, and run files here,', '› 1. Trust and continue', '  enter continue · esc back']
  const release = registerTerminal('resized', { label: 'Codex 4', projectId: 'p', agent: 'codex', send: async () => {},
    terminal: () => ({ rows: 4, modes: {}, buffer: { active: { length: 4, viewportY: 0, baseY: 0,
      getLine: (row: number) => ({ isWrapped: row === 1, translateToString: () => lines[row] ?? '' }) } } }) as never })
  assert.equal(paneQuestion('resized')!.text.split('\n')[0]!.trim(), 'Trust this folder? Codex can')
  release()
})
test('a bot is told first to do its own work and never to answer a pane for the user', () => {
  const { release } = pane('told', half)
  const text = terminalContext(3000, 'p')
  assert.match(text, /only for reference\. Do what the user asks yourself/)
  assert.match(text, /never holds up your work/)
  assert.match(text, /Never write a prompt that answers a question/)
  release()
})
