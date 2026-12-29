import { CallSession, type CallTask, type CallView, type CallWords } from '@ghost-bot/voice'
import type { CallAnswer, CallBot, CallBridge } from '@ghost-bot/shared-types/call'
import type { DesktopCommand, DesktopModelRef, DesktopSessionView } from '@ghost-bot/shared-types/desktop-control'
import { VOICES, type SpeechView } from '@ghost-bot/shared-types/speech'
import { voiceBot } from '../../state/avatarMotion.ts'
import { isOver } from '../../state/desktopSession.ts'
import { errorText } from '../../state/userText.ts'
import { Ears, Mouth, type Microphone } from './sound.ts'

/** What the bot says by itself, in the language of its voice. */
type Words = CallWords & { onIt: string; mayUse: (app: string) => string; press: string; approve: string; done: string; stuck: string }
const WORDS: Record<'vi' | 'en', Words> = {
  en: { stillThere: 'Are you still there?', pressButton: 'Please press the button on the card.', stopped: 'Stopped.', failed: 'I could not answer. Please try again.',
    onIt: 'Okay, I am on it.', mayUse: app => `May I use ${app}? Please press the button.`, press: 'Please press the button on the card.', approve: 'I need your approval in Ghost Bot.', done: 'Done.', stuck: 'I cannot go on.' },
  vi: { stillThere: 'Bạn còn đó không?', pressButton: 'Bạn bấm nút trên thẻ giúp mình nhé.', stopped: 'Mình dừng rồi.', failed: 'Mình chưa trả lời được. Bạn nói lại giúp mình nhé.',
    onIt: 'Được, mình làm đây.', mayUse: app => `Cho mình dùng ${app} nhé? Bạn bấm nút trên thẻ.`, press: 'Bạn bấm nút trên thẻ giúp mình nhé.', approve: 'Việc này cần bạn duyệt trong Ghost Bot.', done: 'Xong rồi.', stuck: 'Mình không làm tiếp được.' },
}
export interface CallResult { text: string; state: 'done' | 'failed' | 'working' }
const resultOf = (task: DesktopSessionView): CallResult => ({ text: task.message || task.task, state: task.phase === 'done' ? 'done' : 'failed' })
export interface CallScreen {
  bot: CallBot | null
  speech: SpeechView | null
  /** Null before the call and while a voice is chosen. */
  view: CallView | null
  microphone: Microphone
  /** The person made the call small although it cannot hear them. */
  withoutMicrophone: boolean
  /** The last thing heard, until it is answered. */
  heard: string
  /** The sentence the bot says, until the next one is made. */
  said: string
  /** What the bot does in the apps on the screen. */
  task: DesktopSessionView | null
  /** The chat waits for Approve in the main window. */
  approval: string | null
  /** A slim bar in the corner instead of the card. */
  small: boolean
  results: CallResult[]
  endedAt: number
  problem: string
}
const EMPTY: CallScreen = { bot: null, speech: null, view: null, microphone: 'open', withoutMicrophone: false, heard: '', said: '', task: null, approval: null, small: false, results: [], endedAt: 0, problem: '' }
const SHAPE = 'ghost-bot.call.shape'
const isSlim = () => localStorage.getItem(SHAPE) !== 'card'
export const isReady = (speech: SpeechView | null): boolean => {
  const { voice, hearing } = speech?.choice ?? { voice: null, hearing: null }
  const engine = VOICES.find(each => each.id === voice)?.engine
  return Boolean(speech && engine && hearing && speech.packs[engine].state === 'ready' && speech.packs[hearing].state === 'ready')
}
export const isWaiting = ({ task, approval }: Pick<CallScreen, 'task' | 'approval'>): boolean => Boolean(approval) || Boolean(task && ['app', 'approval', 'blocked'].includes(task.phase))

/** Everything a call does behind its card: the program that hears and speaks, the chat, and the task on the screen. */
export class CallController {
  private readonly bridge: CallBridge
  private readonly changed: (screen: CallScreen) => void
  private screen: CallScreen = EMPTY
  private session: CallSession | null = null
  private ears: Ears | null = null
  private mouth: Mouth | null = null
  private words = WORDS.en
  private asked = 0
  private answers: { ask: number; take: (answer: CallAnswer | null) => void } | null = null
  private told = ''
  private saidAbout = ''
  private readonly offs: (() => void)[]
  private readonly meter: ReturnType<typeof setInterval>

