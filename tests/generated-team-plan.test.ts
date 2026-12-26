import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TeamRecord } from '@ghost-bot/teams'
import { GeneratedTeamPlans, parseGeneratedPlan, mockPlannerReply } from '../apps/daemon/src/teams/generated-plan.ts'

const team: TeamRecord = {
  id: 'team-a', ownerId: 'local-user', name: 'Team', description: '', leadBotId: 'lead',
  memberBotIds: ['lead', 'worker'], memorySharingPolicy: 'explicit-only',
  bounds: { maxDepth: 3, maxAttempts: 2, maxTokens: 1000, maxDurationMs: 30_000, maxConcurrentTasks: 2, maxTasksPerRun: 8, maxMessages: 20, maxResultBytes: 8192 },
  archivedAt: null, createdAt: '2026-12-25', updatedAt: '2026-12-25',
}
const goal = 'Inspect the source'
const valid = { summary: 'inspect', tasks: [
  { planKey: 'inspect', assignedBotId: 'worker', prompt: 'Inspect code' },
  { planKey: 'lead_synthesis', assignedBotId: 'lead', prompt: 'Summarize the results', dependsOn: ['inspect'] },
] }
const json = (value: unknown) => JSON.stringify(value)
const oneReply = <T extends { tasks: object[] }>(plan:T) => ({...plan,tasks:plan.tasks.map(task=>({...task,replyBudget:1}))})

test('A7 rejects malformed, over-budget, unknown and nonmember planning output', () => {
  assert.deepEqual(parseGeneratedPlan(json(valid), team), oneReply(valid))
  for (const invalid of [
    '~~~json\n' + json(valid) + '\n~~~',
    json(valid) + ' trailing',
    json({ ...valid, unexpected: true }),
    json({ ...valid, summary: 'ghp_123456789012345678901234' }),
    json({ ...valid, summary: 'AKIA' + 'A'.repeat(16) }),
    json({ ...valid, summary: 'gho_' + 'A'.repeat(20) }),
    json({ ...valid, summary: '-----BEGIN ' + 'PRIVATE KEY-----' }),
    json({ ...valid, summary: 'xoxb-' + 'A'.repeat(16) }),
    json({ ...valid, summary: 'ｍật ｋhẩu： example' }),
    json({ ...valid, summary: 'hidden\u200bformat' }),
    json({ ...valid, summary: 'mật khẩu là example' }),
    json({ ...valid, summary: 'password is example' }),
    json({ ...valid, summary: 'access token example' }),
    json({ ...valid, summary: 'mat khau la example' }),
    json({ ...valid, summary: 'DB_PASSWORD=fixture-only-secret' }),
    json({ ...valid, summary: 'token=fixture-only-secret' }),
    json({ ...valid, summary: 'token is fixture-only-secret' }),
    json({ ...valid, summary: 'auth_token=fixture-only-secret' }),
    json({ ...valid, summary: 'https://sample:fixture@example.invalid' }),
    json({ ...valid, tasks: [{ ...valid.tasks[0], planKey: 'password_example' }, { ...valid.tasks[1], dependsOn: ['password_example'] }] }),
    json({ ...valid, tasks: [{ ...valid.tasks[0], write: true }, valid.tasks[1]] }),
    json({ ...valid, tasks: [{ ...valid.tasks[0], assignedBotId: 'other' }, valid.tasks[1]] }),
    json({ ...valid, tasks: [{ ...valid.tasks[0], dependsOn: ['lead_synthesis'] }, valid.tasks[1]] }),
    json({ ...valid, tasks: [{ ...valid.tasks[0], tokenBudget: 1000 }, valid.tasks[1]] }),
    json({ ...valid, tasks: [{ ...valid.tasks[0], durationBudgetMs: 31_000 }, valid.tasks[1]] }),
    json({ ...valid, tasks: [valid.tasks[0], { ...valid.tasks[1], dependsOn: [] }] }),
    json({ ...valid, tasks: [valid.tasks[1], valid.tasks[0]] }),
    json({ ...valid, tasks: [valid.tasks[0], valid.tasks[0], valid.tasks[1]] }),
    'x'.repeat(131_073),
  ]) assert.throws(() => parseGeneratedPlan(invalid, team))
  assert.throws(() => parseGeneratedPlan(json(valid), { ...team, bounds: { ...team.bounds, maxTasksPerRun: 2 } }))
})

