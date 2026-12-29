import { randomUUID } from 'node:crypto'
import { findApp, isGuarded, isTerminal, type InstalledApp } from './apps.ts'
import { describe, isAct, parseCommand, type Act, type Command } from './command.ts'
import { EVERY_APP, HelperError, ModelError, type AppWindow, type Box, type DesktopHelper, type GrantLevel, type GrantStore, type HelperEvent,
  type Picture, type PictureChat, type PictureModel, type Provider, type StepLog, type StepOutcome } from './contracts.ts'
import { buildPrompt } from './prompt.ts'
import { assess, assessOpen, normalizeKeys, type AskLevel, type ElementInfo, type Risk } from './risk.ts'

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
  /** To take refused words out of a terminal after Stop. */
  tidyMs: 4000,
  /** Pictures stay in the model's conversation, so a long task starts a new one with the steps so far. */
  picturesPerChat: 40,
  /** How long an app may take to show its first window. */
  openMs: 12_000,
  /** Turns in a row without an app the bot may see. */
  blindTurns: 8,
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

/** `guarded`: "All apps" does not include it (a password manager, or Ghost Bot itself), so the card does not offer that. */
export interface AppRequest { id: string; app: string; exe: string; provider: Provider; guarded: boolean }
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
  /** That window is Ghost Bot itself. */
  ghost: boolean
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
  /** False: an app the bot chose for the task is not asked about, except one that guards secrets, Ghost Bot itself and one that was set to look only. */
  askApps?: boolean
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
  /** The app the bot chose to work in: only then is the person asked for it. */
  private wanted: string | null = null
  private installed: InstalledApp[] | null = null
  private readonly numbers = new Map<number, number>()
  private toldWindows = ''
  /** What the bot typed since its last Enter, in the terminal it typed it in. */
  private line: { hwnd: number; text: string; picture?: Picture } | null = null
  /** Words of the bot may still stand in a terminal, but it is not sure where: it takes nothing away there. */
  private loose = false
  /** Stopped from Ghost Bot or by a limit, not by Esc: words that wait for an Enter may still be taken away. */
  private mayTidy = false
  private messages: string[] = []
  /** What the model was told already. */
  private readonly heard: string[] = []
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
    }).then(() => this.tidy()).finally(() => this.chat?.close().catch(() => {}))
    return this.running
  }

  view(): SessionView {
    const { provider, modelId, label, most = 'act' } = this.model
    return { id: this.id, botId: this.options.botId, task: this.options.task, phase: this.phase, startedAt: this.startedAt, model: { provider, modelId, label, most },
      app: this.window?.app ?? null, window: this.place, ghost: this.window?.ghost ?? false, pointer: this.pointer, message: this.message, appRequest: this.appRequest, approval: this.approval,
      question: this.question, guide: this.guide, steps: this.steps.map(step => ({ ...step })) }
  }

  get over(): boolean { return ENDED.includes(this.phase) }

  // ── What the person does ──────────────────────────────────────────────

  /** A typed or spoken message. It never approves a step: a video or someone nearby can say "yes" too. */
  tell(text: string): boolean {
    const said = text.trim().slice(0, 4000)
    if (this.over || !said) return false
    this.messages.push(said)
    if (this.phase === 'question' || this.phase === 'guide') this.settle('told')
    else if (this.phase === 'paused') this.resume()
    return true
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
    this.lose()
    clearTimeout(this.quietTimer)
  }

  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.set('working')
    this.wake()
  }

  stop(why = 'Stopped.'): void { this.finish('stopped', why) }

  /** `everyApp`: the answer is for all apps, not only for this one. */
  decideApp(id: string, decision: AppDecision, level: GrantLevel, everyApp = false): boolean {
    if (this.appRequest?.id !== id || !this.cardReady(decision !== 'not-now')) return false
    this.settle({ decision, level, everyApp: everyApp && !this.appRequest.guarded })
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
    if (event.event === 'stopped') return this.finish('stopped', 'You pressed Esc twice.', false)
    if (event.event === 'locked') return this.finish('stopped', 'The screen was locked.', false)
    if (event.event === 'exit') return this.finish('failed', 'The part of Ghost Bot that controls the screen closed.')
    if (event.event !== 'user_input') return
    this.mustResume = true
    // They may have typed in the terminal while the card was up.
    if (this.phase === 'approval' && event.kind === 'press' && !event.own) this.lose()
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
    let blind = 0
    for (let turn = 0; turn < this.limits.steps; turn += 1) {
      try {
        await this.clear()
        const { window, why } = await this.inFront()
        await this.clear()
        const seen = this.interruptions
        const picture = window && await this.guard(this.helper.capture(window.hwnd))
        if (picture) this.see(picture)
        blind = picture ? 0 : blind + 1
        if (blind > this.limits.blindTurns) return this.finish('failed', this.message || 'There is no app here the bot may use.')
        const command = await this.nextCommand(window && picture ? { window, picture } : why)
        if (!command) continue
        // Decided before the person wrote: above all it may not end the task and lose what they said.
        if (this.messages.length && command.action !== 'say') { this.feedback = 'Your last command was not run, because the person wrote to you.'; continue }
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
        if (command.action === 'open') { await this.open(command.app); continue }
        if (command.action === 'switch') { await this.switchTo(command.window); continue }
        if (command.action === 'look') { if (!window) await this.askForFront(); continue }
        if (!window || !picture) { this.feedback = 'That was not run: you have no picture. Use open, switch or look first.'; continue }
        if (command.action === 'point') { await this.show(command, picture); continue }
        await this.perform(command, window, picture)
      } catch (error) {
        // A window that closes is often what the bot wanted.
        if (!(error instanceof HelperError) || error.code !== 'window_gone') throw error
        this.window = null
        this.feedback = 'That window closed.'
      }
    }
    this.finish('stopped', `Stopped after ${this.limits.steps} steps.`)
  }

  /** The window in front when the bot may see it; otherwise why not, for the model. The person is asked only for an app the bot chose. */
  private async inFront(): Promise<{ window: AppWindow | null; why: string }> {
    for (;;) {
      let window = await this.guard(this.helper.foreground())
      if (!window || window.own) return { window: null, why: 'No app is open.' }
      if (this.refusedApps.has(window.exe) && this.window && !this.refusedApps.has(this.window.exe)) {
        window = this.window
        await this.guard(this.helper.focus(window.hwnd))
      }
      const { exe, app } = window
      if (window.elevated) return { window: null, why: `${JSON.stringify(app)} is in front and runs as administrator, so you cannot use it.` }
      if (this.refusedApps.has(exe)) return { window: null, why: `${JSON.stringify(app)} is in front and the person did not allow it.` }
      if (this.askAgainFor !== exe && this.levelFor(window)) {
        if (this.wanted === exe) this.wanted = null
        if (this.window?.hwnd !== window.hwnd) { this.window = window; this.place = null; this.pointer = null; this.changed() }
        return { window, why: '' }
      }
      if (this.askAgainFor !== exe && this.wanted !== exe) {
        return { window: null, why: `${JSON.stringify(app)} is in front and you may not see it yet. If the task needs it, reply with look, and the person is asked. If it needs another app, use switch or open.` }
      }
      await this.askFor(window)
    }
  }

  private async askForFront(): Promise<void> {
    const front = await this.guard(this.helper.foreground())
    if (!front || front.own || front.elevated || this.refusedApps.has(front.exe)) { this.feedback = 'That app cannot be used. Use another one, or finish.'; return }
    this.wanted = front.exe
  }

  private async askFor({ exe, app, ghost }: AppWindow): Promise<void> {
    const provider = this.model.provider
    if (this.options.askApps === false && !isGuarded(exe) && !ghost && this.askAgainFor !== exe) {
      this.onceGrants.set(this.grantKey(exe), 'act')
      this.wanted = null
      return
    }
    this.appRequest = { id: randomUUID(), app, exe, provider, guarded: isGuarded(exe) || ghost === true }
    const reply = await this.wait('app') as { decision: AppDecision; level: GrantLevel; everyApp: boolean } | 'model'
    this.askAgainFor = null
    // The model changed while the card was open: ask again with the new receiver's name.
    if (reply === 'model' || provider !== this.model.provider) { this.wanted = exe; return }
    this.wanted = null
    if (reply.decision === 'not-now') {
      if (!this.allowed(exe, ghost)) this.refusedApps.add(exe)
      this.feedback = `The person did not allow ${app}. Go on without it, or finish and say what you could not do.`
      this.message = `${app} was not allowed.`
      return
    }
    // This app's own answer comes first, so it has to change as well.
    for (const each of reply.everyApp ? [EVERY_APP, exe] : [exe]) this.onceGrants.set(this.grantKey(each), reply.level)
    if (reply.decision !== 'always') return
    const key = { botId: this.options.botId, provider }
    if (reply.everyApp) {
      this.options.grants.save({ ...key, exe: EVERY_APP }, 'All apps', reply.level)
      if (!this.options.grants.find({ ...key, exe })) return
    }
    this.options.grants.save({ ...key, exe }, app, reply.level)
  }

  // ── Going to another app ──────────────────────────────────────────────

  private async open(name: string): Promise<void> {
    if (this.model.most === 'look') { this.feedback = 'That was not run: you may only look. Ask the person to open it.'; return }
    this.installed ??= await this.guard(this.helper.apps())
    const app = findApp(name, this.installed)
    if (!app) {
      const names = this.installed.map(each => each.name).slice(0, 150)
      this.feedback = `Not opened: no single app is called ${JSON.stringify(name)}. Use one of these names: ${names.map(each => JSON.stringify(each)).join(', ')}.`
      return
    }
    const seen = this.interruptions
    if (!await this.agreed(app.name, `Open ${app.name}`, `Opened ${app.name}`, assessOpen(app.name, this.options.askLevel ?? 'every'))) return
    await this.clear()
    if (seen !== this.interruptions) { this.feedback = 'That was not run, because the person used the computer.'; return }
    const before = new Set((await this.guard(this.helper.windows())).map(window => window.hwnd))
    const front = (await this.guard(this.helper.foreground()))?.hwnd
    this.message = `Opening ${app.name}`
    this.changed()
    try { await this.guard(this.helper.open(app.id, this.epoch)) } catch (error) {
      if (!(error instanceof HelperError)) throw error
      if (error.code === 'stale_epoch' || error.code === 'user_active') this.mustResume = true
      this.message = ''
      this.record(null, `Opened ${app.name}`, 'refused', error.message === error.code ? undefined : error.message)
      this.feedback = `${app.name} did not open.`
      return
    }
    const window = await this.newWindow(before, front)
    this.message = ''
    this.record(window, `Opened ${app.name}`, 'done')
    if (!window) { this.feedback = `${app.name} was opened, but no window came up yet.`; return }
    this.wanted = window.exe
    this.refusedApps.delete(window.exe)
    this.line = isTerminal(window.exe) && !before.has(window.hwnd) ? { hwnd: window.hwnd, text: '' } : null
    this.feedback = `${app.name} is open and in front.`
  }

  /** The window an app shows after it was opened: a new one, or an old one that Windows brought to the front. */
  private async newWindow(before: Set<number>, front: number | undefined): Promise<AppWindow | null> {
    for (const end = Date.now() + this.limits.openMs; Date.now() < end;) {
      const fresh = (await this.guard(this.helper.windows())).find(window => !before.has(window.hwnd) && !window.own)
      if (fresh) return await this.bring(fresh.hwnd) ? fresh : null
      const now = await this.guard(this.helper.foreground())
      if (now && !now.own && now.hwnd !== front) return now
      await this.guard(new Promise(resolve => setTimeout(resolve, 100)))
    }
    return null
  }

  private async switchTo(number: number): Promise<void> {
    const window = (await this.guard(this.helper.windows())).find(each => this.numbers.get(each.hwnd) === number)
    if (!window || window.elevated) { this.feedback = 'That window cannot be used, or it closed.'; return }
    if (this.refusedApps.has(window.exe)) { this.feedback = `The person did not allow ${window.app}.`; return }
    const seen = this.interruptions
    await this.clear()
    if (seen !== this.interruptions || !await this.bring(window.hwnd)) { this.feedback = `${window.app} did not come to the front.`; return }
    this.wanted = window.exe
    this.record(window, `Went to ${window.app}`, 'done')
    this.feedback = `${window.app} is in front.`
  }

  private async bring(hwnd: number): Promise<boolean> {
    try { await this.guard(this.helper.focus(hwnd)); return true } catch (error) {
      if (error instanceof HelperError) return false
      throw error
    }
  }

  /** Titles can hold private words, so only those of allowed apps go to the model. */
  private async openWindows(): Promise<string> {
    return (await this.guard(this.helper.windows())).filter(window => !window.own && !window.elevated && !this.refusedApps.has(window.exe)).slice(0, 30).map(window => {
      const number = this.numbers.get(window.hwnd) ?? this.numbers.size + 1
      this.numbers.set(window.hwnd, number)
      return { number, line: `${number}: ${window.app}${this.levelFor(window) ? ` ${JSON.stringify(window.title.slice(0, 80))}` : ''}` }
    }).sort((a, b) => a.number - b.number).map(each => each.line).join('\n')
  }

  private grantKey(exe: string): string { return `${this.model.provider}\n${exe}` }
  private levelFor(window: AppWindow): GrantLevel | null { return this.allowed(window.exe, window.ghost) }
  /** What was said about this app itself comes before "All apps". */
  private allowed(exe: string, ghost = false): GrantLevel | null {
    const said = (key: string) => this.onceGrants.get(this.grantKey(key)) ?? this.options.grants.find({ botId: this.options.botId, exe: key, provider: this.model.provider })
    const level = said(exe) ?? (ghost || isGuarded(exe) ? null : said(EVERY_APP))
    return level === 'act' && this.model.most === 'look' ? 'look' : level
  }

  private async nextCommand(view: { window: AppWindow; picture: Picture } | string): Promise<Command | null> {
    const model = this.model
    const picture = typeof view === 'string' ? null : view.picture
    const windows = await this.openWindows()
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
        // A new chat knows nothing of what was said in the one before.
        const known = first ? [...this.heard, ...messages] : messages
        const prompt = buildPrompt({ first, task: this.options.task, history: this.steps.slice(-60).map(step => `${step.summary} (${step.outcome})`),
          feedback: correction || this.feedback, messages: known,
          windows: first || windows !== this.toldWindows ? windows || 'none' : '',
          view: typeof view === 'string' ? view : { app: view.window.app, level: this.levelFor(view.window) ?? 'look', coords: model.coords, size: view.picture } })
        this.chatPictures += 1
        const reply = await this.guard(this.chat.ask(prompt, picture?.png ?? null, this.abort.signal)).catch(error => {
          this.messages.unshift(...messages)
          throw error
        })
        this.heard.push(...messages)
        if (model !== this.model) return null
        this.feedback = ''
        this.toldWindows = windows
        const parsed = parseCommand(reply, model.coords, picture ?? { width: 1, height: 1 })
        if (parsed.ok) return parsed.command
        bad += 1
        correction = parsed.reason
        if (bad >= this.limits.badReplies) throw new ModelError('failed', `${model.label} did not answer with a command Ghost Bot understands.`)
        // The last try is in a new chat: in this one the model goes on in its own words.
        if (bad === this.limits.badReplies - 1) { await this.chat.close().catch(() => {}); this.chat = null }
      } catch (error) {
        if (error instanceof Ended || model !== this.model) { await this.guard(Promise.resolve()); return null }
        await this.chat?.close().catch(() => {})
        this.chat = null
        // One slip. Nothing ran: the connection has no tools, and it was closed.
        if (error instanceof ModelError && error.kind === 'tool' && ++bad < this.limits.badReplies) { correction = 'You have no tools here. Reply with one JSON command as text.'; continue }
        this.message = error instanceof ModelError ? error.message : `${model.label} stopped answering.`
        await this.wait('blocked')
        return null
      }
    }
  }

  /** Asks the person when the step needs it. False: it is not to be run, and the model is told why. */
  private async agreed(app: string, summary: string, record: string, risk: Risk): Promise<boolean> {
    if (risk.level === 'free') return true
    this.approval = { id: randomUUID(), app, summary, reason: risk.reason, allow: risk.level === 'ask', ...(risk.level === 'ask' && risk.text ? { text: risk.text } : {}) }
    const decision = await this.wait('approval') as StepDecision
    if (decision === 'allow-once') return true
    if (decision === 'self') {
      this.message = 'Your turn. Press Continue when you are done.'
      this.hold()
      this.set('paused')
      this.feedback = 'The person did that step themselves. Look at the new picture.'
      return false
    }
    this.record(this.window, record, 'refused', 'You said no')
    this.feedback = 'The person said no to that step. Do not try it again. Find another way, or finish.'
    return false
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
    const risk = assess(act, element, this.options.askLevel ?? 'every',
      { exe: window.exe, ghost: window.ghost ?? false, line: this.line?.hwnd === window.hwnd ? this.line.text : null })
    if (risk.level === 'refuse') { this.feedback = `That was not run. ${risk.reason}`; return }
    const seen = this.interruptions
    if (risk.level !== 'free') {
      const shown: Risk = risk.level === 'ask' && act.action === 'type' && !risk.text ? { ...risk, text: act.text } : risk
      if (!await this.agreed(window.app, this.plan(act), describe(act), shown)) {
        if (this.phase === 'working') await this.wipeLine(window)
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
      // What the bot said was about the steps before this one.
      this.message = ''
      settle('done')
      this.follow(act, window, picture)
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
        if (isTerminal(window.exe) && act.action === 'type') this.loose = true
        this.lose()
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

  /** From here on the bot does not know what stands in the terminal. */
  private lose(): void {
    if (this.line?.text) this.loose = true
    this.line = null
  }

  /** A command the person refused must not wait in the terminal for the next Enter. Only what the bot typed itself is taken away. */
  private async wipeLine({ hwnd }: AppWindow): Promise<void> {
    if (this.line?.hwnd === hwnd && this.line.text) {
      try {
        await this.clear()
        await this.guard(this.helper.focus(hwnd))
        if (await this.erase(async () => { await this.clear(); return this.line?.hwnd === hwnd })) {
          this.feedback += ' Its words were taken out of the terminal.'
          return
        }
      } catch (error) {
        if (!(error instanceof HelperError)) throw error
        this.lose()
        this.mustResume = true
      }
    }
    if (this.loose) this.feedback += ' Its words may still stand in the terminal: do not press enter there.'
  }

  /** One backspace for each character. `ready` is asked before each; a hand on the mouse only delays them. */
  private async erase(ready: () => Promise<boolean>): Promise<boolean> {
    const { line } = this
    if (!line?.picture) return false
    for (let left = [...line.text]; left.length;) {
      if (!await ready()) return false
      try {
        await this.helper.act({ action: 'key', keys: 'backspace', risky: false }, line.picture, this.epoch)
      } catch (error) {
        if (!(error instanceof HelperError) || error.code !== 'user_active') throw error
        this.mustResume = true
        await new Promise(resolve => setTimeout(resolve, 50))
        continue
      }
      left = left.slice(0, -1)
      line.text = left.join('')
    }
    return true
  }

  /** After Stop, what the bot typed must not wait in the terminal for the person's next Enter either. */
  private async tidy(): Promise<void> {
    const { line } = this
    // A finished task may have been to write a command and leave it there.
    if (this.phase === 'done' || (!line?.text && !this.loose)) return
    if (line?.text && this.mayTidy) {
      let mine = true
      const unsubscribe = this.helper.onEvent(event => { if (event.event !== 'user_input' || (event.kind === 'press' && !event.own)) mine = false })
      const timer = setTimeout(() => { mine = false }, this.limits.tidyMs)
      try {
        this.epoch = await this.helper.resume()
        this.mustResume = false
        await this.helper.focus(line.hwnd)
        await this.erase(async () => {
          if (mine && this.mustResume) { this.mustResume = false; this.epoch = await this.helper.resume() }
          return mine
        })
      } catch { /* What is left is told below. */ } finally {
        clearTimeout(timer)
        unsubscribe()
        await this.helper.halt().catch(() => {})
      }
    }
    if (!line?.text && !this.loose) return
    this.message += ' What the bot typed may still stand in the terminal: clear that line before you press Enter there.'
    this.options.onChange?.(this.view())
  }

  /** Keeps track of what stands on the terminal's line, to know what Enter would run. */
  private follow(act: Act, { hwnd, exe }: AppWindow, picture: Picture): void {
    if (!isTerminal(exe) || act.action === 'scroll') return
    const before = this.line?.hwnd === hwnd ? this.line.text : null
    const ran = act.action === 'key' ? ['enter', 'shift+enter'].includes(normalizeKeys(act.keys) ?? '') : act.action === 'type' && /[\r\n]$/.test(act.text)
    if (ran) { this.line = { hwnd, text: '' }; this.loose = false }
    else if (act.action === 'type' && before !== null && !/[\r\n]/.test(act.text)) this.line = { hwnd, text: before + act.text, picture }
    else {
      if (act.action === 'type') this.loose = true
      this.lose()
      // These empty the line.
      if (act.action === 'key' && ['ctrl+c', 'esc'].includes(normalizeKeys(act.keys) ?? '')) this.loose = false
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

  private finish(phase: 'done' | 'stopped' | 'failed', message: string, tidy = phase === 'stopped'): void {
    if (this.over) return
    this.mayTidy = tidy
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
