import { randomUUID } from 'node:crypto'
import {
  TaskSummaryMetaSchema,
  TeamDiscussionRepliesSchema,
  type TeamDiscussionCancel,
  type TeamDiscussionCancelResponse,
  type TeamDiscussionList,
  type TeamDiscussionPage,
  type TeamDiscussionSend,
  type TeamDiscussionTurn,
} from '@ghost-bot/shared-types/ipc'
import type { AgentRuntime } from '@ghost-bot/shared-types/runtime'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError, redactSecrets } from '../errors.ts'
import type { RuntimeRegistry } from '../runtime/registry.ts'
import type { TeamMemberRoutingService } from './member-routing.ts'
import type { TeamsService } from './service.ts'

interface DiscussionRow {
  id: string
  seq: number
  prompt: string
  replies_json: string
  created_at: string
}

interface ActiveDiscussionState {
  startedAt: string
  operationId: string
  text: string
  botIds: string[]
  controller: AbortController
  activeRuns: Map<string, DiscussionRuntime>
  writing: { botId: string; round: number; text: string }[]
}

type DiscussionRuntime = Pick<AgentRuntime, 'createSession' | 'run' | 'cancel'>

/** Real subscription runtimes, supplied by the daemon. Group chat there is text only. */
export interface LiveDiscussion {
  runtime(runtimeId: string): Promise<{ adapter: DiscussionRuntime; workspace: string }>
  bot(botId: string): { name: string; instructions: string } | null
}

const MAX_ACTIVE_DISCUSSIONS = 4
const MAX_DISCUSSION_CONCURRENCY = 2
const MAX_REPLY_CHARS = 8192
const MAX_TURN_TOTAL_CHARS = 24_576
const DEFAULT_DURATION_MS = 30_000
const MAX_DURATION_MS = 120_000
// Real models answer in turns of two; a whole group can take minutes.
export const LIVE_DURATION_MS = 10 * 60_000

function toTurn(row: DiscussionRow): TeamDiscussionTurn {
  return {
    id: row.id,
    seq: row.seq,
    text: row.prompt,
    replies: TeamDiscussionRepliesSchema.parse(JSON.parse(row.replies_json)),
    createdAt: row.created_at,
  }
}

async function runWithConcurrencyLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
  onFailure?: () => void,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  let firstError: unknown = null
  let hasError = false
  const workerCount = Math.max(1, Math.min(limit, items.length))
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length && !hasError) {
      const idx = nextIndex++
      try {
        results[idx] = await worker(items[idx], idx)
      } catch (err) {
        if (!hasError) {
          hasError = true
          firstError = err
          onFailure?.()
        }
        return
      }
    }
  })
  await Promise.allSettled(workers)
  if (hasError) {
    throw firstError
  }
  return results
}

export class TeamDiscussion {
  private readonly db: DatabaseHandle
  private readonly teams: TeamsService
  private readonly routing: TeamMemberRoutingService
  private readonly runtime: RuntimeRegistry
  private readonly live?: LiveDiscussion
  private readonly activeTurns = new Map<string, ActiveDiscussionState>()

  constructor(db: DatabaseHandle, teams: TeamsService, routing: TeamMemberRoutingService, runtime: RuntimeRegistry, live?: LiveDiscussion) {
    this.live = live
    this.db = db
    this.teams = teams
    this.routing = routing
    this.runtime = runtime
  }

  list(input: TeamDiscussionList): TeamDiscussionPage {
    this.teams.getTeam(input.teamId)
    const rows = this.db.sqlite.prepare(`
      SELECT id, seq, prompt, replies_json, created_at FROM team_discussion_turns
      WHERE team_id = ? AND seq < ? ORDER BY seq DESC LIMIT 21
    `).all(input.teamId, input.beforeSeq ?? Number.MAX_SAFE_INTEGER) as unknown as DiscussionRow[]
    const turns = rows.slice(0, 20).map((row) => {
      const turn = toTurn(row)
      const metaRow = this.db.sqlite
        .prepare(`SELECT value_json FROM settings WHERE key = ?`)
        .get(`teams.task-summary-turn:${row.id}`) as { value_json: string } | undefined
      if (metaRow) {
        try {
          const parsed = TaskSummaryMetaSchema.safeParse(JSON.parse(metaRow.value_json))
          if (parsed.success) {
            turn.taskSummary = parsed.data
          }
        } catch {
          // ignore malformed task summary metadata
        }
      }
      return turn
    }).reverse()
    const running = this.activeTurns.get(input.teamId)
    return {
      turns,
      nextBeforeSeq: rows.length > 20 ? turns[0].seq : null,
      active: running ? { operationId: running.operationId, text: running.text, botIds: running.botIds, startedAt: running.startedAt, writing: running.writing } : null,
    }
  }

