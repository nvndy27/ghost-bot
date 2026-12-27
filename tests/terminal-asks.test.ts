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
test('the app tells the bot for each message whose work it is, last of all', () => {
  const { release } = pane('told', half)
  const own = terminalContext('Làm 3 bước: git status, đọc file, đếm dòng', 'p')
  assert.match(own, /```\nThe terminal text above is only for reference\. .*names no terminal .*this work is yours/)
  assert.doesNotMatch(own, /to: <terminal name>/)
  for (const message of ['Gửi prompt này cho Codex trong terminal: Reply OK only', 'nhờ claude xem giúp', 'ask CODEX 4', 'chạy trong PowerShell']) {
    const text = terminalContext(message, 'p')
    assert.match(text, /do not answer it yourself.*"to: <terminal name>"/, message)
    assert.match(text, /Never write a prompt that answers a question/, message)
  }
  for (const message of ['fix the panel', 'determinals', 'sửa claudeCode.ts']) assert.match(terminalContext(message, 'p'), /this work is yours/, message)
  release()
})
// Codex 0.180.0 on Windows right after Enter, for up to a minute.
const starting = '>_ OpenAI Codex (v0.180.0)\n   ~\\shop\n\n› Count the lines of shared.txt\n\n  Waiting for startup  · esc cancel'
test('Codex that is still starting asks nothing, and gets no second prompt', async () => {
  assert.equal(waitingFor(starting), null)
  assert.equal(waitingFor('› Count the lines\n  Waiting\n  for startup\n  · esc cancel'), null, 'narrow')
  assert.equal(waitingFor('Apply the change?\n› Yes\n  No\n  enter confirm · esc cancel'), 'question')
  const { sent, release } = pane('starting', starting)
  await runPrompt('second', 'Codex 4', 'git status', 'p', () => {}, { poll: 1, quiet: 1, limit: 50 })
  assert.deepEqual(sent, [])
  assert.match(agentState('second')!.detail, /still starting/)
  release()
})
test('a prompt Codex holds back while it starts is not reported as finished', async () => {
  let screen = '› Ask Codex to do anything\n  ? for shortcuts'
  const reports: string[] = []
  const release = registerTerminal('held', { label: 'Codex 4', projectId: 'held', agent: true,
    send: async data => { if (data === '\r') { screen = starting; setTimeout(() => { screen = '• 328\n› Ask Codex to do anything\n  ? for shortcuts' }, 150) } },
    terminal: () => ({ rows: 10, modes: { bracketedPasteMode: true }, buffer: { active: { baseY: 0, get length() { return screen.split('\n').length },
      getLine: (row: number) => ({ isWrapped: false, translateToString: () => screen.split('\n')[row] ?? '' }) } } }) as never })
  await runPrompt('held', 'Codex 4', 'Count the lines of shared.txt', 'held', (_, output) => reports.push(output), { poll: 2, quiet: 20, limit: 2000 })
  assert.equal(reports.length, 1)
  assert.match(reports[0]!, /328/)
  release()
})
