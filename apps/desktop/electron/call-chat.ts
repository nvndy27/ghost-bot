import { randomUUID } from 'node:crypto'
import { ON_THIS_COMPUTER, type CallAnswer } from '@ghost-bot/shared-types/call'
import { BotsListResponseSchema, CallNoteResponseSchema, CancelRunResponseSchema, RunEventsResponseSchema, RunRecordSchema, SessionRecordSchema, SessionsListResponseSchema, StartRunResponseSchema, SteerRunResponseSchema } from '@ghost-bot/shared-types/ipc'
import type { z } from 'zod'

type Query = <T>(path: string, schema: z.ZodType<T>, options?: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number }) => Promise<T>
export interface CallChatOptions {
  query: Query
  tell: (answer: CallAnswer) => void
  /** Something was said and is in this chat now. */
  said: (at: { botId: string; sessionId: string; runId: string | null }) => void
  canUseComputer: (botId: string) => Promise<boolean>
  useComputer: (botId: string, task: string) => Promise<void>
  pollMs?: number
}
const OVER = ['completed', 'failed', 'cancelled', 'interrupted']
const CHATS = ['codex', 'claude-plan', 'antigravity-acp', 'claude-api', 'gemini-api']

/** Keeps the line that hands a task over to the computer out of what is read aloud. */
export class AnswerReader {
  /** A line that may still become that one. */
  private line: string | null = ''
  private work: string | null = null

  push(text: string): string {
    let out = ''
    for (const char of text) {
      if (this.work !== null) { this.work += char; continue }
      if (this.line === null) { out += char; if (char === '\n') this.line = ''; continue }
      this.line += char
      const start = this.line.replace(/^[\s*]+/, '').toLowerCase(), mark = ON_THIS_COMPUTER.toLowerCase()
      if (start === mark) { this.work = ''; this.line = null }
      else if (!mark.startsWith(start)) { out += this.line; this.line = char === '\n' ? '' : null }
    }
    return out
  }
  end(): { rest: string; task: string | null } {
    return { rest: this.line ?? '', task: this.work?.replace(/^[\s*]+/, '').trim().slice(0, 4000) || null }
  }
}

interface Follow { ask: number; runId: string; botId: string; sessionId: string; seq: number; reader: AnswerReader; stopped: boolean; over: Promise<void> }

/** What is said in a call goes through the bot's ordinary chat, and the answer comes back while it is written. */
export class CallChat {
  private readonly options: CallChatOptions
  private now: Follow | null = null
  private line: Promise<unknown> = Promise.resolve()
  private closed = false
  /** What is said in one call is one row in the chat later. */
  private readonly call = randomUUID()
  /** The chats that have words of this call. */
  private readonly chats = new Map<string, string>()

  constructor(options: CallChatOptions) { this.options = options }

  ask(input: { ask: number; botId: string; text: string }): Promise<void> {
    const work = this.line.then(() => this.send(input)).catch((error: unknown) => {
      this.options.tell({ ask: input.ask, kind: 'failed', message: error instanceof Error ? error.message : 'Ghost Bot is not answering.' })
    })
    this.line = work
    return work
  }

  /** Someone said stop. */
  async stop(): Promise<void> {
    await this.line
    if (this.now) await this.cancel(this.now)
  }

  /** Said to the task on the screen, which answers there. */
  note(botId: string, text: string): Promise<void> {
    const work = this.line.then(async () => { await this.keep((await this.session(botId)).id, botId, { text }) }).catch(() => {})
    this.line = work
    return work
  }

  /** The call is over: the answer goes on in the chat without a voice. */
  close(ms: number): void {
    this.closed = true
    const length = Math.round(ms)
    if (length > 0) void this.line.then(() => Promise.all([...this.chats].map(([sessionId, botId]) => this.keep(sessionId, botId, { ms: length })))).catch(() => {})
  }

  private async keep(sessionId: string, botId: string, what: { text: string } | { ms: number }): Promise<void> {
    const { kept } = await this.options.query(`/sessions/${encodeURIComponent(sessionId)}/call`, CallNoteResponseSchema, { method: 'POST', body: { call: this.call, ...what } })
    if (!kept) return
    this.chats.set(sessionId, botId)
    this.options.said({ botId, sessionId, runId: null })
  }

  private async cancel(follow: Follow): Promise<void> {
    follow.stopped = true
    await this.options.query(`/runs/${encodeURIComponent(follow.runId)}/cancel`, CancelRunResponseSchema, { method: 'POST', body: {} }).catch(() => {})
    await follow.over
  }

  private async steer(runId: string, text: string): Promise<boolean> {
    return this.options.query(`/runs/${encodeURIComponent(runId)}/steer`, SteerRunResponseSchema, { method: 'POST', body: { text }, timeoutMs: 15_000 }).then(({ accepted }) => accepted, () => false)
  }