  async cancel(input: TeamDiscussionCancel): Promise<TeamDiscussionCancelResponse> {
    this.teams.getTeam(input.teamId)
    const active = this.activeTurns.get(input.teamId)
    if (!active || (input.operationId && active.operationId !== input.operationId)) {
      return { teamId: input.teamId, cancelled: false }
    }
    active.controller.abort(new Error('cancelled'))
    await this.stopRuns(active)
    return { teamId: input.teamId, cancelled: true }
  }

  async abortAll(): Promise<void> {
    const entries = [...this.activeTurns.values()]
    for (const active of entries) {
      active.controller.abort(new Error('daemon_stopping'))
      await this.stopRuns(active)
    }
    this.activeTurns.clear()
  }

  private async stopRuns(active: ActiveDiscussionState): Promise<void> {
    await Promise.all([...active.activeRuns].map(([runId, runtime]) => runtime.cancel(runId).catch(() => {})))
  }

  /** Earlier turns, so each member answers as part of one conversation. */
  private transcript(teamId: string): string {
    const rows = this.list({ teamId }).turns.slice(-6)
    return rows.map((turn) => [
      turn.taskSummary ? '' : `User: ${turn.text.slice(0, 600)}`,
      ...turn.replies.filter((r) => !r.failed).map((r) => `${this.live?.bot(r.botId)?.name ?? r.botId}: ${r.text.slice(0, 600)}`),
    ].filter(Boolean).join('\n')).map(redactSecrets).join('\n').slice(-6000)
  }

