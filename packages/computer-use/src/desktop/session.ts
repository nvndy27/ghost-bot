import { randomUUID } from 'node:crypto'
import { describe, isAct, parseCommand, type Act, type Command } from './command.ts'
import { HelperError, ModelError, type AppWindow, type Box, type DesktopHelper, type GrantLevel, type GrantStore, type HelperEvent,
  type Picture, type PictureChat, type PictureModel, type Provider, type StepLog, type StepOutcome } from './contracts.ts'
import { buildPrompt } from './prompt.ts'
import { assess, type AskLevel, type ElementInfo } from './risk.ts'

export const LIMITS = {
  totalMs: 30 * 60_000,
  /** The bot goes on by itself once the mouse has been still this long. */
  quietMs: 1000,
  /** Someone in the middle of typing must not approve by accident. */
  approveAfterMs: 500,
  /** After the person pressed the place the bot showed, the app gets time to react. */
  settleMs: 700,
  steps: 300,
  badReplies: 3,
  /** Pictures stay in the model's conversation, so a long task starts a new one with the steps so far. */
  picturesPerChat: 40,
}
export type Limits = typeof LIMITS

export type Phase =
  | 'working'
  /** The mouse moved: the bot waits and goes on by itself. */
  | 'held'
  /** The person clicked or typed elsewhere, or pressed Pause: only Continue or a message goes on. */
  | 'paused'
  | 'app' | 'approval' | 'question' | 'guide'
  /** The model cannot go on; another one can. */
  | 'blocked'
  | 'done' | 'stopped' | 'failed'
const ENDED: Phase[] = ['done', 'stopped', 'failed']

export interface AppRequest { id: string; app: string; exe: string; provider: Provider }
export interface ApprovalRequest {
  id: string; app: string; summary: string; reason: string
  /** The text about to be typed, for the card only. It is never written to the log. */
  text?: string
  /** False for passwords, codes and card numbers: then only "I will do it" and Deny exist. */
  allow: boolean
}
/** Where to press, on the screen. */
export interface Guide extends Box { text: string }
export interface StepView { id: string; summary: string; app: string; outcome: StepOutcome; note?: string; at: string }

export interface SessionView {
  id: string; botId: string; task: string; phase: Phase; startedAt: string
  model: { provider: Provider; modelId: string; label: string; most: GrantLevel }
  app: string | null
  /** The window the bot works in and the bot's own pointer, where they were on the screen at the last picture. */
  window: Box | null; pointer: { x: number; y: number } | null
  /** The bot's last short words, or why it ended. Plain text, never markup. */
  message: string
  appRequest: AppRequest | null; approval: ApprovalRequest | null; question: string | null; guide: Guide | null
  steps: StepView[]
}

export interface SessionOptions {
  id?: string
  botId: string
  task: string
  helper: DesktopHelper
  model: PictureModel
  grants: GrantStore
  steps: StepLog
  askLevel?: AskLevel
  limits?: Partial<Limits>
  onChange?: (view: SessionView) => void
}

export type AppDecision = 'not-now' | 'once' | 'always'
export type StepDecision = 'allow-once' | 'deny' | 'self'

class Ended extends Error {}

const onScreen = ({ screen, width, height }: Picture, at: { x: number; y: number }) =>
  ({ x: screen.x + at.x * screen.width / width, y: screen.y + at.y * screen.height / height })

/** One task on this computer, from the first picture to Done or Stop. Only one may run at a time; the daemon sees to that. */
export class DesktopSession {
  readonly id: string
  private readonly options: SessionOptions
  private readonly limits: Limits
  private readonly helper: DesktopHelper
  private model: PictureModel
  private chat: PictureChat | null = null
  private chatPictures = 0
  private phase: Phase = 'working'
  private message = ''
  private window: AppWindow | null = null
  private readonly startedAt = new Date().toISOString()
  private place: Box | null = null
  private pointer: { x: number; y: number } | null = null
  private readonly onceGrants = new Map<string, GrantLevel>()
  private readonly refusedApps = new Set<string>()
  private askAgainFor: string | null = null
  private messages: string[] = []
  private feedback = ''
  private epoch = 0
  /** Counts the person's own clicks, keys and Pause: a step decided before one is dropped, and the bot looks again.
   *  Moving the mouse only delays a step; the helper still checks that its place looks the same. */
  private interruptions = 0
  private mustResume = true
  private paused = false
  private quietTimer: ReturnType<typeof setTimeout> | undefined
  private wake: () => void = () => {}
  private appRequest: AppRequest | null = null
  private approval: ApprovalRequest | null = null
  private question: string | null = null
  private guide: Guide | null = null
  private cardShownAt = 0
  private answer: ((value: unknown) => void) | null = null
  private readonly steps: StepView[] = []
  private readonly abort = new AbortController()
  private readonly ended: Promise<never>
  private end: (reason: Ended) => void = () => {}
  private readonly totalTimer: ReturnType<typeof setTimeout>
  private readonly unsubscribe: () => void
  private running: Promise<void> | null = null

