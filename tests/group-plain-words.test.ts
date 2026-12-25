import assert from 'node:assert/strict'
import test from 'node:test'
import { addPlanStep, buildTeamPlan, removePlanStep, stepNames, updatePlanStep } from '../apps/desktop/src/state/teamPlan.ts'
import { plainRunNote, stepLabel } from '../apps/desktop/src/state/taskStatus.ts'
import { collectBackgroundActivity } from '../apps/desktop/src/state/promptQueue.ts'
import { friendlyError } from '../apps/desktop/src/state/userText.ts'

const team = { name: 'T', leadBotId: 'lead', memberBotIds: ['lead', 'a', 'b'], bounds: {} }

test('parts are numbered by their place, on screen and in the requests nobody rewrote', () => {
  let plan = buildTeamPlan(team, 'Ship it')
  plan = addPlanStep(plan, 'a', 'Work on this goal and report what you did and found: Ship it')
  const name = (at: number) => stepNames(plan.tasks.map(task => task.planKey))(plan.tasks[at]!.planKey)
  assert.deepEqual([0, 1, 2, 3].map(name), ['part 1', 'part 2', 'part 3', 'summary'])
  assert.deepEqual(plan.tasks.slice(0, 3).map(task => /part \d of \d/.exec(task.prompt)?.[0]), ['part 1 of 3', 'part 2 of 3', 'part 3 of 3'])
  plan = updatePlanStep(plan, plan.tasks[2]!.planKey, { prompt: 'Only the docs' })
  plan = removePlanStep(plan, 'part_1')
  assert.deepEqual([0, 1, 2].map(name), ['part 1', 'part 2', 'summary'])
  assert.match(plan.tasks[0]!.prompt, /^Take part 1 of 2 .*: Ship it$/)
  assert.equal(plan.tasks[1]!.prompt, 'Only the docs')
  assert.equal(plan.summary, '2 parts for T')
})

test('a run speaks of its steps and states in plain words', () => {
  assert.equal(plainRunNote('Assigned [part_2]: Write [x]: y', key => key === 'part_2' ? 'part 1' : stepLabel(key), 'Dev'), 'For Dev, part 1: Write [x]: y')
  assert.equal(plainRunNote('Assigned [lead_synthesis]: Sum up'), 'Summary: Sum up')
  assert.equal(plainRunNote('Completed [delegated_task]'), 'Done: private task')
  assert.equal(plainRunNote('Task [part_1] ended with stopped_by_parent: PARENT_STOPPED'), 'Part 1: cancelled.')
  assert.equal(plainRunNote('Task [part_1] ended with failed: Child run cancelled'), 'Part 1: failed. It was stopped before it finished.')
  assert.equal(plainRunNote('Task stopped_by_parent by user or parent cancellation.'), 'Task cancelled.')
  assert.equal(plainRunNote('Task completed: All good'), 'All good')
  assert.equal(plainRunNote('Task force is ready.'), 'Task force is ready.')
})

test('a private task that waits for an answer is listed as waiting, and a running chat says to stop it first', () => {
  const items = collectBackgroundActivity({ bots: [], activeBotId: null, activeSessionId: null, activePrivateTaskId: null, inTeamView: true, hasBridge: true, streamingBotId: null,
    sessionsByBot: {}, activeRunBySession: {}, runningOutputs: [], backgroundTerminals: [], queuedPromptsByKey: {},
    privateTasks: [{ teamRunId: 'r', taskId: 't', status: 'awaiting_approval', objective: 'Do it', assignedBotId: 'a', teamName: 'T' } as never] })
  assert.deepEqual(items.map(item => [item.status, item.detail]), [['awaiting_approval', 'Waiting for your approval']])
  assert.doesNotMatch(friendlyError('Session "sess_12" already has active run "run_3" (running)'), /sess_|run_/)
})