  async send(input: TeamDiscussionSend): Promise<TeamDiscussionTurn> {
    // A pasted key is hidden once, so what is sent, stored, shown and compared on retry is the same text.
    input = { ...input, text: redactSecrets(input.text) }
    const team = this.teams.getTeam(input.teamId)
    const mock = this.runtime.getOfflineDiscussionRuntime()
    const live = !mock && this.live && this.runtime.getRuntimeMode() === 'codex' ? this.live : null
    if ((!mock && !live) || team.archivedAt) {
      throw new DaemonError('TEAM_DISCUSSION_GATED', 'Group discussion is not available for this group', { statusCode: 403 })
    }
    const mentions = new Set([...input.text.matchAll(/(?:^|\s)@([a-zA-Z0-9_-]+)(?![a-zA-Z0-9_-])/g)].map((match) => match[1]))
    if ([...mentions].some((id) => id !== 'all' && !team.memberBotIds.includes(id))) {
      throw new DaemonError('TEAM_MEMBER_UNAVAILABLE', 'Mention only members of this group', { statusCode: 400 })
    }
    const targets = mentions.size === 0 || mentions.has('all')
      ? team.memberBotIds : team.memberBotIds.filter((id) => mentions.has(id))
    const rounds = input.rounds === 2 && targets.length > 1 ? 2 : 1

    const existing = this.db.sqlite.prepare(`
      SELECT id, seq, prompt, replies_json, created_at
      FROM team_discussion_turns WHERE team_id = ? AND operation_id = ?
    `).get(team.id, input.operationId) as unknown as DiscussionRow | undefined
    if (existing) {
      const parsedExisting = toTurn(existing)
      const existingRounds = parsedExisting.replies.some((r) => r.round === 2) ? 2 : 1
      if (existing.prompt !== input.text || existingRounds !== rounds) {
        throw new DaemonError(
          'IDEMPOTENCY_CONFLICT',
          'The discussion operation already has different text or round count',
          { statusCode: 409 },
        )
      }
      return parsedExisting
    }
    if (this.activeTurns.has(team.id) || this.activeTurns.size >= MAX_ACTIVE_DISCUSSIONS) {
      throw new DaemonError('TEAM_DISCUSSION_BUSY', 'Wait for the current discussion turn to finish', { statusCode: 409 })
    }

    const concurrency = Math.max(1, Math.min(MAX_DISCUSSION_CONCURRENCY, team.bounds.maxConcurrentTasks || MAX_DISCUSSION_CONCURRENCY))
    const durationLimitMs = live ? LIVE_DURATION_MS : Math.max(1_000, Math.min(MAX_DURATION_MS, team.bounds.maxDurationMs || DEFAULT_DURATION_MS))
    // Bounded character output cap across all member replies in this turn (not exact provider token accounting).
    const totalCharBudget = Math.max(MAX_REPLY_CHARS, Math.min(MAX_TURN_TOTAL_CHARS, team.bounds.maxTokens ? team.bounds.maxTokens * 4 : MAX_TURN_TOTAL_CHARS))

    const generation = this.runtime.getGeneration()
    const controller = new AbortController()
    const state: ActiveDiscussionState = {
      operationId: input.operationId,
      text: input.text,
      botIds: targets,
      startedAt: new Date().toISOString(),
      controller,
      activeRuns: new Map(),
      writing: [],
    }
    const history = live ? this.transcript(team.id) : ''
    this.activeTurns.set(team.id, state)

    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort(new Error('timeout'))
      void this.stopRuns(state)
    }, durationLimitMs)

    try {
      const resolved = await Promise.all(targets.map(async (botId) => {
        const key = { teamId: team.id, botId }
        const choice = await this.routing.get(key)
        // A real group keeps going when one member cannot run; the offline one refuses up front.
        if (mock && (!choice.supported || !choice.effective.accountId ||
            !['mock', 'mock-offline'].includes(choice.effective.runtimeId))) {
          throw new DaemonError('TEAM_ROUTING_UNAVAILABLE', 'A targeted member cannot use offline discussion', { statusCode: 409 })
        }
        return { key, choice }
      }))

      let reservedChars = 0
      const assertNotAborted = () => {
        if (controller.signal.aborted) {
          throw new DaemonError(
            timedOut ? 'TEAM_DISCUSSION_TIMEOUT' : 'TEAM_DISCUSSION_CANCELLED',
            timedOut ? 'Group discussion exceeded time budget' : 'Group discussion stopped',
            { statusCode: timedOut ? 504 : 499 },
          )
        }
      }
      const abortActiveTurn = () => {
        if (!controller.signal.aborted) {
          controller.abort(new Error('sibling_failed'))
        }
        void this.stopRuns(state)
      }

      const runMemberRound = async (
        target: (typeof resolved)[number],
        promptText: string,
        round: 1 | 2,
      ): Promise<TeamDiscussionTurn['replies'][number]> => {
        assertNotAborted()
        const started = Date.now()
        if (generation !== this.runtime.getGeneration() || (mock && !this.runtime.getOfflineDiscussionRuntime())) {
          throw new DaemonError('TEAM_ROUTING_CHANGED', 'The runtime changed during discussion', { statusCode: 409 })
        }
        const { supported, effective } = target.choice
        if (live && (!supported || !effective.accountId)) {
          throw new Error('Connect this bot\'s account and check its model and effort.')
        }
        this.routing.revalidate(target.key, target.choice)
        const { adapter: runtime, workspace } = mock
          ? { adapter: mock, workspace: '' }
          : await live!.runtime(effective.runtimeId)
        const profile = live?.bot(target.key.botId)
        const draft = !live ? promptText : [
          `You are ${profile?.name ?? target.key.botId}, one of several AI assistants in a group chat.`,
          profile?.instructions.slice(0, 4000) ?? '',
          'Reply with plain chat text only. Do not use tools, run commands or read files.',
          history ? `Earlier messages, for context only:\n${history}` : '',
          promptText,
        ].filter(Boolean).join('\n\n')
        // People type names; a model given "@bot-1a2b" does not know that means itself.
        const request = !live ? draft : draft.replace(/@([a-zA-Z0-9_-]+)/g, (whole, id: string) => {
          const name = team.memberBotIds.includes(id) ? live.bot(id)?.name : undefined
          return name ? `@${name}` : whole
        })
        const session = await runtime.createSession({
          agentId: target.key.botId,
          accountId: effective.accountId!,
          modelId: target.choice.effective.modelId,
          effort: target.choice.effective.effort,
          permission: 'read-only',
          workspace,
          instructions: '',
        })
        assertNotAborted()
        let text = ''
        const writing = { botId: target.key.botId, round, text }
        state.writing.push(writing)
        let completed = false
        const runId = randomUUID()
        state.activeRuns.set(runId, runtime)
        try {
          const serviceTier = target.choice.override?.serviceTier
          for await (const event of runtime.run({ runId, session, text: request, ...(serviceTier ? { serviceTier } : {}) })) {
            assertNotAborted()
            if (event.type === 'message.delta') {
              const remainingTurnBudget = Math.max(0, totalCharBudget - reservedChars)
              const maxAllowed = Math.min(MAX_REPLY_CHARS - text.length, remainingTurnBudget)
              if (maxAllowed > 0) {
                const chunk = event.text.slice(0, maxAllowed)
                text += chunk
                writing.text = text
                reservedChars += chunk.length
              }
            } else if (event.type === 'run.completed') {
              completed = true
            } else if (event.type === 'run.cancelled') {
              throw new DaemonError(
                timedOut ? 'TEAM_DISCUSSION_TIMEOUT' : 'TEAM_DISCUSSION_CANCELLED',
                timedOut ? 'Group discussion exceeded time budget' : 'Group discussion stopped',
                { statusCode: timedOut ? 504 : 499 },
              )
            } else if (event.type === 'run.failed') {
              throw new Error(event.message)
            } else if (live && event.type === 'usage.updated') {
              continue
            } else if (live) {
              await runtime.cancel(runId).catch(() => {})
              throw new Error('Tried to use a tool. Group chat is text only.')
            } else {
              throw new DaemonError('TEAM_DISCUSSION_EVENT_REJECTED', 'Offline discussion received a disallowed event', { statusCode: 502 })
            }
          }
        } finally {
          state.activeRuns.delete(runId)
        }
        if (!completed || !text.trim()) {
          throw new DaemonError('TEAM_DISCUSSION_INCOMPLETE', 'Offline discussion did not complete', { statusCode: 502 })
        }
        return {
          botId: target.key.botId,
          routing: target.choice.effective,
          revision: target.choice.revision,
          text,
          round,
          ...(live ? { workedMs: Date.now() - started } : {}),
        }
      }

      // A provider failure costs that member its reply only. Stops, timeouts and policy refusals still end the turn.
      const failures: unknown[] = []
      const attempt: typeof runMemberRound = async (target, promptText, round) => {
        try {
          return await runMemberRound(target, promptText, round)
        } catch (err) {
          if (controller.signal.aborted || (err instanceof DaemonError && err.code !== 'TEAM_DISCUSSION_INCOMPLETE')) throw err
          failures.push(err)
          const reason = redactSecrets(err instanceof Error ? err.message : 'unknown error').slice(0, 300)
          return {
            botId: target.key.botId,
            routing: target.choice.effective,
            revision: target.choice.revision,
            text: `Could not reply: ${reason}`,
            round,
            failed: true,
          }
        }
      }

      const round1Replies = await runWithConcurrencyLimit(
        resolved,
        concurrency,
        (target) => attempt(target, input.text, 1),
        abortActiveTurn,
      )
      // Nobody answered: keep the message in the composer so it can be sent again.
      if (round1Replies.every((reply) => reply.failed)) throw failures[0]

      const replies: TeamDiscussionTurn['replies'] = [...round1Replies]

      if (rounds === 2 && reservedChars < totalCharBudget) {
        const round2Replies = await runWithConcurrencyLimit(
          resolved,
          concurrency,
          (target) => {
            const peerNotes = round1Replies
              .filter((r) => r.botId !== target.key.botId && !r.failed)
              .map((r) => `@${r.botId}: ${r.text.slice(0, 240)}`)
              .join(' | ')
            const rebuttalPrompt = `Rebuttal round for: ${input.text.slice(0, 600)} [Peers: ${peerNotes.slice(0, 1200)}]`
            return attempt(target, rebuttalPrompt, 2)
          },
          abortActiveTurn,
        )
        replies.push(...round2Replies)
      }

      return this.db.transaction(() => {
        assertNotAborted()
        for (const { key, choice } of resolved) if (choice.supported) this.routing.revalidate(key, choice)
        if (generation !== this.runtime.getGeneration() || (mock && !this.runtime.getOfflineDiscussionRuntime())) {
          throw new DaemonError('TEAM_ROUTING_CHANGED', 'The runtime changed before saving discussion', { statusCode: 409 })
        }
        const id = randomUUID()
        const createdAt = new Date().toISOString()
        const row = this.db.sqlite.prepare(`
          INSERT INTO team_discussion_turns(id, team_id, operation_id, prompt, replies_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?) RETURNING seq
        `).get(id, team.id, input.operationId, input.text, JSON.stringify(replies), createdAt) as { seq: number }
        return { id, seq: row.seq, text: input.text, replies, createdAt }
      })
    } finally {
      clearTimeout(timer)
      this.activeTurns.delete(team.id)
    }
  }
}