  constructor(bridge: CallBridge, changed: (screen: CallScreen) => void) {
    this.bridge = bridge
    this.changed = changed
    this.offs = [
      bridge.speech.onView(speech => this.set({ speech }, !this.screen.speech)),
      bridge.onCall(bot => { if (bot) this.call(bot) }),
      bridge.onOrder(order => {
        if (order === 'mute') this.mute()
        else if (order === 'end') this.hangUp()
        else this.set({ small: false })
      }),
      bridge.computer.onSession(task => this.onTask(task)),
      bridge.onAnswer(answer => {
        if (answer.kind === 'approval') {
          this.set({ approval: answer.title })
          if (answer.title) this.session?.announce(this.words.approve)
        } else if (answer.ask === this.answers?.ask) this.answers.take(answer)
      }),
    ]
    // The face moves with the voice, 20 times a second.
    this.meter = setInterval(() => { const { bot, view } = this.screen; if (bot && view) voiceBot(bot.id, view.phase === 'speaking' ? this.mouth?.level : undefined) }, 50)
  }

  /** How loud it is now: the bot while it talks, or else the person. */
  readonly level = (): number => (this.screen.view?.phase === 'speaking' ? this.mouth?.level : this.ears?.level) ?? 0

  private call(bot: CallBot): void {
    if (this.session) return
    this.set({ ...EMPTY, speech: this.screen.speech, task: this.taskOf(bot, this.screen.task), bot, small: isSlim() }, true)
  }

  /** The first screen is over: a voice is here and the person wants to talk. */
  start(): void {
    const { bot, speech } = this.screen
    if (!bot || this.session || !isReady(speech)) return
    const voice = VOICES.find(each => each.id === speech!.choice.voice)
    this.words = WORDS[voice?.language ?? 'en']
    this.ears = new Ears(this.bridge, microphone => this.set({ microphone, withoutMicrophone: false }))
    this.mouth = new Mouth(this.bridge)
    const session: CallSession = this.session = new CallSession({
      input: this.ears, output: this.mouth, words: this.words, task: this.task,
      chat: { ask: (text, signal) => this.ask(bot.id, text, signal) },
      onChange: view => { if (this.session === session) this.onView(view) },
    })
    this.set({ view: session.view(), results: [], problem: '' })
    void session.start()
  }

  mute(): void { if (this.session) { this.session.mute(!this.session.view().muted) } }
  /** The microphone again, after Windows let it. */
  async retryMicrophone(): Promise<void> { await this.ears?.open() }
  type(text: string): void { this.set({ heard: text }); this.session?.type(text) }
  /** What the person chose is kept for the next call. */
  resize(small: boolean): void { localStorage.setItem(SHAPE, small ? 'bar' : 'card'); this.set({ small, problem: '', withoutMicrophone: small && this.screen.microphone !== 'open' }) }
  hangUp(): void { if (this.session) this.session.hangUp(); else this.bridge.close() }
  again(): void { this.set({ view: null, heard: '', small: isSlim() }); this.start() }
  command(command: DesktopCommand, answered?: (taken: boolean) => void): void {
    this.set({ problem: '' })
    void this.bridge.computer.command(command).then(done => { if (answered) answered(done); else if (!done) this.set({ problem: 'That was too late or too fast. Try again.' }) }, (error: unknown) => this.set({ problem: errorText(error, 'Ghost Bot did not take that.') }))
  }
  /** From the next answer on; the one that is spoken now goes on. */
  async pickModel(model: DesktopModelRef): Promise<void> {
    this.set({ problem: '' })
    try {
      const bot = await this.bridge.pickModel(model)
      if (bot.id === this.screen.bot?.id) this.set({ bot })
    } catch (error) { this.set({ problem: errorText(error, 'The model was not changed.') }) }
  }
  stopTask(): void {
    const { task } = this.screen
    if (task && !isOver(task.phase)) this.command({ sessionId: task.id, command: 'stop' })
  }

  private onView(view: CallView): void {
    if (view.phase !== 'ended') return this.set({ view, said: view.saying || (view.phase === 'speaking' ? this.screen.said : ''), ...(view.hearing ? { heard: view.hearing } : view.saying && view.saying !== this.screen.view?.saying ? { heard: '' } : {}) })
    const { task, bot } = this.screen
    this.session = null
    this.answers?.take(null)
    this.mouth?.close()
    if (bot) voiceBot(bot.id, undefined)
    this.bridge.over()
    this.told = ''
    // Hung up before it began: there is nothing to look back at.
    if (view.startedAt === null && view.ended === 'hung-up') return this.bridge.close()
    this.set({ view, endedAt: Date.now(), small: false, approval: null,
      results: [...this.screen.results, ...(task && !isOver(task.phase) ? [{ text: task.task, state: 'working' as const }] : [])].slice(-4) })
  }