  constructor(options: SessionOptions) {
    this.options = options
    this.id = options.id ?? randomUUID()
    this.helper = options.helper
    this.model = options.model
    this.limits = { ...LIMITS, ...options.limits }
    this.ended = new Promise<never>((_resolve, reject) => { this.end = reject })
    this.ended.catch(() => {})
    this.totalTimer = setTimeout(() => this.finish('stopped', `Stopped after ${Math.round(this.limits.totalMs / 60_000)} minutes.`), this.limits.totalMs)
    this.totalTimer.unref?.()
    this.unsubscribe = this.helper.onEvent(event => this.onHelper(event))
  }

  /** Resolves when the task ends, however it ends. */
  run(): Promise<void> {
    this.running ??= this.loop().catch(error => {
      if (error instanceof Ended) return
      this.finish('failed', this.explain(error))
    }).finally(() => this.chat?.close().catch(() => {}))
    return this.running
  }

  view(): SessionView {
    const { provider, modelId, label, most = 'act' } = this.model
    return { id: this.id, botId: this.options.botId, task: this.options.task, phase: this.phase, startedAt: this.startedAt, model: { provider, modelId, label, most },
      app: this.window?.app ?? null, window: this.place, pointer: this.pointer, message: this.message, appRequest: this.appRequest, approval: this.approval,
      question: this.question, guide: this.guide, steps: this.steps.map(step => ({ ...step })) }
  }

  get over(): boolean { return ENDED.includes(this.phase) }

  // ── What the person does ──────────────────────────────────────────────

  /** A typed or spoken message. It never approves a step: a video or someone nearby can say "yes" too. */
  tell(text: string): void {
    const said = text.trim().slice(0, 4000)
    if (this.over || !said) return
    this.messages.push(said)
    if (this.phase === 'question' || this.phase === 'guide') this.settle('told')
    else if (this.phase === 'paused') this.resume()
  }

  pause(): void {
    if (this.phase !== 'working' && this.phase !== 'held') return
    this.hold()
    void this.helper.hold().catch(() => {})
    this.set('paused')
  }