test('A7 confirmation consumes only the exact preview, scope and current revision; no automatic run', () => {
  let time = 100
  const drafts = new GeneratedTeamPlans(() => time)
  const proposed = drafts.propose(team, goal, 'routing-a', json(valid))
  const edited = { ...valid, tasks: [{ ...valid.tasks[0], prompt: 'Inspect more code' }, valid.tasks[1]] }
  assert.throws(() => drafts.consume(team, goal, 'routing-a', proposed.draftId, 'missing', valid))
  assert.throws(() => drafts.preview(team, goal, 'routing-a', proposed.draftId, { ...valid, tasks: [valid.tasks[0], { ...valid.tasks[1], prompt: 'Modified summary' }] }))
  const preview = drafts.preview(team, goal, 'routing-a', proposed.draftId, edited)
  assert.equal(preview.estimatedReplies, 2)
  assert.throws(() => drafts.consume(team, goal, 'routing-a', proposed.draftId, preview.confirmationId, valid))
  assert.throws(() => drafts.consume({ ...team, id: 'team-b' }, goal, 'routing-a', proposed.draftId, preview.confirmationId, edited))
  assert.throws(() => drafts.consume(team, 'other goal', 'routing-a', proposed.draftId, preview.confirmationId, edited))
  assert.throws(() => drafts.consume(team, goal, 'routing-b', proposed.draftId, preview.confirmationId, edited))
  assert.throws(() => drafts.consume({ ...team, archivedAt: 'yesterday' }, goal, 'routing-a', proposed.draftId, preview.confirmationId, edited))
  assert.deepEqual(drafts.consume(team, goal, 'routing-a', proposed.draftId, preview.confirmationId, edited), oneReply(edited))
  assert.throws(() => drafts.consume(team, goal, 'routing-a', proposed.draftId, preview.confirmationId, edited))
  const second = drafts.propose(team, goal, 'routing-a', json(valid))
  const secondPreview = drafts.preview(team, goal, 'routing-a', second.draftId, valid)
  time += 11 * 60_000
  assert.throws(() => drafts.consume(team, goal, 'routing-a', second.draftId, secondPreview.confirmationId, valid))
})

test('A7 mock is explicitly deterministic, valid, preserves input and uses no model; impossible bounds fail', () => {
  assert.deepEqual(mockPlannerReply(team, goal), mockPlannerReply(team, goal))
  const plan = parseGeneratedPlan(mockPlannerReply(team, goal), team)
  assert.ok(plan.tasks[0].prompt.includes(goal))
  assert.equal(plan.tasks.at(-1)?.assignedBotId, team.leadBotId)
  assert.throws(() => mockPlannerReply({ ...team, bounds: { ...team.bounds, maxTasksPerRun: 2 } }, goal))
})

