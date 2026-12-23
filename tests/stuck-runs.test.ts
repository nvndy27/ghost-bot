import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { addRunEvents, endActivity } from '../apps/desktop/src/state/sessionStats.ts'
import { elapsed } from '../apps/desktop/src/state/userText.ts'
import { runAntigravityCli } from '../packages/runtime-adapters/antigravity/antigravity-cli.ts'

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

/** A stand-in for agy: it starts a command that holds the output open, and ignores a polite stop. */
async function fakeAgy(after: string) {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-stuck-'))
  const script = join(dir, 'agy.cjs')
  await writeFile(script, `
    process.on('SIGTERM', () => {})
    const child = require('node:child_process').spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: ['ignore', 'inherit', 'ignore'] })
    require('node:fs').writeFileSync(${JSON.stringify(join(dir, 'pids'))}, process.pid + ' ' + child.pid)
    const step = (index, state) => console.log(JSON.stringify({ event: 'step_update', step_update: { step_index: index, step_type: 'tool', tool_name: 'run_command', state } }))
    step(1, 'RUNNING')
    ${after}`)
  return { dir, script, pids: async () => (await readFile(join(dir, 'pids'), 'utf8')).split(' ').map(Number) }
}

test('Stop ends the program and the command it started, and the turn reports it', async () => {
  const fake = await fakeAgy('setInterval(() => {}, 1000)')
  const abort = new AbortController()
  try {
    const seen: string[] = []
    let stoppedAt = 0
    for await (const event of runAntigravityCli({ command: process.execPath, home: fake.dir, cwd: fake.dir, args: [fake.script], prompt: 'x', signal: abort.signal })) {
      seen.push(event.type)
      if (event.type === 'tool.started') { stoppedAt = Date.now(); abort.abort() }
    }
    assert.deepEqual(seen, ['tool.started', 'run.cancelled'])
    assert.ok(Date.now() - stoppedAt < 7000, 'before the daemon gives up waiting at 8 seconds')
    await wait(300)
    assert.deepEqual((await fake.pids()).map(alive), [false, false])
  } finally {
    abort.abort()
    await rm(fake.dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('a reply that agy sends only with its result is shown, and a streamed one is not repeated', async () => {
  for (const [streamed, expected] of [['', ['Hello']], [`console.log(JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Hello' } }));`, ['Hello']]] as const) {
    const dir = await mkdtemp(join(tmpdir(), 'ghost-reply-'))
    const script = join(dir, 'agy.cjs')
    await writeFile(script, streamed + `console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'Hello' } }))`)
    const text: string[] = []
    for await (const event of runAntigravityCli({ command: process.execPath, home: dir, cwd: dir, args: [script], prompt: 'x', signal: new AbortController().signal })) {
      if (event.type === 'message.delta') text.push(event.text)
    }
    assert.deepEqual(text, expected)
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('a tool step that failed is reported as failed', async () => {
  const fake = await fakeAgy(`step(1, 'ERROR'); console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS' } })); setInterval(() => {}, 1000)`)
  const abort = new AbortController()
  try {
    const seen: string[] = []
    for await (const event of runAntigravityCli({ command: process.execPath, home: fake.dir, cwd: fake.dir, args: [fake.script], prompt: 'x', signal: abort.signal })) {
      seen.push(event.type === 'tool.completed' ? event.summary : event.type)
      if (event.type === 'run.completed') break
    }
    assert.deepEqual(seen, ['tool.started', 'failed', 'run.completed'])
  } finally {
    abort.abort()
    await wait(300)
    await rm(fake.dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('a step that never reported back stops spinning when its run ends', () => {
  const started = (runId: string) => ({ seq: 1, type: 'tool.started', payload: { toolCallId: 'a', toolName: 'Bash' }, runId })
  const stats = addRunEvents(addRunEvents(undefined, [started('one')]), [started('two')])!
  assert.deepEqual(endActivity(stats, 'one').activity.map(item => [item.done, item.stopped]), [[true, true], [false, undefined]])
  assert.ok(endActivity(stats).activity.every(item => item.done), 'after a restart nothing is running')
  const done = endActivity(stats)
  assert.equal(endActivity(done), done, 'nothing to change keeps the same object')
})

test('the time of a reply reads in seconds, minutes and hours', () => {
  const from = '2026-12-23T10:00:00.000Z', after = (seconds: number) => elapsed(from, Date.parse(from) + seconds * 1000)
  assert.deepEqual([0, 1, 59, 60, 531, 3600, 3725].map(after), ['', '1s', '59s', '1m 0s', '8m 51s', '1h 0m 0s', '1h 2m 5s'])
  assert.equal(elapsed(undefined, Date.now()), '')
})