  private async send({ ask, botId, text }: { ask: number; botId: string; text: string }): Promise<void> {
    if (this.closed) return
    const { query, said } = this.options
    const current = this.now
    if (current) {
      // The words join the work where the model can take them; otherwise that work ends for them.
      if (current.botId === botId && await this.steer(current.runId, text) && this.now === current) {
        current.ask = ask
        current.reader = new AnswerReader()
        said({ botId, sessionId: current.sessionId, runId: current.runId })
        return
      }
      if (this.now) await this.cancel(this.now)
    }
    const session = await this.session(botId)
    if (session.activeRunId) {
      // Begun by typing.
      if (!await this.steer(session.activeRunId, text)) throw new Error('The bot is still working on the last message in the chat.')
      this.follow({ ask, botId, sessionId: session.id, runId: session.activeRunId, seq: await this.lastSeq(session.activeRunId) })
      return
    }
    const computer = await this.options.canUseComputer(botId).catch(() => false)
    const { run } = await query('/runs', StartRunResponseSchema, { method: 'POST', body: { sessionId: session.id, idempotencyKey: randomUUID(), text, spoken: { computer, call: this.call } }, timeoutMs: 60_000 })
    this.chats.set(session.id, botId)
    this.follow({ ask, botId, sessionId: session.id, runId: run.id, seq: 0 })
  }

  /** The conversation that is open for this bot, unless its model cannot go on with it. */
  private async session(botId: string): Promise<{ id: string; activeRunId?: string | null }> {
    const { query } = this.options
    const [{ sessions, activeSessionId }, { bots }] = await Promise.all([
      query(`/sessions?agentId=${encodeURIComponent(botId)}`, SessionsListResponseSchema), query('/bots', BotsListResponseSchema)])
    const open = sessions.find(session => session.id === activeSessionId)
    const runtime = bots.find(bot => bot.id === botId)?.runtimeId
    if (!runtime) throw new Error('This bot is not there any more.')
    if (open && (open.runtimeId === runtime || (CHATS.includes(open.runtimeId) && CHATS.includes(runtime)))) return open
    return query('/sessions', SessionRecordSchema, { method: 'POST', body: { agentId: botId, title: 'New conversation', reuseEmpty: true } })
  }

  private events(runId: string, afterSeq: number) {
    return this.options.query(`/runs/${encodeURIComponent(runId)}/events?afterSeq=${afterSeq}&limit=200`, RunEventsResponseSchema)
  }
  private async lastSeq(runId: string): Promise<number> {
    for (let seq = 0; ;) {
      const page = await this.events(runId, seq)
      if (page.events.length) seq = page.lastSeq
      if (!page.hasMore) return seq
    }
  }

  private follow(at: Omit<Follow, 'reader' | 'stopped' | 'over'>): void {
    const follow: Follow = { ...at, reader: new AnswerReader(), stopped: false, over: Promise.resolve() }
    this.now = follow
    this.options.said({ botId: at.botId, sessionId: at.sessionId, runId: at.runId })
    follow.over = this.read(follow).finally(() => { if (this.now === follow) this.now = null })
  }

  private async read(follow: Follow): Promise<void> {
    const { query, tell, useComputer, pollMs = 120 } = this.options
    let silent = 0, problem = ''
    for (;;) {
      if (this.closed) return
      try {
        // Read before the events: what was written before the end is then never missed.
        const run = await query(`/runs/${encodeURIComponent(follow.runId)}`, RunRecordSchema)
        const page = await this.events(follow.runId, follow.seq)
        silent = 0
        for (const { seq, type, payload } of page.events) {
          follow.seq = seq
          if (type === 'message.delta' && typeof payload.delta === 'string') {
            const text = follow.reader.push(payload.delta)
            if (text) tell({ ask: follow.ask, kind: 'delta', text })
          } else if (type === 'approval.requested' && !payload.blockedInReadOnly) {
            tell({ ask: follow.ask, kind: 'approval', title: typeof payload.title === 'string' ? payload.title.slice(0, 300) : 'Approval required' })
          } else if (type.startsWith('approval.')) tell({ ask: follow.ask, kind: 'approval', title: null })
        }
        if (page.hasMore) continue
        if (OVER.includes(run.status)) {
          if (run.status === 'failed') problem = 'The answer could not be finished.'
          break
        }
      } catch {
        // The daemon may start again; the chat shows it as well.
        if ((silent += 1) > 40) { problem = 'Ghost Bot is not answering.'; break }
      }
      await new Promise(resolve => setTimeout(resolve, silent ? 500 : pollMs))
    }
    const { rest, task } = follow.reader.end()
    if (rest) tell({ ask: follow.ask, kind: 'delta', text: rest })
    if (task && !follow.stopped && !problem) {
      try {
        await useComputer(follow.botId, task)
        tell({ ask: follow.ask, kind: 'computer', task })
      } catch (error) { problem = error instanceof Error ? error.message : 'Computer use could not start.' }
    }
    tell(problem && !follow.stopped ? { ask: follow.ask, kind: 'failed', message: problem } : { ask: follow.ask, kind: 'done' })
  }
}
