import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { toolOutput, toolResult } from '../packages/shared-types/tool-result.ts'
import { foldToolSteps } from '../apps/daemon/src/sessions/repository.ts'
import { runAntigravityCli } from '../packages/runtime-adapters/antigravity/antigravity-cli.ts'

const row = (seq: number, type: string, payload: object) => ({ seq, type, payload_json: JSON.stringify(payload) })

test('a step keeps what it printed or why it failed, and bare ok or failed adds nothing', () => {
  assert.deepEqual(toolResult({ summary: 'ok' }), { failed: false })
  assert.deepEqual(toolResult({ summary: 'failed' }), { failed: true })
  assert.deepEqual(toolResult({ summary: 'failed', output: 'exit 1\nno such file' }), { failed: true, output: 'exit 1\nno such file' })
  // Output that starts with the word "Error" is not a failure by itself.
  assert.deepEqual(toolResult({ summary: 'ok', output: 'Errors: 0' }), { failed: false, output: 'Errors: 0' })
  assert.deepEqual(toolResult({ summary: 'denied by server', isError: true }), { failed: true, output: 'denied by server' })
  assert.equal(toolOutput('\u001b[31mred\u001b[0m\r\nnext'), 'red\nnext')
  assert.equal(toolOutput([{ type: 'text', text: 'one' }, { type: 'image' }, { type: 'text', text: 'two' }]), 'one\ntwo')
  assert.equal(toolOutput({ any: 1 }), undefined)
  assert.equal(toolOutput('DB_PASSWORD=hunter2hunter\nport=1'), 'DB_PASSWORD=[hidden]\nport=1')
  assert.doesNotMatch(toolOutput('x'.repeat(5000) + ' ghp_' + 'a'.repeat(30))!, /ghp_/)
  assert.doesNotMatch(toolOutput(`-----BEGIN PRIVATE KEY-----\n${'Qk1'.repeat(3000)}\n-----END PRIVATE KEY-----\ndone`)!, /Qk1/)
  const started = Date.now()
  toolOutput('a'.repeat(3_000_000))
  assert.ok(Date.now() - started < 1500, 'one long line does not hold the daemon up')
  const long = toolOutput('a'.repeat(9000) + 'THE END')!
  assert.ok(long.length <= 4020 && long.endsWith('THE END'))
  assert.deepEqual(foldToolSteps([
    row(1, 'tool.started', { toolCallId: 'a', toolName: 'Bash', summary: 'pnpm test' }),
    row(2, 'tool.completed', { toolCallId: 'a', summary: 'failed', output: '2 tests failed' }),
  ], true), [{ id: 'a', label: 'Bash', status: 'failed', detail: 'pnpm test', output: '2 tests failed' }])
  assert.deepEqual(foldToolSteps([row(1, 'tool.started', { toolCallId: 'a', toolName: 'fileChange' }),
    row(2, 'tool.completed', { toolCallId: 'a', summary: 'ok', edits: [{ path: '/p/a.ts', added: 2, removed: 0 }, { path: '/p/b.ts', added: -1, removed: 'x' }, { path: 5 }, null] })], true)[0]!.edits,
    [{ path: '/p/a.ts', added: 2, removed: 0 }, { path: '/p/b.ts' }])
})

test('Antigravity steps pass on their output and their error', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-output-'))
  const script = join(dir, 'agy.cjs')
  const step = (index: number, state: string, more: object) => `console.log(${JSON.stringify(JSON.stringify({ event: 'step_update', step_update: { step_index: index, step_type: 'tool', tool_name: 'run_command', state, ...more } }))});`
  await writeFile(script, step(1, 'RUNNING', {}) + step(1, 'DONE', { tool_info: { output: 'built in 2s' } }) + step(2, 'RUNNING', {}) + step(2, 'ERROR', { error: 'command not found' })
    + step(3, 'RUNNING', {}) + step(3, 'DONE', {}) + `console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'x' } }))`)
  try {
    const seen: unknown[] = []
    for await (const event of runAntigravityCli({ command: process.execPath, home: dir, cwd: dir, args: [script], prompt: 'x', signal: new AbortController().signal })) {
      if (event.type === 'tool.completed') seen.push([event.summary, event.output])
    }
    assert.deepEqual(seen, [['ok', 'built in 2s'], ['failed', 'command not found'], ['ok', undefined]])
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 5 }) }
})

test('Antigravity text written after a step starts a new paragraph, never at the start of the answer', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-paragraph-'))
  const script = join(dir, 'agy.cjs')
  const line = (value: object) => `console.log(${JSON.stringify(JSON.stringify(value))});`
  const say = (text: string) => line({ event: 'step_update', step_update: { step_index: 0, step_type: 'agent_response', text_delta: text } })
  const tool = (index: number, state: string) => line({ event: 'step_update', step_update: { step_index: index, step_type: 'tool', tool_name: 'run_command', state } })
  await writeFile(script, tool(1, 'RUNNING') + tool(1, 'DONE') + say('Mình xem') + say(' file.') + tool(2, 'RUNNING') + tool(2, 'DONE') + say('Xong.')
    + say('\n') + tool(3, 'RUNNING') + tool(3, 'DONE') + say('Hết.') + line({ event: 'result', result: { status: 'SUCCESS' } }))
  try {
    let text = ''
    for await (const event of runAntigravityCli({ command: process.execPath, home: dir, cwd: dir, args: [script], prompt: 'x', signal: new AbortController().signal })) {
      if (event.type === 'message.delta') text += event.text
    }
    assert.equal(text, 'Mình xem file.\n\nXong.\nHết.')
  } finally { await rm(dir, { recursive: true, force: true, maxRetries: 5 }) }
})
