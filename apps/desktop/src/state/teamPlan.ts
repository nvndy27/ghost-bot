import { stepLabel } from './taskStatus.ts'

/** The daemon's limit on steps, its own root step included (packages/teams validateBounds default). */
export const planStepLimit = (bounds: Record<string, number | undefined>) => bounds.maxTasksPerRun ?? 25

/** The plan a team run starts from: one step per member, then the lead puts their work together. */
export type TeamPlanStep = { planKey: string; assignedBotId: string; prompt: string; dependsOn?: string[]; replyBudget?: number }
export type TeamPlan = { summary: string; tasks: TeamPlanStep[] }
type PlanTeam = {
  name: string
  leadBotId: string
  memberBotIds: string[]
  bounds: Record<string, number | undefined>
}

const SYNTHESIS = 'lead_synthesis'
export const partPrompt = (goal: string, index: number, count: number) => count === 1
  ? `Work on this goal and report what you did and found: ${goal}`
  : `Take part ${index} of ${count} of this goal; the other members take the other parts. ` +
    `Cover what fits your role, say what you did and found, and do not repeat the others: ${goal}`
const synthesisPrompt = (goal: string) => `Put the members' work together into one final answer for: ${goal}`

/** Splits the goal across the members other than the lead, as many as the run's step limit allows. */
export function buildTeamPlan(team: PlanTeam, goal: string): TeamPlan {
  const workers = team.memberBotIds.filter(id => id !== team.leadBotId)
  // The daemon counts its own root step against the limit; the lead's summary needs depth 2.
  const available = Math.max(1, planStepLimit(team.bounds) - 1)
  const summarise = workers.length > 0 && (team.bounds.maxDepth ?? 3) >= 2 && available >= 2
  const room = available - (summarise ? 1 : 0)
  const chosen = workers.slice(0, room)
  if (!chosen.length) return { summary: `Single-lead plan for ${team.name}`, tasks: [{ planKey: 'lead_task', assignedBotId: team.leadBotId, prompt: goal }] }
  const tasks: TeamPlanStep[] = chosen.map((botId, index) => ({ planKey: `part_${index + 1}`, assignedBotId: botId, prompt: partPrompt(goal, index + 1, chosen.length) }))
  if (summarise) tasks.push({ planKey: SYNTHESIS, assignedBotId: team.leadBotId, prompt: synthesisPrompt(goal), dependsOn: tasks.map(task => task.planKey) })
  return { summary: `${chosen.length} part${chosen.length === 1 ? '' : 's'} for ${team.name}`, tasks }
}

const AUTO = /^(?:Take part \d+ of \d+ of this goal; .*?do not repeat the others|Work on this goal and report what you did and found): /s
/** Prompts nobody rewrote follow the number of parts: "part 2 of 3", never "part 2 of 2" beside a third one. */
function renumber(plan: TeamPlan): TeamPlan {
  const parts = plan.tasks.filter(task => task.planKey.startsWith('part_'))
  const summary = plan.summary.replace(/^\d+ parts?(?= for )/, `${parts.length} part${parts.length === 1 ? '' : 's'}`)
  return { ...plan, summary, tasks: plan.tasks.map(task => {
    const at = parts.indexOf(task)
    const auto = at < 0 ? null : AUTO.exec(task.prompt)
    return auto ? { ...task, prompt: partPrompt(task.prompt.slice(auto[0].length), at + 1, parts.length) } : task
  }) }
}

/** What each step is called on screen: parts by their place, so removing one leaves no gap in the numbers. */
export function stepNames(planKeys: readonly string[]): (planKey: string) => string {
  const parts = planKeys.filter(key => /^part_\d+$/.test(key))
  return planKey => parts.includes(planKey) ? `part ${parts.indexOf(planKey) + 1}` : stepLabel(planKey)
}

export function updatePlanStep(plan: TeamPlan, planKey: string, patch: Partial<Pick<TeamPlanStep, 'assignedBotId' | 'prompt'>>): TeamPlan {
  if (planKey === SYNTHESIS) return plan
  return { ...plan, tasks: plan.tasks.map(task => task.planKey === planKey ? { ...task, ...patch } : task) }
}

