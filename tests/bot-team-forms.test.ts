import assert from 'node:assert/strict'
import test from 'node:test'
import { addPlanStep, buildTeamPlan, removePlanStep, updatePlanStep } from '../apps/desktop/src/state/teamPlan.ts'
import { carryChoices, projectForFolder, type ProviderLiveEntry } from '../apps/desktop/src/state/providerCatalog.ts'

const team = (members: number, bounds: Record<string, number> = {}) => ({
  name: 'Crew', leadBotId: 'lead', memberBotIds: ['lead', ...Array.from({ length: members }, (_, i) => `m${i + 1}`)],
  bounds: { maxTasksPerRun: 25, maxDepth: 3, ...bounds },
})

test('a team run gives every member a part, then the lead sums up', () => {
  const plan = buildTeamPlan(team(3), 'Ship the login page')
  assert.deepEqual(plan.tasks.map(task => task.assignedBotId), ['m1', 'm2', 'm3', 'lead'])
  assert.deepEqual(plan.tasks.at(-1)!.dependsOn, ['part_1', 'part_2', 'part_3'])
  assert.match(plan.tasks[1]!.prompt, /part 2 of 3/)
})

test('the plan fits the run limits the daemon checks (its root step counts)', () => {
  // 5 steps per run: root + 3 parts + summary.
  assert.equal(buildTeamPlan(team(6, { maxTasksPerRun: 5 }), 'g').tasks.length, 4)
  // 2 steps per run leaves room for one part and no summary.
  assert.deepEqual(buildTeamPlan(team(3, { maxTasksPerRun: 2 }), 'g').tasks.map(task => task.planKey), ['part_1'])
  // Depth 1 has no room for a step that waits on others.
  assert.equal(buildTeamPlan(team(2, { maxDepth: 1 }), 'g').tasks.some(task => task.dependsOn?.length), false)
  assert.deepEqual(buildTeamPlan(team(0), 'g').tasks.map(task => task.assignedBotId), ['lead'])
})

test('Preview plan steps can be edited, added and removed without breaking the waits', () => {
  let plan = buildTeamPlan(team(2), 'g')
  plan = updatePlanStep(plan, 'part_1', { assignedBotId: 'm2', prompt: 'Write the tests' })
  assert.deepEqual(plan.tasks[0], { planKey: 'part_1', assignedBotId: 'm2', prompt: 'Write the tests' })
  plan = addPlanStep(plan, 'm1', 'Review it')
  assert.deepEqual(plan.tasks.map(task => task.planKey), ['part_1', 'part_2', 'part_4', 'lead_synthesis'])
  assert.deepEqual(plan.tasks.at(-1)!.dependsOn, ['part_1', 'part_2', 'part_4'])
  plan = removePlanStep(plan, 'part_2')
  assert.deepEqual(plan.tasks.at(-1)!.dependsOn, ['part_1', 'part_4'])
  const single = buildTeamPlan(team(0), 'g')
  assert.equal(removePlanStep(single, 'lead_task'), single)
})

test('switching provider keeps each choice the new one still offers', () => {
  const entry = (allowed: ProviderLiveEntry['allowedPermissions'], models: ProviderLiveEntry['models']): ProviderLiveEntry =>
    ({ runtimeId: 'x', label: 'X', ready: true, statusText: '', detail: '', models, allowedPermissions: allowed })
  const claude = entry(['read-only', 'ask-approval', 'workspace', 'auto'], [{ id: 'sonnet', label: 'Sonnet', efforts: ['low', 'medium', 'high'] }, { id: 'opus', label: 'Opus', efforts: ['medium', 'high'] }])
  assert.deepEqual(carryChoices(claude, { modelId: 'opus', effort: 'high', permission: 'auto' }, 'sonnet'), { modelId: 'opus', effort: 'high', permission: 'auto' })
  assert.deepEqual(carryChoices(claude, { modelId: 'gpt-5', effort: 'low', permission: 'workspace' }, 'sonnet'), { modelId: 'sonnet', effort: 'low', permission: 'workspace' })
  assert.deepEqual(carryChoices(claude, { modelId: 'opus', effort: 'low', permission: 'workspace' }), { modelId: 'opus', effort: 'medium', permission: 'workspace' })
  const agy = entry(['read-only', 'workspace', 'auto'], [])
  assert.equal(carryChoices(agy, { modelId: 'm', effort: 'e', permission: 'ask-approval' }).permission, 'read-only')
  assert.equal(carryChoices(agy, { modelId: 'm', effort: 'e', permission: 'workspace' }, undefined, ['workspace']).permission, 'read-only')
  assert.equal(carryChoices(entry([], []), { modelId: 'm', effort: 'e', permission: 'auto' }).permission, 'auto')
  // Codex offers no Bypass, also while it is not connected and reports nothing.
  assert.equal(carryChoices(entry([], []), { modelId: 'm', effort: 'e', permission: 'full-access' }, undefined, ['auto', 'full-access']).permission, 'read-only')
})

test('choosing another folder moves the bot to the project that holds it', () => {
  const projects = [{ projectId: 'app', path: 'C:\\code\\app' }, { projectId: 'web', path: 'C:\\code\\app\\web' }, { projectId: 'api', path: 'D:/api' }]
  assert.equal(projectForFolder(projects, 'C:\\code\\app\\web\\src', 'app'), 'app')
  assert.equal(projectForFolder(projects, 'c:/code/app/web/src', 'api'), 'web')
  assert.equal(projectForFolder(projects, 'D:\\api\\', null), 'api')
  assert.equal(projectForFolder(projects, 'C:\\code\\application', 'app'), null)
})

test('the plans pass the daemon’s own plan check', async () => {
  const { validateTaskPlan, validateBounds } = await import('../packages/teams/src/security/validation.ts')
  for (const [members, bounds] of [[3, {}], [6, { maxTasksPerRun: 5 }], [3, { maxTasksPerRun: 2 }], [2, { maxDepth: 1 }], [0, {}]] as const) {
    const shape = team(members, bounds)
    const record = { ...shape, bounds: validateBounds(shape.bounds) } as never
    assert.doesNotThrow(() => validateTaskPlan(buildTeamPlan(shape, 'goal'), record), `${members} members ${JSON.stringify(bounds)}`)
  }
})
