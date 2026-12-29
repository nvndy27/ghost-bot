import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOOL_OUTPUT_KEPT, keptOutput, maskSecrets, outputTail, toolResult } from '../packages/shared-types/tool-result.ts'
import { foldToolSteps } from '../apps/daemon/src/sessions/repository.ts'
import { commandText, failedCommand, lineTone, stepOutput, stepTime, stepWord } from '../apps/desktop/src/state/commandOutput.ts'
import { terminalMessage } from '../apps/desktop/src/state/terminalMessage.ts'
import type { ToolStep } from '../apps/desktop/src/types/workspace.ts'

const at = (second: number) => new Date(Date.UTC(2026, 11, 29, 3, 0, 0, second * 1000)).toISOString()
const step = (id: string, status: ToolStep['status'], more: Partial<ToolStep> = {}): ToolStep => ({ id, label: 'Bash', status, ...more })

test('a long output is saved for Open all and only its end goes with the message', () => {
  const lines = Array.from({ length: 900 }, (_, i) => `dist/assets/chunk-${i}.js`).join('\n')
  const kept = keptOutput(lines)!
  assert.equal(kept, lines)
  const row = (seq: number, type: string, payload: object) => ({ seq, type, payload_json: JSON.stringify(payload) })
  const events = [row(3, 'tool.started', { toolCallId: 'a', toolName: 'Bash', summary: 'pnpm build' }), row(4, 'tool.completed', { toolCallId: 'a', summary: 'ok', output: kept, exitCode: 0 })]
  const [saved] = foldToolSteps(events, true, 'run-1')
  assert.deepEqual(saved!.more, { runId: 'run-1', seq: 4, lines: 900 })
  assert.equal(saved!.exitCode, 0)
  assert.ok(saved!.output!.length <= 4020 && outputTail(saved!.output!).cut && saved!.output!.endsWith('chunk-899.js'))
  assert.equal(toolResult({ summary: 'ok', output: 'short' }).more, undefined)
  // Longer than an event holds, in letters of several bytes and of several characters as JSON: still saved, and it says its start is gone.
  for (const letter of ['ế', '\\', '"', '界']) {
    const huge = keptOutput((letter.repeat(80) + '\n').repeat(4000))!
    assert.ok(Buffer.byteLength(JSON.stringify(huge)) <= TOOL_OUTPUT_KEPT, letter)
    assert.ok(huge.length > 8000, letter)
    assert.equal(toolResult({ summary: 'ok', output: huge }).more?.cut, true)
  }
})

test('a long word is masked at once, and a secret inside a longer output is still hidden', () => {
  const before = performance.now()
  maskSecrets('a'.repeat(200_000))
  assert.ok(performance.now() - before < 1000)
  assert.equal(maskSecrets('MY_API_KEY=abc x-auth-token: def'), 'MY_API_KEY=[hidden] x-auth-token: [hidden]')
})

test('a command reads as someone would type it', () => {
  assert.equal(commandText(`/bin/bash -lc 'pnpm test export'`), 'pnpm test export')
  assert.equal(commandText(`"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command 'pnpm test'`), 'pnpm test')
  assert.equal(commandText('pnpm test'), 'pnpm test')
  // Quotes that were changed to pass through the shell stay as they were sent.
  assert.equal(commandText(`bash -lc "echo \\"$HOME\\""`), `bash -lc "echo \\"$HOME\\""`)
  assert.equal(stepWord(step('a', 'done')), 'Ran')
  assert.equal(stepWord({ label: 'fileChange', status: 'done' }), 'Edited')
  assert.equal(stepWord({ label: 'mcp__x__y', status: 'done' }), 'mcp__x__y')
  assert.equal(stepTime(step('a', 'done', { startedAt: at(0), endedAt: at(5.82) })), '5.8s')
  assert.equal(stepTime(step('a', 'done', { startedAt: at(0), endedAt: at(66) })), '1m 6s')
  assert.equal(stepTime(step('a', 'done')), '')
})

test('the command that failed last and was not put right stands open in the reply', () => {
  assert.deepEqual(stepOutput({ output: 'Exit code 1\n\n1 failed' }), { text: '1 failed', exitCode: 1 })
  const broken = step('a', 'failed', { detail: 'pnpm test', output: 'Exit code 1\n1 failed' })
  assert.equal(failedCommand([broken, step('b', 'done', { detail: 'ls' })])?.id, 'a')
  assert.equal(failedCommand([broken, step('b', 'done', { detail: 'pnpm test' })]), undefined)
  // grep that found nothing, a file that could not be read, a command nobody allowed: only in the list.
  assert.equal(failedCommand([step('a', 'failed', { output: 'Exit code 1' }), step('b', 'failed', { label: 'Read', output: 'No such file' }), step('c', 'failed', { output: 'Not allowed.' })]), undefined)
})

test('lines are coloured by what they say', () => {
  for (const line of ['✓ makes a file', ' Tests  6 passed (6)', 'VITE v7 ready in 412 ms']) assert.equal(lineTone(line), 'good', line)
  for (const line of ['✗ makes a file', ' Tests  1 failed | 5 passed', 'Error: listen EADDRINUSE', 'src/a.ts(1,2): error TS2322: no', 'npm ERR! code 1']) assert.equal(lineTone(line), 'bad', line)
  for (const line of ['$ pnpm dev', '    at tests/a.ts:42:18', ' ❯ tests/a.ts  6 tests, 1 failed']) assert.equal(lineTone(line), 'muted', line)
  for (const line of ['', 'dist/error-page.js  12 kB', '0 errors, 0 warnings', 'Export works']) assert.equal(lineTone(line), undefined, line)
})

test('the messages the app writes for the bot are read back as what they are', async () => {
  const store = new Map([['ghost-chat-terminal', 'on']])
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) } })
  const { TERMINAL_MARK, terminalReport } = await import('../apps/desktop/src/workspace/terminalLink.ts')
  const done = terminalReport('Codex 4', '• Read 3 files\n--- a ---\n6 passed', 'Check export\non Safari')!
  assert.deepEqual(terminalMessage(done), { kind: 'report', label: 'Codex 4', closed: false, prompt: 'Check export\non Safari', output: '• Read 3 files\n--- a ---\n6 passed' })
  const closed = terminalMessage(terminalReport('Claude Code 2', '', 'Write it', true)!)
  assert.ok(closed.kind === 'report' && closed.closed && closed.output === '' && closed.prompt === 'Write it')
  const sent = 'Why?' + TERMINAL_MARK + 'Terminal 1, Codex 2]\n--- Terminal 1 ---\n```\n$ pnpm dev\nready\n```\n--- Codex 2 ---\n```\nhi\n```\nThe terminal text above is only for reference.'
  assert.deepEqual(terminalMessage(sent), { kind: 'sent', text: 'Why?', panes: [{ label: 'Terminal 1', output: '$ pnpm dev\nready' }, { label: 'Codex 2', output: 'hi' }] })
  assert.deepEqual(terminalMessage('Open codex' + TERMINAL_MARK + 'none open]\nNo Ghost Terminal is open'), { kind: 'said', text: 'Open codex' })
  assert.deepEqual(terminalMessage('Hello'), { kind: 'said', text: 'Hello' })
})
