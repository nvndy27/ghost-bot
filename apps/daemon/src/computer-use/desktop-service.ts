import { randomUUID } from 'node:crypto'
import { DesktopSession, HelperClient, HelperError, type DesktopHelper, type GrantLevel, type PictureModel, type Provider,
  type SessionView, type StepOutcome } from '@ghost-bot/computer-use/desktop'
import type { BotRecord } from '@ghost-bot/shared-types/ipc'
import type { DesktopCommand, DesktopModelRef, DesktopStatus, RevokeApp, StartDesktop } from '@ghost-bot/shared-types/desktop-control'
import type { BotRepository } from '../bots/repository.ts'
import type { DatabaseHandle } from '../db/client.ts'
import { DaemonError, redactSecrets } from '../errors.ts'
import { pictureProvider, runtimeOf } from './desktop-models.ts'

const KEPT_SESSIONS = 100

export interface AppGrant { botId: string; exe: string; provider: Provider; app: string; level: GrantLevel; createdAt: string }
export interface PastStep { app: string; summary: string; outcome: StepOutcome; note: string | null; at: string }
export interface PastSession { id: string; botId: string; task: string; state: string; message: string; startedAt: string; endedAt: string | null; steps: PastStep[] }

export type StartedHelper = DesktopHelper & { close(): Promise<void> }
export interface DesktopControlOptions {
  /** Null: this computer has no helper, so Computer use is off. */
  startHelper: ((mainWindow?: number) => Promise<StartedHelper>) | null
  modelFor: (choice: ModelChoice) => PictureModel
  /** The measured ones; null when any may be tried. */
  models?: DesktopStatus['models']
}

type ModelChoice = Pick<BotRecord, 'runtimeId' | 'modelId'>
export const helperStarter = (command: string, args: string[] = []) => (mainWindow?: number): Promise<StartedHelper> =>
  // The parent is the desktop app, which owns every Ghost Bot window.
  HelperClient.start({ command, args, ownPids: [process.pid, process.ppid], mainWindow })

const chosen = ({ provider, modelId }: DesktopModelRef): ModelChoice => ({ runtimeId: runtimeOf(provider), modelId })

/** One bot at a time uses this computer. Holds the app permissions and the history; the picture loop is DesktopSession. */
export class DesktopControlService {
  private readonly handle: DatabaseHandle
  private readonly bots: BotRepository
  private readonly options: DesktopControlOptions
  private session: DesktopSession | null = null
  private busy = false
  private closing = false
  private finished: Promise<void> = Promise.resolve()
  private helper: StartedHelper | null = null
  private last: SessionView | null = null
  private version = 0
  private readonly watchers = new Set<() => void>()

  constructor(handle: DatabaseHandle, bots: BotRepository, options: DesktopControlOptions) {
    this.handle = handle
    this.bots = bots
    this.options = options
  }

  /** After a crash nobody knows whether the last step ran, so it is never run again. */
  reconcileOnStartup(): void {
    this.handle.sqlite.prepare("UPDATE desktop_steps SET outcome = 'uncertain', note = 'Ghost Bot closed while this ran.' WHERE outcome = 'started'").run()
    this.handle.sqlite.prepare("UPDATE desktop_sessions SET state = 'interrupted', message = 'Ghost Bot closed.', ended_at = ? WHERE state = 'running'")
      .run(new Date().toISOString())
  }

  get available(): boolean { return this.options.startHelper !== null }

  status(): DesktopStatus {
    return { available: this.available, models: this.options.models ?? null, bots: !this.available ? [] : this.bots.listBots().bots.map(bot => {
      const about = { botId: bot.id, provider: pictureProvider(bot.runtimeId), modelId: bot.modelId }
      try { return { ...about, provider: this.options.modelFor(bot).provider, problem: null } }
      catch (error) { return { ...about, problem: error instanceof DaemonError ? error.message : 'This model cannot be used.' } }
    }) }
  }

