import assert from 'node:assert/strict'
import test from 'node:test'
import { addRunEvents } from '../apps/desktop/src/state/sessionStats.ts'

test('run events fill the context meter and the activity list', () => {
  const event = (seq: number, type: string, payload: Record<string, unknown>) => ({ seq, type, payload, runId: 'r' })
  const stats = addRunEvents(undefined, [
    event(1, 'tool.started', { toolCallId: 'a', toolName: 'Bash', summary: 'ls' }),
    event(2, 'tool.completed', { toolCallId: 'a' }),
    event(3, 'usage.updated', { contextTokens: 5000, contextWindow: 200000 }),
    event(4, 'usage.updated', { contextTokens: 6000, contextWindow: null }),
  ])
  assert.deepEqual(stats, { contextTokens: 6000, contextWindow: 200000, activity: [{ id: 'r:a', tool: 'Bash', summary: 'ls', done: true }] })
  assert.equal(addRunEvents(undefined, [event(1, 'message.delta', {})]), undefined)
})
