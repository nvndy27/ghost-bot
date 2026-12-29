import type { CallChat, CallTask, SpeechInput, SpeechOutput } from './contracts.ts'
import { SentenceCutter } from './sentences.ts'
import { isStop, isYes } from './words.ts'

export const CALL_LIMITS = {
  /** Nobody said anything for this long: the bot asks if someone is there. */
  quietMs: 5 * 60_000,
  /** And hangs up after this much more. */
  goodbyeMs: 60_000,
  /** A sound without words this long after it began was not someone talking. */
  falseStartMs: 1500,
}

export interface CallWords {
  stillThere: string
  /** Someone said yes to a card. */
  pressButton: string
  stopped: string
  failed: string
}
export const CALL_WORDS: CallWords = {
  stillThere: 'Are you still there?',
  pressButton: 'Please press the button on the card.',
  stopped: 'Stopped.',
  failed: 'I could not answer. Please try again.',
}

export type CallPhase = 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended'
export interface CallView {
  phase: CallPhase
  muted: boolean
  /** What is being heard, before it is a message. */
  hearing: string
  /** The sentence being spoken. */
  saying: string
  startedAt: number | null
  /** Why it ended. */
  ended: 'hung-up' | 'quiet' | 'failed' | null
  detail: string
}

export interface CallOptions {
  input: SpeechInput
  output: SpeechOutput
  chat: CallChat
  task?: CallTask
  words?: Partial<CallWords>
  limits?: Partial<typeof CALL_LIMITS>
  onChange?: (view: CallView) => void
}

/** One call with one bot: listening and speaking laid over its ordinary chat. Hanging up ends only that, never the work. */
export class CallSession {
  private readonly options: CallOptions
  private readonly limits: typeof CALL_LIMITS
  private readonly words: CallWords
  private state: CallView = { phase: 'connecting', muted: false, hearing: '', saying: '', startedAt: null, ended: null, detail: '' }
  private readonly queue: string[] = []
  /** Cancels the answer that is being written. */
  private answer: AbortController | null = null
  /** Stops only the sentence that is being heard. */
  private voice: AbortController | null = null
  /** Someone may be talking: nothing is spoken until that is clear. */
  private listening = false
  private falseStart: ReturnType<typeof setTimeout> | undefined
  private quiet: ReturnType<typeof setTimeout> | undefined
  private asked = false

  constructor(options: CallOptions) {
    this.options = options
    this.limits = { ...CALL_LIMITS, ...options.limits }
    this.words = { ...CALL_WORDS, ...options.words }
  }

  view(): CallView { return { ...this.state } }
  private get over(): boolean { return this.state.phase === 'ended' }

  async start(): Promise<void> {
    try {
      await this.options.input.start({
        speechStart: () => this.onSpeech(),
        partial: text => { if (!this.over && !this.state.muted) { this.onSpeech(); this.set({ hearing: text }) } },
        final: text => this.onFinal(text),
        failed: message => this.end('failed', message),
      })
    } catch (error) {
      return this.end('failed', error instanceof Error ? error.message : 'The microphone could not be opened.')
    }
    // Hung up while the microphone was opening.
    if (this.over) return this.options.input.stop()
    this.options.input.setMuted(this.state.muted)
    this.set({ phase: 'listening', startedAt: Date.now() })
    this.settle()
  }

  mute(muted: boolean): void {
    if (this.over || this.state.muted === muted) return
    this.options.input.setMuted(muted)
    this.set({ muted, hearing: '' })
    if (muted) this.resumeVoice()
  }

  /** Says something that is not an answer, such as a card that came up. */
  announce(text: string): void {
    if (this.over || !text.trim()) return
    this.enqueue(cut(text))
  }

  /** Written instead of said; it works muted and without a microphone. */
  type(text: string): void { this.take(text) }

  hangUp(): void { this.end('hung-up') }

  // ── Listening ─────────────────────────────────────────────────────────

  private onSpeech(): void {
    if (this.over || this.state.muted) return
    clearTimeout(this.quiet)
    this.asked = false
    this.listening = true
    this.voice?.abort()
    clearTimeout(this.falseStart)
    this.falseStart = setTimeout(() => this.resumeVoice(), this.limits.falseStartMs)
  }

  /** It was only a noise: the sentence that was cut off is said again. */
  private resumeVoice(): void {
    clearTimeout(this.falseStart)
    this.listening = false
    this.set({ hearing: '' })
    void this.speakNext()
    this.settle()
  }

  private onFinal(said: string): void { if (!this.state.muted) this.take(said) }