  /** Until Continue or a message. */
  private hold(): void {
    this.interruptions += 1
    this.mustResume = true
    this.paused = true
    clearTimeout(this.quietTimer)
  }

  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.set('working')
    this.wake()
  }

  stop(why = 'Stopped.'): void { this.finish('stopped', why) }

  decideApp(id: string, decision: AppDecision, level: GrantLevel): boolean {
    if (this.appRequest?.id !== id || !this.cardReady(decision !== 'not-now')) return false
    this.settle({ decision, level })
    return true
  }

  decide(id: string, decision: StepDecision): boolean {
    if (this.approval?.id !== id || (decision === 'allow-once' && !this.approval.allow) || !this.cardReady(decision === 'allow-once')) return false
    this.settle(decision)
    return true
  }

  /** "Next" while the bot shows a place. */
  next(): void { if (this.phase === 'guide') this.settle('next') }

  /** "Do it for me": an app that is look-only is asked about again first. */
  takeOver(): void {
    if (this.phase !== 'guide') return
    this.askAgainFor = this.window && this.model.most !== 'look' && this.levelFor(this.window) === 'look' ? this.window.exe : null
    this.settle('take-over')
  }

  /** The steps stay; the new model gets them and a new picture. Its provider needs its own permission for each app. */
  useModel(model: PictureModel): void {
    if (this.over) return
    const old = this.chat
    this.chat = null
    this.model = model
    void old?.close().catch(() => {})
    this.interruptions += 1
    if (this.phase === 'blocked') this.settle('model')
    else this.changed()
  }

  // ── What the helper reports ───────────────────────────────────────────

  private onHelper(event: HelperEvent): void {
    if (this.over) return
    if (event.event === 'stopped') return this.finish('stopped', 'You pressed Esc twice.')
    if (event.event === 'locked') return this.finish('stopped', 'The screen was locked.')
    if (event.event === 'exit') return this.finish('failed', 'The part of Ghost Bot that controls the screen closed.')
    if (event.event !== 'user_input') return
    this.mustResume = true
    if (this.phase === 'guide') {
      if (event.kind === 'press' && !event.own) setTimeout(() => this.next(), this.limits.settleMs).unref?.()
      return
    }
    if (this.phase !== 'working' && this.phase !== 'held') return
    if (event.kind === 'press' && !event.own) return this.pause()
    this.set('held')
    clearTimeout(this.quietTimer)
    this.quietTimer = setTimeout(() => {
      if (this.phase !== 'held') return
      this.set('working')
      this.wake()
    }, this.limits.quietMs)
  }

  // ── The loop ──────────────────────────────────────────────────────────

  private async loop(): Promise<void> {
    for (let turn = 0; turn < this.limits.steps; turn += 1) {
      await this.clear()
      const window = await this.allowedWindow()
      if (!window) return this.finish('done', this.message || 'There is no app here the bot may use.')
      await this.clear()
      const seen = this.interruptions
      const picture = await this.guard(this.helper.capture(window.hwnd))
      this.see(picture)
      const command = await this.nextCommand(window, picture)
      if (!command) continue
      if (command.action === 'say') { this.message = command.text; this.note(command); this.changed(); continue }
      if (command.action === 'done') { this.note(command); return this.finish('done', command.text) }
      if (command.action === 'ask') {
        this.question = command.text
        await this.wait('question')
        this.note(command)
        continue
      }
      if (seen !== this.interruptions) {
        this.feedback = 'Your last command was not run, because the person used the computer. Look at the new picture.'
        continue
      }
      if (command.action === 'look') continue
      if (command.action === 'point') { await this.show(command, picture); continue }
      await this.perform(command, window, picture)
    }
    this.finish('stopped', `Stopped after ${this.limits.steps} steps.`)
  }

  /** The app in front, once the person allowed it for this bot and this provider. */
  private async allowedWindow(): Promise<AppWindow | null> {
    for (;;) {
      const front = await this.guard(this.helper.foreground())
      let window = front && !front.own ? front : this.window
      if (window && this.refusedApps.has(window.exe)) {
        window = this.window
        if (window) await this.guard(this.helper.focus(window.hwnd))
      }
      if (!window) return null
      if (window.elevated) throw new HelperError('elevated', `${window.app} runs as administrator, so Ghost Bot cannot use it.`)
      if (this.askAgainFor !== window.exe && this.levelFor(window)) {
        if (this.window?.hwnd !== window.hwnd) { this.window = window; this.place = null; this.pointer = null; this.changed() }
        return window
      }
      const { exe, app } = window
      const provider = this.model.provider
      this.appRequest = { id: randomUUID(), app, exe, provider }
      const reply = await this.wait('app') as { decision: AppDecision; level: GrantLevel } | 'model'
      this.askAgainFor = null
      // The model changed while the card was open: ask again with the new receiver's name.
      if (reply === 'model' || provider !== this.model.provider) continue
      if (reply.decision === 'not-now') {
        if (!this.levelFor(window)) this.refusedApps.add(exe)
        this.feedback = `The person did not allow ${app}. Go on without it, or finish and say what you could not do.`
        this.message = `${app} was not allowed.`
        continue
      }
      this.onceGrants.set(this.grantKey(exe), reply.level)
      if (reply.decision === 'always') this.options.grants.save({ botId: this.options.botId, exe, provider }, app, reply.level)
    }
  }

  private grantKey(exe: string): string { return `${this.model.provider}\n${exe}` }
  private levelFor(window: AppWindow): GrantLevel | null {
    const level = this.onceGrants.get(this.grantKey(window.exe))
      ?? this.options.grants.find({ botId: this.options.botId, exe: window.exe, provider: this.model.provider })
    return level === 'act' && this.model.most === 'look' ? 'look' : level
  }

  private async nextCommand(window: AppWindow, picture: Picture): Promise<Command | null> {
    const model = this.model
    let correction = ''
    for (let bad = 0; ; ) {
      try {
        if (this.chatPictures >= this.limits.picturesPerChat) {
          await this.chat?.close().catch(() => {})
          this.chat = null
        }
        const first = !this.chat
        if (!this.chat) {
          const opened = await model.open()
          // Stopped, or another model chosen, while this one was starting.
          if (this.over || model !== this.model) { void opened.close().catch(() => {}); await this.guard(Promise.resolve()); return null }
          this.chat = opened
          this.chatPictures = 0
        }
        const messages = this.messages.splice(0)
        const prompt = buildPrompt({ first, task: this.options.task, history: this.steps.slice(-60).map(step => `${step.summary} (${step.outcome})`),
          feedback: correction || this.feedback, messages, app: window.app, level: this.levelFor(window) ?? 'look', coords: model.coords, size: picture })
        this.chatPictures += 1
        const reply = await this.guard(this.chat.ask(prompt, picture.png, this.abort.signal)).catch(error => {
          this.messages.unshift(...messages)
          throw error
        })
        if (model !== this.model) return null
        this.feedback = ''
        const parsed = parseCommand(reply, model.coords, picture)
        if (parsed.ok) return parsed.command
        bad += 1
        correction = parsed.reason
        if (bad >= this.limits.badReplies) throw new ModelError('failed', `${model.label} did not answer with a command Ghost Bot understands.`)
      } catch (error) {
        if (error instanceof Ended || model !== this.model) { await this.guard(Promise.resolve()); return null }
        await this.chat?.close().catch(() => {})
        this.chat = null
        this.message = error instanceof ModelError ? error.message : `${model.label} stopped answering.`
        await this.wait('blocked')
        return null
      }
    }
  }

  private async perform(act: Act, window: AppWindow, picture: Picture): Promise<void> {
    if (this.levelFor(window) !== 'act') {
      this.feedback = 'That was not run: you may only look at this app. Use point to show the person what to press.'
      return
    }
    // The person may have typed in Ghost Bot's own window just now.
    await this.guard(this.helper.focus(window.hwnd))
    const inspect = () => this.guard(this.helper.inspect(window.hwnd, 'x' in act ? { x: act.x, y: act.y } : undefined))
      .catch(error => { if (error instanceof Ended) throw error; return null })
    const element: ElementInfo | null = await inspect()
    const risk = assess(act, element, this.options.askLevel ?? 'every')
    if (risk.level === 'refuse') { this.feedback = `That was not run. ${risk.reason}`; return }
    const seen = this.interruptions
    if (risk.level !== 'free') {
      this.approval = { id: randomUUID(), app: window.app, summary: this.plan(act), reason: risk.reason, allow: risk.level === 'ask',
        ...(act.action === 'type' && risk.level === 'ask' ? { text: act.text } : {}) }
      const decision = await this.wait('approval') as StepDecision
      if (decision === 'self') {
        this.message = 'Your turn. Press Continue when you are done.'
        this.hold()
        this.set('paused')
        this.feedback = 'The person did that step themselves. Look at the new picture.'
        return
      }
      if (decision !== 'allow-once') {
        this.record(window, describe(act), 'refused', 'You said no')
        this.feedback = 'The person said no to that step. Do not try it again. Find another way, or finish.'
        return
      }
      // The button was pressed in Ghost Bot's own window, so the app needs the keyboard back.
      await this.guard(this.helper.focus(window.hwnd))
      if (act.action === 'type' || act.action === 'key') {
        const now = await inspect()
        if (now?.name !== element?.name || now?.role !== element?.role || now?.password) {
          this.feedback = 'That was not run: the cursor is in another place now. Look at the new picture.'
          return
        }
      }
    }
    await this.clear()
    if (seen !== this.interruptions) {
      this.feedback = 'That was not run, because the person used the computer. Look at the new picture.'
      return
    }
    const id = this.options.steps.start(describe(act), window.app)
    const step: StepView = { id, summary: describe(act), app: window.app, outcome: 'started', at: new Date().toISOString() }
    this.steps.push(step)
    if ('x' in act) this.pointer = onScreen(picture, act.action === 'drag' ? { x: act.toX, y: act.toY } : act)
    this.changed()
    const settle = (outcome: Exclude<StepOutcome, 'started'>, note?: string) => {
      Object.assign(step, { outcome, ...(note ? { note } : {}) })
      this.options.steps.finish(id, outcome, note)
      this.options.onChange?.(this.view())
    }
    try {
      // Not raced against Stop: the log must say whether this one ran.
      await this.helper.act(act, picture, this.epoch)
      settle('done')
      this.feedback = `Ran: ${describe(act)}. Check it in the new picture.`
    } catch (error) {
      const code = error instanceof HelperError ? error.code : 'uncertain'
      if (code === 'uncertain') {
        settle('uncertain', 'It is not certain that this ran.')
        return this.finish('failed', 'It is not certain that the last step ran, so Ghost Bot did not repeat it.')
      }
      if (code === 'partial') {
        settle('done', 'Stopped partway')
        this.mustResume = true
        this.feedback = `Only part of this ran: ${describe(act)}. Look at the new picture and do not repeat what is already there.`
        return
      }
      settle('refused', code)
      if (code === 'elevated' || code === 'window_gone' || code === 'failed') throw error
      if (code === 'stale_epoch' || code === 'user_active') this.mustResume = true
      this.feedback = code === 'changed' ? 'That was not run: the screen changed after the picture. Look at the new one.'
        : code === 'wrong_window' || code === 'own_window' ? 'That was not run: another window covers that place.'
          : code === 'bad_request' ? 'That was not run: the command could not be carried out.'
            : 'That was not run, because the person used the computer. Look at the new picture.'
    }
  }

  private async show(command: Extract<Command, { action: 'point' }>, picture: Picture): Promise<void> {
    const { width, height, text } = command
    const { screen } = picture
    this.guide = { ...onScreen(picture, command), width: width * screen.width / picture.width, height: height * screen.height / picture.height, text }
    this.message = text
    const reply = await this.wait('guide')
    this.note(command)
    this.feedback = reply === 'take-over' ? 'The person asks you to do this step yourself.'
      : reply === 'told' ? '' : 'The person acted. Look at the new picture and go to the next step.'
  }

  // ── Small parts ───────────────────────────────────────────────────────

  /** Waits while the person has the mouse, then lets the helper act again. */
  private async clear(): Promise<void> {
    for (;;) {
      await this.guard(Promise.resolve())
      if (this.phase === 'held' || this.phase === 'paused') {
        await this.guard(new Promise<void>(resolve => { this.wake = resolve }))
        continue
      }
      if (!this.mustResume) return
      this.mustResume = false
      this.epoch = await this.guard(this.helper.resume())
    }
  }

  private async wait(phase: 'app' | 'approval' | 'question' | 'guide' | 'blocked'): Promise<unknown> {
    // The mouse may have moved just before the card came up.
    clearTimeout(this.quietTimer)
    this.paused = false
    this.cardShownAt = Date.now()
    this.set(phase)
    try {
      return await this.guard(new Promise<unknown>(resolve => { this.answer = resolve }))
    } finally {
      this.answer = null
      this.appRequest = null; this.approval = null; this.question = null; this.guide = null
      this.mustResume = true
      if (!this.over) this.set('working')
    }
  }
  private settle(value: unknown): void { this.answer?.(value) }
  private cardReady(grants: boolean): boolean { return !grants || Date.now() - this.cardShownAt >= this.limits.approveAfterMs }

  private guard<T>(work: Promise<T>): Promise<T> { return Promise.race([this.ended, work]) }

  /** The outline on the screen follows the window, which the person may have moved. */
  private see({ screen }: Picture): void {
    const old = this.place
    if (old && old.x === screen.x && old.y === screen.y && old.width === screen.width && old.height === screen.height) return
    this.place = screen
    this.changed()
  }

  private plan(act: Act): string {
    const name = 'target' in act && act.target ? ` “${act.target}”` : ''
    return act.action === 'click' ? `${act.double ? 'Double-click' : act.button === 'right' ? 'Right-click' : 'Click'}${name || ' here'}`
      : act.action === 'type' ? `Type${name && ` in${name}`}` : act.action === 'key' ? `Press ${act.keys}`
        : act.action === 'drag' ? `Drag${name}` : 'Scroll'
  }

  private note(command: Command): void {
    if (!isAct(command)) this.record(this.window, describe(command), 'done')
  }
  private record(window: AppWindow | null, summary: string, outcome: Exclude<StepOutcome, 'started'>, note?: string): void {
    const app = window?.app ?? ''
    const id = this.options.steps.start(summary, app)
    this.options.steps.finish(id, outcome, note)
    this.steps.push({ id, summary, app, outcome, at: new Date().toISOString(), ...(note ? { note } : {}) })
    this.changed()
  }

  private explain(error: unknown): string {
    if (error instanceof HelperError) {
      if (error.code === 'window_gone') return `${this.window?.app ?? 'The app'} closed.`
      if (error.message !== error.code) return error.message
    }
    return 'Ghost Bot could not go on with this screen.'
  }

  private finish(phase: 'done' | 'stopped' | 'failed', message: string): void {
    if (this.over) return
    this.phase = phase
    this.message = message
    clearTimeout(this.totalTimer)
    clearTimeout(this.quietTimer)
    this.unsubscribe()
    // First let go of the keys, then everything else.
    void this.helper.halt().catch(() => {})
    this.abort.abort()
    this.onceGrants.clear()
    this.end(new Ended())
    this.options.onChange?.(this.view())
  }

  private set(phase: Phase): void {
    if (this.over || this.phase === phase) return
    this.phase = phase
    this.changed()
  }
  private changed(): void { if (!this.over) this.options.onChange?.(this.view()) }
}
