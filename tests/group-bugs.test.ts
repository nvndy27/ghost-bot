import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BotRepository } from '../apps/daemon/src/bots/repository.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { liftTeamLimits } from '../apps/daemon/src/teams/member-routing.ts'
import { TeamsService } from '../apps/daemon/src/teams/service.ts'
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

test('a team without a token limit finishes work far past the old 12000', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-bot-tokens-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const teams = new TeamsService(db, new BotRepository(db), {
      revalidateWorkerPolicy: async () => ({ allowed: true, reasonCode: 'OK', resolvedPermissionMode: 'read-only', runtimeId: 'mock', accountId: 'a' }),
      dispatch: async () => ({ status: 'completed', outputText: 'done', tokensUsed: 40_000, durationMs: 1 }),
      isMockMode: () => true,
    } as never)
    const team = teams.createTeam({ name: 'T', leadBotId: 'chief', memberBotIds: ['chief', 'developer'] })
    assert.equal(team.bounds.maxTokens, 0)
    // A team stored with the old limits.
    db.sqlite.prepare("UPDATE teams SET bounds_json = json_set(bounds_json, '$.maxTokens', 12000, '$.maxDurationMs', 600000)").run()
    const damaged = teams.createTeam({ name: 'Damaged', leadBotId: 'chief', memberBotIds: ['chief'] })
    db.sqlite.prepare("UPDATE teams SET bounds_json = '{' WHERE id = ?").run(damaged.id)
    liftTeamLimits(db)
    assert.deepEqual([teams.getTeam(team.id).bounds.maxTokens, teams.getTeam(team.id).bounds.maxDurationMs], [0, 3_600_000])
    const { run } = await teams.startTeamRun({ teamId: team.id, goal: 'g', idempotencyKey: 'k', plan: {
      summary: 's', tasks: [
        { planKey: 'a', assignedBotId: 'developer', prompt: 'a' },
        { planKey: 'b', assignedBotId: 'chief', prompt: 'b', dependsOn: ['a'] },
      ] } })
    const result = await teams.executeTeamRunToCompletion(run.id)
    assert.equal(result.status, 'completed')
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true })
  }
})
