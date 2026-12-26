import assert from 'node:assert/strict'
import test from 'node:test'
import { busyShells, parseStat } from '../apps/desktop/electron/agent-running.ts'
import { commandRunning, looksRunning, noteEnter, noteInput, noteOutput, noteResize, registerTerminal } from '../apps/desktop/src/workspace/terminalLink.ts'

test('only a real shell prompt counts as idle, not a download or another program’s prompt', () => {
  for (const line of ['Downloading 45%', '> ', '>>> ', 'mysql> ', 'Compiling', 'Total: <b>', 'PS C:\\work> npm test']) assert.equal(looksRunning(line), true, line)
  for (const line of ['me@pc:~/shop$ ', 'root@pc:/# ', 'PS C:\\work> ', 'PS HKLM:\\> ', 'C:\\Users\\Me> ', 'me@pc ~/shop> ', '~/shop ❯ ']) assert.equal(looksRunning(line), false, line)
})

test('a shell with a child process is busy, whatever its screen says', () => {
  const table = new Map([
    [10, { parent: 1, name: 'bash', tty: 5 }], [11, { parent: 10, name: 'sleep', tty: 5 }],
    [20, { parent: 1, name: 'bash', tty: 6 }],
    [30, { parent: 1, name: 'bash', tty: 7 }], [31, { parent: 30, name: 'ssh-agent', tty: 0 }],
  ])
  assert.deepEqual([...busyShells([10, 20, 30], table)], [10])
  assert.deepEqual([...busyShells([99], table)], [99], 'a shell the list does not have is not called idle')
})

test('Git Bash runs under a starter with the same name', () => {
  const table = new Map([
    [10, { parent: 1, name: 'bash.exe' }], [11, { parent: 10, name: 'bash.exe' }],
    [20, { parent: 1, name: 'bash.exe' }], [21, { parent: 20, name: 'bash.exe' }], [22, { parent: 21, name: 'node.exe' }],
    [30, { parent: 1, name: 'pwsh.exe' }], [31, { parent: 30, name: 'node.exe' }],
    [40, { parent: 1, name: 'pwsh.exe' }],
  ])
  assert.deepEqual([...busyShells([10, 20, 30, 40], table)], [20, 30])
})

test('/proc lines are read past odd names; a dead process is left out', () => {
  assert.deepEqual(parseStat('42 (a) b (c) S 7 42 42 34817 50 4194304'), [42, { name: 'a) b (c', parent: 7, tty: 34817 }])
  assert.equal(parseStat('42 (sleep) Z 7 42 42 34817 50 4194304'), null)
})

test('a silent command keeps its terminal counted as working until the prompt is back', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let rows: string[] = [], cursorY = 0
  const release = registerTerminal('quiet', { label: 'T', projectId: 'x', send: async () => {}, terminal: () => ({ buffer: { active: {
    get length() { return rows.length }, baseY: 0, get cursorY() { return cursorY },
    getLine: (row: number) => rows[row] === undefined ? undefined : { isWrapped: false, translateToString: () => rows[row] } } } }) as never })
  const show = (...lines: string[]) => { rows = lines; cursorY = lines.length - 1 }
  try {
    show('~ λ '); noteResize('quiet', 0); noteOutput('quiet', 5000); t.mock.timers.tick(2100)
    assert.equal(commandRunning('quiet'), false)
    noteInput('quiet', 6000); show('~ λ sleep 30')
    assert.equal(commandRunning('quiet'), false, 'still typing')
    noteEnter('quiet'); show('~ λ sleep 30', '')
    assert.equal(commandRunning('quiet'), true)
    show('~ λ sleep 30', 'Downloading 45%')
    assert.equal(commandRunning('quiet'), true)
    show('~ λ sleep 30', '~ λ ')
    assert.equal(commandRunning('quiet'), false)
  } finally { release() }
})