  private take(said: string): void {
    if (this.over) return
    const text = said.trim()
    if (!/[\p{L}\p{N}]/u.test(text)) return this.resumeVoice()
    clearTimeout(this.falseStart)
    clearTimeout(this.quiet)
    this.asked = false
    this.voice?.abort()
    this.queue.length = 0
    this.listening = false
    this.set({ hearing: '' })
    const { task } = this.options
    const state = task?.state() ?? 'none'
    if (isStop(text)) {
      this.cancelAnswer()
      if (state !== 'none') task!.stop()
      return this.announce(this.words.stopped)
    }
    if (state === 'card' && isYes(text)) return this.announce(this.words.pressButton)
    if (state !== 'none') { task!.tell(text); return this.settle() }
    void this.ask(text)
  }

  // ── Answering ─────────────────────────────────────────────────────────

  private cancelAnswer(): void {
    this.answer?.abort()
    this.answer = null
  }

  private async ask(text: string): Promise<void> {
    // Talking over the bot does not end its work; only Stop does.
    const answer = this.answer = new AbortController()
    this.settle()
    const cutter = new SentenceCutter()
    const say = (sentences: string[]) => { if (this.answer === answer && sentences.length) this.enqueue(sentences) }
    try {
      for await (const piece of this.options.chat.ask(text, answer.signal)) {
        // Leaving the loop leaves the answer to finish in the chat.
        if (this.over || this.answer !== answer) return
        say(cutter.push(piece))
      }
      say(cutter.end())
    } catch {
      if (this.answer === answer && !this.over) say(cut(this.words.failed))
    } finally {
      if (this.answer === answer) { this.answer = null; this.settle() }
    }
  }

  // ── Speaking ──────────────────────────────────────────────────────────

  private enqueue(sentences: string[]): void {
    const next = this.voice && this.queue.length === 1 ? sentences[0] : undefined
    this.queue.push(...sentences)
    if (next !== undefined) this.options.output.prepare?.(next)
    void this.speakNext()
  }

  private async speakNext(): Promise<void> {
    if (this.voice || this.listening || this.over) return
    const sentence = this.queue[0]
    if (sentence === undefined) return this.settle()
    const voice = this.voice = new AbortController()
    clearTimeout(this.quiet)
    this.set({ phase: 'speaking', saying: sentence })
    if (this.queue[1] !== undefined) this.options.output.prepare?.(this.queue[1])
    try {
      await this.options.output.speak(sentence, voice.signal)
    } catch (error) {
      if (!voice.signal.aborted) { this.voice = null; return this.end('failed', error instanceof Error ? error.message : 'The voice stopped working.') }
    }
    this.voice = null
    if (this.over) return
    // Cut off: it stays first in line, in case nobody was talking after all.
    if (!voice.signal.aborted && this.queue[0] === sentence) this.queue.shift()
    this.set({ saying: '' })
    if (this.listening) this.settle()
    else void this.speakNext()
  }

  // ── Small parts ───────────────────────────────────────────────────────

  /** Shows what the call is doing now, and starts counting the silence when it does nothing. */
  private settle(): void {
    if (this.over || this.voice || this.state.phase === 'connecting') return
    this.set({ phase: this.answer && !this.listening ? 'thinking' : 'listening' })
    clearTimeout(this.quiet)
    if (this.answer || this.listening || this.queue.length) return
    this.quiet = setTimeout(() => {
      // A bot that is working is not a silence.
      if (this.options.task?.state() === 'working') return this.settle()
      if (this.asked) return this.end('quiet')
      this.asked = true
      this.announce(this.words.stillThere)
    }, this.asked ? this.limits.goodbyeMs : this.limits.quietMs)
  }

  private end(ended: NonNullable<CallView['ended']>, detail = ''): void {
    if (this.over) return
    clearTimeout(this.quiet)
    clearTimeout(this.falseStart)
    this.queue.length = 0
    this.set({ phase: 'ended', ended, detail, hearing: '', saying: '' })
    this.voice?.abort()
    // The answer is not cancelled: it goes on in the chat, as does the task.
    this.answer = null
    this.options.input.stop()
  }

  private set(change: Partial<CallView>): void {
    if (this.over) return
    if ((Object.keys(change) as (keyof CallView)[]).every(key => this.state[key] === change[key])) return
    this.state = { ...this.state, ...change }
    this.options.onChange?.(this.view())
  }
}

function cut(text: string): string[] {
  const cutter = new SentenceCutter()
  return [...cutter.push(text), ...cutter.end()]
}