/** A new step before the lead's summary, which then waits for it too. */
export function addPlanStep(plan: TeamPlan, assignedBotId: string, prompt: string): TeamPlan {
  let n = plan.tasks.length + 1
  while (plan.tasks.some(task => task.planKey === `part_${n}`)) n++
  const step: TeamPlanStep = { planKey: `part_${n}`, assignedBotId, prompt }
  const at = plan.tasks.findIndex(task => task.planKey === SYNTHESIS)
  const tasks = at < 0 ? [...plan.tasks, step] : [
    ...plan.tasks.slice(0, at), step,
    { ...plan.tasks[at]!, dependsOn: [...(plan.tasks[at]!.dependsOn ?? []), step.planKey] },
    ...plan.tasks.slice(at + 1),
  ]
  return renumber({ ...plan, tasks })
}

/** Removes a step and every wait on it; the last step stays. */
export function removePlanStep(plan: TeamPlan, planKey: string): TeamPlan {
  if (planKey === SYNTHESIS || plan.tasks.length <= (plan.tasks.some(task => task.planKey === SYNTHESIS) ? 2 : 1)) return plan
  return renumber({
    ...plan,
    tasks: plan.tasks.filter(task => task.planKey !== planKey).map(task => task.dependsOn
      ? { ...task, dependsOn: task.dependsOn.filter(key => key !== planKey) }
      : task),
  })
}


/** Human names become existing durable plan keys; update every dependency, never the summary.
 * No extra storage or display-only field that would disappear after Run. */
export function renamePlanStep(plan: TeamPlan, planKey: string, name: string): TeamPlan {
  if (planKey === SYNTHESIS || !plan.tasks.some(task => task.planKey === planKey)) return plan
  const trimmed = name.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9 -]{0,47}$/.test(trimmed) ||
      /(?:^|[ -])(?:password|passwd|passphrase|api[ -]?key|(?:access|refresh|auth)[ -]?token|secret|credential|cookie|private[ -]?key|mat[ -]?khau)(?:[ -]|$)/i.test(trimmed) ||
      /^(?:sk-|xox[baprs]-|gh[opurs]-|AKIA)/i.test(trimmed)) return plan
  const next = trimmed.replace(/ +/g, '_')
  if (next === planKey || ['__root__','lead_synthesis','lead_task','delegated_task'].includes(next.toLowerCase()) ||
      /^part_\d+$/i.test(next) || plan.tasks.some(task => task.planKey.toLowerCase() === next.toLowerCase())) return plan
  return { ...plan, tasks: plan.tasks.map(task => ({
    ...task,
    planKey: task.planKey === planKey ? next : task.planKey,
    ...(task.dependsOn ? {dependsOn: task.dependsOn.map(dep => dep === planKey ? next : dep)} : {}),
  })) }
}

/** Move one step to the target's position, retaining the original dependency order or refusing.
 * Dropping on the immutable summary never moves either side. */
export function movePlanStepTo(plan: TeamPlan, planKey: string, targetKey: string): TeamPlan {
  const at = plan.tasks.findIndex(task => task.planKey === planKey)
  const to = plan.tasks.findIndex(task => task.planKey === targetKey)
  if (at < 0 || to < 0 || at === to || planKey === SYNTHESIS || targetKey === SYNTHESIS) return plan
  const tasks = [...plan.tasks]
  const [step] = tasks.splice(at, 1)
  tasks.splice(to, 0, step!)
  const earlier = new Set<string>()
  for (const task of tasks) {
    if (task.dependsOn?.some(key => !earlier.has(key))) return plan
    earlier.add(task.planKey)
  }
  return renumber({ ...plan, tasks })
}

/** Keyboard reorder uses the same exact dependency and immutable summary check as dragging. */
export function movePlanStep(plan: TeamPlan, planKey: string, delta: -1 | 1): TeamPlan {
  const at = plan.tasks.findIndex(task => task.planKey === planKey)
  const target = at >= 0 ? plan.tasks[at + delta] : undefined
  return target ? movePlanStepTo(plan, planKey, target.planKey) : plan
}

export type TeamPlanDraft = {
  goal: string
  plan: TeamPlan
  generated?: { draftId: string; confirmationId?: string; estimatedReplies: number; maxReplyAttempts: number; source: 'offline-mock'|'manual-live'; workerReady:boolean }
}