test('A7 real service/migrated DB: mock draft creates zero tasks; only exact one-use Run creates a team run', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { openGhostBotDatabase } = await import('../apps/daemon/src/db/client.ts')
  const { BotRepository } = await import('../apps/daemon/src/bots/repository.ts')
  const { SessionRepository } = await import('../apps/daemon/src/sessions/repository.ts')
  const { RunOrchestrator } = await import('../apps/daemon/src/execution/orchestrator.ts')
  const { RuntimePolicyBroker } = await import('../apps/daemon/src/runtime/policy-broker.ts')
  const { TeamsExecutionBridge } = await import('../apps/daemon/src/teams/execution-bridge.ts')
  const { TeamsService } = await import('../apps/daemon/src/teams/service.ts')
  const dir = mkdtempSync(join(tmpdir(), 'ghost-a7-'))
  const db = await openGhostBotDatabase(dir)
  try {
    const now = new Date().toISOString()
    for (const id of ['lead', 'worker']) db.sqlite.prepare(
      `INSERT INTO agents (id, name, description, avatar_json, instructions, runtime_id, model_id, effort, workspace_path, permission_mode, created_at, updated_at)
        VALUES (?, ?, '', '{}', '', 'mock', 'mock-model', 'medium', ?, 'workspace', ?, ?)`,
    ).run(id, id, dir, now, now)
    const botRepo = new BotRepository(db)
    let mode: 'mock' | 'codex' = 'mock'
    const orchestrator = new RunOrchestrator(db)
    const bridge = new TeamsExecutionBridge({
      dbHandle: db, botRepo, sessionRepo: new SessionRepository(db), orchestrator,
      policyBroker: new RuntimePolicyBroker(),
      getRuntimeState: () => ({ runtimeMode: mode, codexVersion: null, authMethod: 'none', accountId: null }),
    })
    const service = new TeamsService(db, botRepo, bridge)
    const group = service.createTeam({ name: 'Group', leadBotId: 'lead', memberBotIds: ['lead', 'worker'] })
    const count = (table: 'team_runs' | 'team_tasks' | 'runs') => (db.sqlite.prepare('SELECT count(*) n FROM ' + table).get() as { n: number }).n
    await assert.rejects(() => service.generatePlan(group.id, "Token ghp_123456789012345678901234"))
    const discarded = await service.generatePlan(group.id, goal)
    const discardedReview = await service.reviewGeneratedPlan(group.id, goal, discarded.draftId, discarded.plan)
    assert.equal(service.discardGeneratedPlan(group.id, discarded.draftId).discarded, true)
    await assert.rejects(service.startTeamRun({ teamId: group.id, goal, idempotencyKey: "discarded", plan: discarded.plan, generatedConfirmation: { draftId: discarded.draftId, confirmationId: discardedReview.confirmationId } }))
    const draft = await service.generatePlan(group.id, goal)
    assert.equal(draft.source, 'offline-mock')
    const preview = await service.reviewGeneratedPlan(group.id, goal, draft.draftId, draft.plan)
    assert.deepEqual([count('team_runs'), count('team_tasks'), count('runs')], [0, 0, 0])
    const input = { teamId: group.id, goal, idempotencyKey: 'ui-explicit-run', plan: draft.plan,
      generatedConfirmation: { draftId: draft.draftId, confirmationId: preview.confirmationId } }
    mode = 'codex'
    await assert.rejects(service.startTeamRun(input))
    await assert.rejects(() => service.generatePlan(group.id, goal))
    assert.deepEqual([count('team_runs'), count('team_tasks'), count('runs')], [0, 0, 0])
    mode = 'mock'
    const changedPlan = { ...draft.plan, summary: 'changed' }
    await assert.rejects(service.startTeamRun({ ...input, plan: changedPlan }))
    assert.equal(count('team_runs'), 0)
    const started = await service.startTeamRun(input)
    assert.ok(started.created)
    assert.equal(count('team_runs'), 1)
    assert.equal(count('runs'), 0) // no worker autoExecute in this probe
    await assert.rejects(service.startTeamRun(input))
    assert.equal(count('team_runs'), 1)
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('A7 B1 editor: summary is immutable; move respects dependencies; last worker cannot disappear', async () => {
  const { addPlanStep, movePlanStep, movePlanStepTo, removePlanStep, renamePlanStep, updatePlanStep } = await import('../apps/desktop/src/state/teamPlan.ts')
  let plan = addPlanStep(valid, 'worker', 'Independent check')
  assert.equal(updatePlanStep(plan, 'lead_synthesis', { assignedBotId: 'worker', prompt: 'Changed' }), plan)
  assert.equal(removePlanStep(plan, 'lead_synthesis'), plan)
  assert.equal(removePlanStep(valid, 'inspect'), valid)
  const added = plan.tasks[1].planKey
  plan = movePlanStep(plan, added, -1)
  assert.equal(plan.tasks[0].planKey, added)
  assert.equal(movePlanStep(plan, 'lead_synthesis', -1), plan)
  const dependent = { ...plan, tasks: [{ ...plan.tasks[0] }, { ...plan.tasks[1], dependsOn: [added] }, plan.tasks[2]] }
  assert.equal(movePlanStep(dependent, added, 1), dependent)
  assert.equal(movePlanStepTo(dependent, added, dependent.tasks[1].planKey), dependent)
  assert.equal(movePlanStepTo(plan, added, 'lead_synthesis'), plan)
  const dragged=movePlanStepTo(plan, added, plan.tasks[1].planKey)
  assert.equal(dragged.tasks[1].planKey, added)
  assert.equal(dragged.tasks.at(-1)?.planKey, 'lead_synthesis')
  const renamed=renamePlanStep(valid,'inspect','Review tests')
  assert.equal(renamed.tasks[0].planKey,'Review_tests')
  assert.deepEqual(renamed.tasks[1].dependsOn,['Review_tests'])
  assert.equal(renamePlanStep(valid,'lead_synthesis','Other'),valid)
  assert.equal(renamePlanStep(valid,'inspect','lead synthesis'),valid)
  assert.equal(renamePlanStep(valid,'inspect','password example'),valid)
  assert.deepEqual(parseGeneratedPlan(json(renamed),team),oneReply(renamed))
})

test('A7 preview displays exact initial and maximum reply attempts; changing a ceiling invalidates Run',()=>{
  const drafts=new GeneratedTeamPlans(()=>100)
  const plan={...valid,tasks:[{...valid.tasks[0]!,replyBudget:2},{...valid.tasks[1]!,replyBudget:1}]}
  const proposed=drafts.propose(team,goal,'scope',json(plan))
  assert.equal(proposed.estimatedReplies,2)
  assert.equal(proposed.maxReplyAttempts,3)
  const reviewed=drafts.preview(team,goal,'scope',proposed.draftId,plan)
  assert.equal(reviewed.maxReplyAttempts,3)
  const changed={...plan,tasks:[{...plan.tasks[0]!,replyBudget:1},plan.tasks[1]!]}
  assert.throws(()=>drafts.consume(team,goal,'scope',proposed.draftId,reviewed.confirmationId,changed))
  assert.throws(()=>parseGeneratedPlan(json({...plan,tasks:[{...plan.tasks[0]!,replyBudget:3},plan.tasks[1]!]}),team))
  assert.deepEqual(drafts.consume(team,goal,'scope',proposed.draftId,reviewed.confirmationId,plan),plan)
})

test('A7 native task DTO preserves reviewed attempt maximum for the actual renderer',async()=>{
  const {TeamTaskDtoSchema}=await import('../packages/shared-types/ipc.ts')
  const task=TeamTaskDtoSchema.parse({id:'native-task',teamRunId:'run',planKey:'Review_tests',assignedBotId:'worker',status:'failed',attempt:2,maxAttempts:2,replyLimitReached:true})
  assert.deepEqual([task.attempt,task.maxAttempts,task.replyLimitReached],[2,2,true])
})