  // ── The chat ──────────────────────────────────────────────────────────

  private async *ask(botId: string, text: string, signal: AbortSignal): AsyncGenerator<string> {
    const ask = this.asked += 1
    const waiting: (CallAnswer | null)[] = []
    let wake = () => {}
    // An answer that is talked over ends here; its work goes on.
    this.answers?.take(null)
    this.answers = { ask, take: answer => { waiting.push(answer); wake() } }
    signal.addEventListener('abort', () => { void this.bridge.stopAnswer().catch(() => {}); waiting.push(null); wake() }, { once: true })
    this.set({ heard: text, approval: null, problem: '' })
    await this.bridge.ask({ ask, botId, text })
    for (;;) {
      while (!waiting.length) await new Promise<void>(resolve => { wake = resolve })
      const answer = waiting.shift()!
      if (!answer || answer.kind === 'done') return
      if (answer.kind === 'delta') yield answer.text
      else if (answer.kind === 'computer') yield `${this.words.onIt}\n`
      else if (answer.kind === 'failed') { this.set({ problem: answer.message }); throw new Error(answer.message) }
    }
  }

  // ── The task on the screen ────────────────────────────────────────────

  private readonly task: CallTask = {
    state: () => { const { task } = this.screen; return !task || isOver(task.phase) ? 'none' : task.phase === 'app' || task.phase === 'approval' ? 'card' : 'working' },
    tell: said => {
      const { task } = this.screen, text = said.slice(0, 4000)
      if (task) this.command({ sessionId: task.id, command: 'tell', text }, taken => {
        if (taken) this.bridge.note({ botId: task.botId, text })
        // The task ended just before: then it is for the chat.
        else { this.set({ task: null }); this.session?.type(text) }
      })
    },
    stop: () => this.stopTask(),
  }
  private taskOf(bot: CallBot | null, task: DesktopSessionView | null): DesktopSessionView | null { return task && task.botId === bot?.id && !isOver(task.phase) ? task : null }

  private onTask(next: DesktopSessionView | null): void {
    const { bot, task: before } = this.screen
    const mine = next && next.botId === bot?.id ? next : null
    // One that ended before the call is not its business.
    if (!mine || (isOver(mine.phase) && before?.id !== mine.id)) return this.set({ task: this.taskOf(bot, mine) })
    this.set({ task: mine })
    // It went on after the call, and the last card says how it ended.
    if (this.screen.view?.phase === 'ended' && isOver(mine.phase)) return this.set({ task: null, results: this.screen.results.map(result => result.state === 'working' ? resultOf(mine) : result) })
    const key = `${mine.id}:${mine.phase}:${mine.appRequest?.id ?? mine.approval?.id ?? mine.question ?? mine.guide?.text ?? ''}`
    if (!this.session || key === this.saidAbout) return
    this.saidAbout = key
    const { words, session } = this
    if (mine.phase === 'app' && mine.appRequest) session.announce(words.mayUse(mine.appRequest.app))
    else if (mine.phase === 'approval' && mine.approval) session.announce(`${mine.approval.summary}? ${words.press}`)
    else if (mine.phase === 'question' && mine.question) session.announce(mine.question)
    else if (mine.phase === 'guide' && mine.guide) session.announce(mine.guide.text)
    else if (mine.phase === 'blocked') session.announce(mine.message || words.stuck)
    else if (isOver(mine.phase)) {
      if (mine.phase !== 'stopped') session.announce(mine.message || (mine.phase === 'done' ? words.done : words.stuck))
      this.set({ task: null, results: [...this.screen.results, resultOf(mine)].slice(-4) })
    }
  }

  private set(change: Partial<CallScreen>, begins = false): void {
    this.screen = { ...this.screen, ...change }
    const { bot, view, heard, speech } = this.screen
    this.changed(this.screen)
    if (bot && view && view.phase !== 'ended') {
      const shown = { botId: bot.id, phase: view.phase, muted: view.muted, words: (view.saying || heard).slice(0, 4000), startedAt: view.startedAt, waits: isWaiting(this.screen) }
      const told = JSON.stringify(shown)
      if (told !== this.told) { this.told = told; this.bridge.show(shown) }
    }
    // Everything was chosen and downloaded before, and the person was told where sound is worked on.
    if (begins && bot && !view && isReady(speech) && localStorage.getItem(TOLD)) this.start()
  }

  close(): void {
    clearInterval(this.meter)
    for (const off of this.offs) off()
    this.session?.hangUp()
  }
}
/** Set once the person read where the sound of a call is worked on. */
export const TOLD = 'ghost-bot.call.told'
