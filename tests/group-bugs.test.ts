import assert from 'node:assert/strict'
import test from 'node:test'
import { TeamsExecutionBridge } from '../apps/daemon/src/teams/execution-bridge.ts'
import { mentionIds, mentionNames } from '../apps/desktop/src/state/mentions.ts'

test('mentions show names and route by id', () => {
  const bots = [{ id: 'dev', name: 'Dev' }, { id: 'bot-b2db5962', name: 'Dev Lead' }]
  assert.equal(mentionNames('@bot-b2db5962 hi @dev', bots), '@Dev Lead hi @Dev')
  assert.equal(mentionIds('@Dev Lead hi @Dev', ['dev', 'bot-b2db5962'], bots), '@bot-b2db5962 hi @dev')
})

test('a stop the runtime confirms a moment later is not reported as uncertain', async () => {
  let reads = 0
  const bridge = new TeamsExecutionBridge({
    pollIntervalMs: 1,
    orchestrator: {
      cancelRun: () => ({ run: { status: 'cancelling' } }),
      getRun: () => ({ status: ++reads < 3 ? 'cancelling' : 'cancelled' }),
    },
  } as never)
  const ack = await bridge.requestCancellation({ teamRunId: 'r', taskId: 't', daemonRunId: 'd', providerSessionId: null })
  assert.equal(ack.confirmedStopped, true)
})