  async start(input: StartDesktop): Promise<SessionView> {
    const { startHelper } = this.options
    if (!startHelper) throw new DaemonError('DESKTOP_CONTROL_OFF', 'Computer use is not available on this computer.', { statusCode: 501 })
    if (this.busy || this.closing) throw new DaemonError('DESKTOP_BUSY', 'Another bot is using this computer. Stop it first.', { statusCode: 409 })
    const bot = this.bot(input.botId)
    const model = this.modelFor(input.model ? chosen(input.model) : bot, bot)
    this.busy = true
    let helper: StartedHelper | null = null
    try {
      helper = await startHelper(input.mainWindow)
      // Ghost Bot closed, or the bot was deleted, while it started.
      if (this.closing) throw new DaemonError('DESKTOP_CONTROL_OFF', 'Ghost Bot is closing.', { statusCode: 503 })
      this.bot(bot.id)
      return this.open(bot, input.task, model, helper)
    } catch (error) {
      await helper?.close()
      this.busy = false
      throw error instanceof HelperError ? new DaemonError('DESKTOP_CONTROL_OFF', error.message, { statusCode: 503 }) : error
    }
  }

  private open(bot: BotRecord, task: string, model: PictureModel, helper: StartedHelper): SessionView {
    const { sqlite } = this.handle
    const sessionId = randomUUID()
    sqlite.prepare("INSERT INTO desktop_sessions (id, bot_id, task, state, started_at) VALUES (?, ?, ?, 'running', ?)")
      .run(sessionId, bot.id, task.slice(0, 500), new Date().toISOString())
    sqlite.prepare("DELETE FROM desktop_sessions WHERE state <> 'running' AND id NOT IN (SELECT id FROM desktop_sessions ORDER BY started_at DESC, rowid DESC LIMIT ?)")
      .run(KEPT_SESSIONS)
    let position = 0
    const session = new DesktopSession({
      id: sessionId, botId: bot.id, task, helper, model,
      // Auto and Full access skip the question for harmless steps only; the risky ones always ask.
      askLevel: bot.permission === 'auto' || bot.permission === 'full-access' ? 'risky' : 'every',
      grants: {
        find: key => (sqlite.prepare('SELECT level FROM desktop_app_grants WHERE bot_id = ? AND exe = ? AND provider = ?')
          .get(key.botId, key.exe, key.provider) as { level: GrantLevel } | undefined)?.level ?? null,
        save: (key, app, granted) => {
          sqlite.prepare(`INSERT INTO desktop_app_grants (bot_id, exe, provider, app, level, created_at) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT (bot_id, exe, provider) DO UPDATE SET app = excluded.app, level = excluded.level, created_at = excluded.created_at`)
            .run(key.botId, key.exe, key.provider, app, granted, new Date().toISOString())
        },
      },
      steps: {
        start: (summary, app) => {
          const stepId = randomUUID()
          sqlite.prepare("INSERT INTO desktop_steps (id, session_id, position, app, summary, outcome, at) VALUES (?, ?, ?, ?, ?, 'started', ?)")
            .run(stepId, sessionId, position++, app, summary, new Date().toISOString())
          return stepId
        },
        finish: (stepId, outcome, note) => { sqlite.prepare('UPDATE desktop_steps SET outcome = ?, note = ? WHERE id = ?').run(outcome, note ?? null, stepId) },
      },
      onChange: view => this.publish(view),
    })
    this.session = session
    this.helper = helper
    this.finished = (async () => {
      try {
        await session.run()
        const { phase, message } = session.view()
        sqlite.prepare('UPDATE desktop_sessions SET state = ?, message = ?, ended_at = ? WHERE id = ?')
          .run(phase, message.slice(0, 500), new Date().toISOString(), sessionId)
      } catch (error) {
        console.error('Computer use could not save how a task ended:', redactSecrets(error instanceof Error ? error.message : 'unknown'))
      } finally {
        await helper.close().catch(() => {})
        this.session = null
        this.helper = null
        this.busy = false
        this.wake()
      }
    })()
    this.publish(session.view())
    return session.view()
  }

  /** Which model, and whose task: a read-only bot may look and point, with any model. */
  private modelFor(choice: ModelChoice, worker: BotRecord): PictureModel {
    const model = this.options.modelFor(choice)
    return worker.permission === 'read-only' ? { ...model, most: 'look' } : model
  }

  private bot(botId: string): BotRecord {
    const bot = this.bots.getBot(botId)
    if (!bot) throw new DaemonError('BOT_NOT_FOUND', 'That bot no longer exists.', { statusCode: 404 })
    return bot
  }

