import assert from 'node:assert/strict'
import test from 'node:test'
import { foldToolSteps } from '../apps/daemon/src/sessions/repository.ts'

const row = (seq: number, type: string, payload: object, timestamp?: string) => ({ seq, type, payload_json: JSON.stringify(payload), ...(timestamp ? { timestamp } : {}) })
const at = (second: number) => `2026-12-26T10:00:${String(second).padStart(2, '0')}.000Z`

test('each step says where it sits in the reply text and when it started and ended', () => {
  const steps = foldToolSteps([
    row(1, 'message.delta', { delta: 'Let me look. ' }, at(0)),
    row(2, 'tool.started', { toolCallId: 'a', toolName: 'Read', summary: 'app.ts' }, at(1)),
    row(3, 'tool.completed', { toolCallId: 'a', summary: 'ok' }, at(2)),
    row(4, 'tool.started', { toolCallId: 'b', toolName: 'Bash', summary: 'pnpm test' }, at(3)),
    row(5, 'tool.completed', { toolCallId: 'b', summary: 'failed', output: '1 failed' }, at(9)),
    row(6, 'message.delta', { delta: 'One test fails.' }, at(10)),
    row(7, 'tool.started', { toolCallId: 'c', toolName: 'Edit', summary: 'app.ts' }, at(11)),
  ], true)
  assert.deepEqual(steps.map(s => [s.id, s.at, s.startedAt, s.endedAt, s.status]), [
    ['a', 13, at(1), at(2), 'done'],
    ['b', 13, at(3), at(9), 'failed'],
    ['c', 28, at(11), undefined, 'stopped'],
  ])
})

test('an old reply without times or text events still folds, with no position or times', () => {
  const [step] = foldToolSteps([
    row(1, 'tool.started', { toolCallId: 'a', toolName: 'Bash', summary: 'ls' }),
    row(2, 'tool.completed', { toolCallId: 'a', summary: 'ok' }),
  ], true)
  assert.deepEqual(step, { id: 'a', label: 'Bash', status: 'done', detail: 'ls' })
})

test('why a reply ended comes only from what was saved', async () => {
  const { endReason } = await import('../apps/daemon/src/sessions/repository.ts')
  assert.equal(endReason('completed', undefined, []), undefined)
  assert.equal(endReason('cancelled', undefined, []), 'you')
  assert.equal(endReason('interrupted', 'DAEMON_RESTARTED', []), 'closed')
  const tries = [row(1, 'run.reconnecting', { attempt: 1, maxAttempts: 10 }), row(2, 'run.reconnecting', { attempt: 10, maxAttempts: 10 })]
  assert.deepEqual(endReason('failed', 'RUNTIME_DISCONNECTED', tries), { lost: 10 })
  // Tries left over, or none made: the cause is not known, so no reason is given.
  assert.equal(endReason('failed', 'RUNTIME_DISCONNECTED', tries.slice(0, 1)), 'none')
  assert.equal(endReason('failed', 'PROVIDER_STOPPED', []), 'none')
  assert.equal(endReason('completed', 'EMPTY_REPLY', []), 'none')
})
