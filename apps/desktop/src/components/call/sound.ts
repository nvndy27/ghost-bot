import type { SpeechEvents, SpeechInput, SpeechOutput } from '@ghost-bot/voice'
import type { CallBridge, CallSound } from '@ghost-bot/shared-types/call'

const RATE = 16_000
/** Loading takes some seconds, and longer the first time, while the virus scanner looks at it. */
const READY_MS = 60_000
const SPEAK_MS = 30_000

/** From 0 to 1: ordinary talking is a little over the middle. */
export const loudness = (samples: Float32Array): number => {
  let sum = 0
  for (const sample of samples) sum += sample * sample
  return Math.min(1, Math.sqrt(sum / (samples.length || 1)) * 5)
}
export const toPcm = (samples: Float32Array): Uint8Array =>
  new Uint8Array(Int16Array.from(samples, sample => Math.max(-1, Math.min(1, sample)) * 32_767).buffer)
export const fromPcm = (pcm: Uint8Array): Float32Array<ArrayBuffer> => {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  return Float32Array.from({ length: pcm.byteLength >> 1 }, (_, i) => view.getInt16(i * 2, true) / 32_768)
}

export type Microphone = 'open' | 'blocked' | 'missing'
/** The microphone. Without one the call goes on: the bot is heard, and words can be typed. */
export class Ears implements SpeechInput {
  private readonly bridge: CallBridge
  private readonly changed: (microphone: Microphone) => void
  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private muted = false
  private stopped = false
  /** One request for the microphone at a time: of two, one would stay open after the call. */
  private asking: Promise<void> | null = null
  private missing = false
  private off = () => {}
  level = 0

  constructor(bridge: CallBridge, changed: (microphone: Microphone) => void) { this.bridge = bridge; this.changed = changed }

  async start(events: SpeechEvents): Promise<void> {
    let ready = () => {}, failed = (_error: Error) => {}, loaded = false
    const loads = new Promise<void>((resolve, reject) => { ready = resolve; failed = reject })
    this.off = this.bridge.onSound((sound: CallSound) => {
      if (sound.kind === 'ready') { loaded = true; ready() }
      else if (sound.kind === 'speech') events.speechStart()
      else if (sound.kind === 'partial') events.partial(sound.text)
      else if (sound.kind === 'final') events.final(sound.text)
      else if (sound.kind === 'failed') { if (loaded) events.failed(sound.message); else failed(new Error(sound.message)) }
    })
    const timer = setTimeout(() => failed(new Error('The voice took too long to start.')), READY_MS)
    try {
      await Promise.all([this.bridge.connect(), loads])
    } finally { clearTimeout(timer) }
    navigator.mediaDevices.addEventListener('devicechange', this.plugged)
    await this.open()
  }

  /** Again after it was blocked, too. */
  open(): Promise<void> {
    if (this.asking) { this.again = true; return this.asking }
    return this.asking = this.request().finally(() => {
      this.asking = null
      // Muted and heard again while Windows was asked.
      if (this.again) { this.again = false; void this.open() }
    })
  }
  private again = false
  private readonly plugged = (): void => { if (this.missing) void this.open() }
  private tell(microphone: Microphone): void { this.missing = microphone === 'missing'; this.changed(microphone) }

  private async request(): Promise<void> {
    if (this.stream || this.muted || this.stopped) return
    let stream: MediaStream
    try {
      // Without echo cancellation the bot would hear itself.
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    } catch (error) {
      this.tell(error instanceof DOMException && error.name === 'NotFoundError' ? 'missing' : 'blocked')
      return
    }
    if (this.muted || this.stopped) { for (const track of stream.getTracks()) track.stop(); return }
    this.stream = stream
    // The browser makes 16 kHz of whatever the microphone gives.
    const context = this.context = new AudioContext({ sampleRate: RATE })
    const listen = context.createScriptProcessor(1024, 1, 1)
    listen.onaudioprocess = event => {
      if (this.context !== context) return
      const samples = event.inputBuffer.getChannelData(0)
      this.level = loudness(samples)
      this.bridge.hear(toPcm(samples))
    }
    context.createMediaStreamSource(stream).connect(listen)
    // It runs only when connected; it gives silence.
    listen.connect(context.destination)
    for (const track of stream.getTracks()) track.onended = () => { this.shut(); this.tell('missing') }
    this.tell('open')
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (muted) { this.shut(); this.bridge.forget() } else void this.open()
  }

  private shut(): void {
    this.level = 0
    for (const track of this.stream?.getTracks() ?? []) { track.onended = null; track.stop() }
    this.stream = null
    void this.context?.close()
    this.context = null
  }

  stop(): void { this.stopped = true; navigator.mediaDevices.removeEventListener('devicechange', this.plugged); this.off(); this.shut() }
}

type Made = { rate: number; pcm: Uint8Array } | null
/** The voice. A sentence is made on this computer and played here. */
export class Mouth implements SpeechOutput {
  private readonly bridge: CallBridge
  private readonly off: () => void
  private readonly waits = new Map<number, (made: Made) => void>()
  private readonly made = new Map<string, Promise<Made>>()
  private context: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private last = 0
  private playing = false

  constructor(bridge: CallBridge) {
    this.bridge = bridge
    this.off = bridge.onSound(sound => {
      if (sound.kind !== 'spoken') return
      this.waits.get(sound.id)?.(sound.pcm && { rate: sound.rate, pcm: sound.pcm })
      this.waits.delete(sound.id)
    })
  }

  get level(): number {
    if (!this.analyser || !this.playing) return 0
    const samples = new Float32Array(this.analyser.fftSize)
    this.analyser.getFloatTimeDomainData(samples)
    return loudness(samples)
  }

  prepare(sentence: string): void { void this.make(sentence) }

  private make(sentence: string): Promise<Made> {
    const known = this.made.get(sentence)
    if (known) return known
    const id = this.last += 1
    const sound = new Promise<Made>(resolve => { this.waits.set(id, resolve) })
    this.made.set(sentence, sound)
    this.bridge.speak(id, sentence)
    return sound
  }

  async speak(sentence: string, signal: AbortSignal): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('The voice stopped working.')), SPEAK_MS) })
    let quiet = () => {}
    const cut = new Promise<null>(resolve => {
      signal.addEventListener('abort', () => {
        quiet()
        // What waits behind it was for an answer that may not be wanted any more.
        this.made.clear()
        this.bridge.hush()
        resolve(null)
      }, { once: true })
    })
    const sound = await Promise.race([this.make(sentence), cut, late]).finally(() => clearTimeout(timer))
    this.made.delete(sentence)
    if (!sound || signal.aborted) return
    const context = this.context ??= new AudioContext()
    if (!this.analyser) { this.analyser = context.createAnalyser(); this.analyser.fftSize = 1024; this.analyser.connect(context.destination) }
    const samples = fromPcm(sound.pcm)
    if (!samples.length) return
    const buffer = context.createBuffer(1, samples.length, sound.rate)
    buffer.copyToChannel(samples, 0)
    const source = context.createBufferSource(), gain = context.createGain()
    source.buffer = buffer
    source.connect(gain).connect(this.analyser)
    // Off within a twentieth of a second, without a click.
    quiet = () => { gain.gain.setTargetAtTime(0, context.currentTime, 0.01); source.stop(context.currentTime + 0.05) }
    this.playing = true
    await new Promise<void>(resolve => { source.onended = () => resolve(); source.start() })
    this.playing = false
  }

  close(): void { this.off(); void this.context?.close(); this.context = null; this.analyser = null }
}