  /** Returns false for a card that is gone already, or that came up less than half a second ago. */
  command(input: DesktopCommand): boolean {
    const session = this.session
    if (!session || session.id !== input.sessionId || session.over) throw new DaemonError('DESKTOP_SESSION_OVER', 'That task has ended.', { statusCode: 409 })
    switch (input.command) {
      case 'pause': session.pause(); return true
      case 'resume': session.resume(); return true
      case 'stop': session.stop(); return true
      case 'next': session.next(); return true
      case 'take-over': session.takeOver(); return true
      case 'tell': session.tell(input.text); return true
      case 'app': return session.decideApp(input.requestId, input.decision, input.level, input.everyApp)
      case 'step': return session.decide(input.requestId, input.decision)
      case 'model': session.useModel(this.modelFor(chosen(input.model), this.bot(session.view().botId))); return true
    }
  }

  private publish(view: SessionView): void { this.last = view; this.version += 1; this.wake() }
  private wake(): void { for (const watcher of [...this.watchers]) watcher() }

  /** Answers at once when something changed after `after`, otherwise when it does, or after `waitMs`. */
  async watch(after: number, waitMs: number, signal?: AbortSignal): Promise<{ version: number; session: SessionView | null }> {
    if (after === this.version && !this.closing && !signal?.aborted) {
      await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); this.watchers.delete(done); signal?.removeEventListener('abort', done); resolve() }
        const timer = setTimeout(done, waitMs)
        this.watchers.add(done)
        signal?.addEventListener('abort', done, { once: true })
      })
    }
    return { version: this.version, session: this.last }
  }

  listGrants(): AppGrant[] {
    return this.handle.sqlite.prepare(`SELECT bot_id AS botId, exe, provider, app, level, created_at AS createdAt FROM desktop_app_grants ORDER BY app, bot_id`)
      .all() as unknown as AppGrant[]
  }

  /** A bot that is working loses the app at once, together with anything allowed only for this task. */
  revokeGrant({ botId, exe, provider: receiver }: RevokeApp): boolean {
    if (this.session?.view().botId === botId) this.session.stop('You took back a permission.')
    return Number(this.handle.sqlite.prepare('DELETE FROM desktop_app_grants WHERE bot_id = ? AND exe = ? AND provider = ?').run(botId, exe, receiver).changes) > 0
  }

  history(botId: string, limit = 20): PastSession[] {
    const { sqlite } = this.handle
    const steps = sqlite.prepare('SELECT app, summary, outcome, note, at FROM desktop_steps WHERE session_id = ? ORDER BY position')
    return (sqlite.prepare(`SELECT id, bot_id AS botId, task, state, message, started_at AS startedAt, ended_at AS endedAt FROM desktop_sessions
      WHERE bot_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?`).all(botId, limit) as unknown as Omit<PastSession, 'steps'>[])
      .map(session => ({ ...session, steps: steps.all(session.id) as unknown as PastStep[] }))
  }

  /** For a bot that is deleted, or whose permission changed while it works. */
  async stopFor(botId: string, why: string): Promise<void> {
    if (this.session?.view().botId !== botId) return
    this.session.stop(why)
    await this.end()
  }

  /** A deleted bot keeps its row, so what belongs to it here goes by hand. */
  forget(botId: string): void {
    this.handle.sqlite.prepare('DELETE FROM desktop_app_grants WHERE bot_id = ?').run(botId)
    this.handle.sqlite.prepare("DELETE FROM desktop_sessions WHERE bot_id = ? AND state <> 'running'").run(botId)
    if (this.last?.botId === botId && !this.session) { this.last = null; this.version += 1; this.wake() }
  }

  /** A step that is running gets a moment to say whether it ran; then the helper goes, which lets go of every key. */
  private async end(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([this.finished, new Promise(resolve => { timer = setTimeout(resolve, 2000) })])
    clearTimeout(timer)
    await this.helper?.close()
    await this.finished
  }

  async shutdown(): Promise<void> {
    this.closing = true
    this.session?.stop('Ghost Bot closed.')
    this.wake()
    await this.end()
  }
}
