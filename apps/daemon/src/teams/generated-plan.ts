import { randomUUID } from 'node:crypto'
import { containsCredentialPattern } from '@ghost-bot/memory'
import { TeamPlanInputSchema } from '@ghost-bot/shared-types/ipc'
import { validateTaskPlan, type TeamRecord, type TeamTaskPlan } from '@ghost-bot/teams'
import { DaemonError, redactSecrets } from '../errors.ts'

const MAX_REPLY_BYTES = 128 * 1024
const DRAFT_TTL_MS = 10 * 60_000
const MAX_DRAFTS = 64
export const LEAD_SYNTHESIS_KEY = 'lead_synthesis'

function invalid(message: string): never {
  throw new DaemonError('INVALID_GENERATED_PLAN', message, { statusCode: 400 })
}

/** Reject known credential forms and invisible formatting before a draft stores or displays text. */
export function assertSafePlannerText(text: string): string {
  const normalized = text.normalize('NFKC')
  const folded = normalized.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  const credentialLabel = /(?:^|[^\p{L}\p{N}_])(?:password|passwd|passphrase|api[ _-]?key|(?:access|refresh|auth)[ _-]?token|authorization|secret(?:[ _-]?key)?|cookie|private[ _-]?key|credentials?|token|mat[ _-]*khau|ma[ _-]*bi[ _-]*mat|khoa[ _-]*api)(?:\s*[:=]|\s+\S)/iu
  const credentialAssignment = /(?:^|[^\p{L}\p{N}])(?:[a-z0-9]+[_-])*(?:password|passwd|passphrase|token|api[_-]?key|secret|credential|authorization|cookie|private[_-]?key)(?:[_-][a-z0-9]+)*["']?\s*[:=]/iu
  const embedded = /\b(?:authorization\s*[:=]?\s*)?(?:basic\s+[A-Za-z0-9+/=]{4,}|bearer\s+[^\s,;]{4,})|\b[a-z][a-z0-9+.-]*:\/\/[^\s/@:]+:[^\s/@]+@/i
  if (containsCredentialPattern(text) || containsCredentialPattern(normalized) || redactSecrets(normalized) !== normalized || credentialLabel.test(folded) || credentialAssignment.test(folded) || embedded.test(normalized) ||
      /\p{Cf}/u.test(text) || Array.from(text).some(c => /\p{Cc}/u.test(c) && !['\n','\t','\r'].includes(c))) {
    invalid('Remove credentials or hidden formatting from the planning text')
  }
  return text
}

/** Strictly check the model's untrusted complete JSON response, not Markdown fragments. */
export function parseGeneratedPlan(raw: string, team: TeamRecord): TeamTaskPlan {
  if (Buffer.byteLength(raw, 'utf8') > MAX_REPLY_BYTES) invalid('Plan reply is too large')
  let decoded: unknown
  try { decoded = JSON.parse(raw) } catch { invalid('The planner did not return complete JSON') }
  const parsed = TeamPlanInputSchema.safeParse(decoded)
  if (!parsed.success) invalid('The planner returned an invalid plan schema')
  // Generated drafts never silently inherit retries from a larger group cap.
  const plan = { ...parsed.data, tasks: parsed.data.tasks.map(task => ({ ...task, replyBudget: task.replyBudget ?? 1 })) }
  for (const text of [plan.summary, ...plan.tasks.flatMap(task => [task.prompt,task.planKey,task.planKey.replaceAll('_',' ')])]) assertSafePlannerText(text)
  if (team.archivedAt) invalid('The group is archived')
  validateTaskPlan(plan, team)
  if (plan.tasks.length < 2) invalid('The plan needs work and a final lead summary')
  const summary = plan.tasks.at(-1)!
  const workers = plan.tasks.slice(0, -1)
  const keys = new Set(workers.map(task => task.planKey))
  if (summary.planKey !== LEAD_SYNTHESIS_KEY || summary.assignedBotId !== team.leadBotId ||
      summary.dependsOn?.length !== workers.length ||
      !summary.dependsOn.every(key => keys.has(key)) ||
      new Set(summary.dependsOn).size !== keys.size) {
    invalid('The final step must be the lead summary and wait for every other step')
  }
  const earlier = new Set<string>()
  let totalTokens = 0
  for (const task of plan.tasks) {
    if (!/^[a-zA-Z0-9_-]+$/.test(task.planKey) || task.planKey === '__root__' ||
        (task.dependsOn && (new Set(task.dependsOn).size !== task.dependsOn.length ||
          task.dependsOn.some(dep => !earlier.has(dep))))) invalid('Step order or dependencies are invalid')
    totalTokens += task.tokenBudget ?? (team.bounds.maxTokens ? Math.max(1, Math.floor(team.bounds.maxTokens / plan.tasks.length)) : 0)
    if (task.durationBudgetMs && team.bounds.maxDurationMs && task.durationBudgetMs > team.bounds.maxDurationMs) {
      invalid('Step duration exceeds the group limit')
    }
    earlier.add(task.planKey)
  }
  if (team.bounds.maxTokens && totalTokens > team.bounds.maxTokens) invalid('Plan estimate exceeds the group token limit')
  return plan
}

interface Draft {
  scope: string
  teamId: string
  ownerId: string
  goal: string
  expiresAt: number
  summaryPrompt: string
  source: 'offline-mock'|'manual-live'
  confirmation?: { id: string; plan: string; executionBinding:string }
}

function scope(team: TeamRecord, revision: string) {
  return JSON.stringify([team.ownerId, team.id, team.updatedAt, team.archivedAt, team.leadBotId, team.memberBotIds, team.bounds, revision])
}

/** Draft/confirmation state is volatile: restart cannot execute a previously reviewed plan. */
export class GeneratedTeamPlans {
  private readonly drafts = new Map<string, Draft>()
  private readonly now: () => number
  constructor(now = Date.now) { this.now = now }

  propose(team: TeamRecord, goal: string, revision: string, raw: string,source:Draft['source']='offline-mock') {
    const plan = parseGeneratedPlan(raw, team)
    for (const [id, draft] of this.drafts) if (draft.expiresAt <= this.now()) this.drafts.delete(id)
    if (this.drafts.size >= MAX_DRAFTS) invalid('Too many open drafts; close the old plan and try again later')
    const draftId = randomUUID()
    this.drafts.set(draftId, {
      scope: scope(team, revision), teamId: team.id, ownerId: team.ownerId, goal, expiresAt: this.now() + DRAFT_TTL_MS,
      summaryPrompt: plan.tasks.at(-1)!.prompt,source,
    })
    return { draftId, plan,source, estimatedReplies: plan.tasks.length, maxReplyAttempts: plan.tasks.reduce((sum, task) => sum + (task.replyBudget ?? 1), 0) }
  }

  discard(team: TeamRecord, draftId: string): boolean {
    const draft = this.drafts.get(draftId)
    if (!draft || draft.teamId !== team.id || draft.ownerId !== team.ownerId) return false
    return this.drafts.delete(draftId)
  }

  source(team:TeamRecord,draftId:string):Draft['source']{
    const draft=this.drafts.get(draftId)
    if(!draft||draft.teamId!==team.id||draft.ownerId!==team.ownerId||draft.expiresAt<=this.now())throw new DaemonError('PLAN_DRAFT_STALE','Plan changed or expired; preview a new plan',{statusCode:409})
    return draft.source
  }

  invalidateReview(team:TeamRecord,draftId:string){
    this.source(team,draftId)
    const draft=this.drafts.get(draftId)
    if(draft)delete draft.confirmation
  }

  private get(team: TeamRecord, goal: string, revision: string, draftId: string): Draft {
    const draft = this.drafts.get(draftId)
    if (!draft || draft.expiresAt <= this.now() || team.archivedAt || draft.goal !== goal || draft.scope !== scope(team, revision)) {
      throw new DaemonError('PLAN_DRAFT_STALE', 'Plan changed or expired; preview a new plan', { statusCode: 409 })
    }
    return draft
  }

  preview(team: TeamRecord, goal: string, revision: string, draftId: string, edited: unknown,executionBinding='') {
    const draft = this.get(team, goal, revision, draftId)
    delete draft.confirmation
    const plan = parseGeneratedPlan(JSON.stringify(edited), team)
    if (plan.tasks.at(-1)!.prompt !== draft.summaryPrompt) invalid('The lead summary cannot be edited')
    const confirmationId = randomUUID()
    draft.confirmation = { id: confirmationId, plan: JSON.stringify(plan),executionBinding }
    return { confirmationId, estimatedReplies: plan.tasks.length, maxReplyAttempts: plan.tasks.reduce((sum, task) => sum + (task.replyBudget ?? 1), 0), plan }
  }

  consume(team: TeamRecord, goal: string, revision: string, draftId: string, confirmationId: string, edited: unknown,executionBinding='') {
    const draft = this.get(team, goal, revision, draftId)
    const plan = parseGeneratedPlan(JSON.stringify(edited), team)
    if (!draft.confirmation || draft.confirmation.id !== confirmationId || draft.confirmation.plan !== JSON.stringify(plan) || draft.confirmation.executionBinding!==executionBinding) {
      throw new DaemonError('PLAN_CONFIRMATION_MISMATCH', 'Preview the exact edited plan before running it', { statusCode: 409 })
    }
    this.drafts.delete(draftId)
    return plan
  }
}

/** Deterministic offline fixture only, never an AI/code-reading result. */
export function mockPlannerReply(team: TeamRecord, goal: string, source?: {files: ReadonlyArray<{path: string; lines: number}>; partial: boolean}): string {
  if (team.bounds.maxTasksPerRun < 3 || team.bounds.maxDepth < 2) invalid('Group limits cannot fit both work and a lead summary; use the template')
  const targets = (team.memberBotIds.filter(id => id !== team.leadBotId).length
    ? team.memberBotIds.filter(id => id !== team.leadBotId) : [team.leadBotId])
    .slice(0, Math.min(25, team.bounds.maxTasksPerRun - 2))
  const tasks = targets.map((assignedBotId, index) => ({
    planKey: 'part_' + (index + 1), assignedBotId,
    prompt: source
      ? 'Inspect these locally read source files: ' + (source.files.filter((_,i) => i % targets.length === index).map(file => file.path + ' (' + file.lines + ' lines)').join(', ') || 'Review the other findings') + '. Report for the goal: ' + goal
      : 'Inspect and report your part of the goal: ' + goal,
  }))
  return JSON.stringify({ summary: source ? 'Offline mock plan from ' + source.files.length + ' bounded code files' + (source.partial ? ' (partial)' : '') : 'Offline mock plan', tasks: [
    ...tasks, { planKey: LEAD_SYNTHESIS_KEY, assignedBotId: team.leadBotId,
      prompt: 'Summarize the completed steps for the goal: ' + goal, dependsOn: tasks.map(task => task.planKey) },
  ] })
}
