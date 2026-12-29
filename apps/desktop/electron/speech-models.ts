/** The speech models: downloaded when chosen, checked against a hash written here, unpacked, and deleted when asked. */
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, open, rename, rm, stat, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { SpeechChoiceSchema, type SpeechChoice, type SpeechPackId, type SpeechPackView, type SpeechView } from '@ghost-bot/shared-types/speech'

interface Part {
  /** The name `ghost-speech-helper` looks for in the models folder. */
  name: string
  url: string
  sha256: string
  bytes: number
  /** Unpacked. A part without `files` is one file and is not unpacked. */
  disk: number
  /** Each file it must have, with its name in the archive where that is another one. */
  files?: Record<string, string>
}
const FROM = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/'
const LISTENER: Part = { name: 'vad.onnx', url: FROM + 'asr-models/silero_vad.onnx', sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6', bytes: 643_854, disk: 643_854 }
const same = (...names: string[]) => Object.fromEntries(names.map(name => [name, name]))
export const PACKS: Record<SpeechPackId, Part[]> = {
  voices: [{ name: 'supertonic-3', url: FROM + 'tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2', bytes: 128_774_318, disk: 145_300_000,
    sha256: '82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427',
    files: same('duration_predictor.int8.onnx', 'text_encoder.int8.onnx', 'vector_estimator.int8.onnx', 'vocoder.int8.onnx', 'tts.json', 'unicode_indexer.bin', 'voice.bin') }],
  light: [LISTENER, { name: 'zipformer-vi', url: FROM + 'asr-models/sherpa-onnx-zipformer-vi-int8-2025-04-20.tar.bz2', bytes: 60_181_038, disk: 77_100_000,
    sha256: '48d0fdc9b3515eb9b00c4dfec2883207ee5ebe5c95b1959e7afce87fc3391938',
    files: { 'encoder.onnx': 'encoder-epoch-12-avg-8.int8.onnx', 'decoder.onnx': 'decoder-epoch-12-avg-8.onnx', 'joiner.onnx': 'joiner-epoch-12-avg-8.int8.onnx', 'tokens.txt': 'tokens.txt' } }],
  accurate: [LISTENER, { name: 'whisper-turbo', url: FROM + 'asr-models/sherpa-onnx-whisper-turbo.tar.bz2', bytes: 563_790_207, disk: 1_036_700_000,
    sha256: 'b11acbbcd660b44a8e0df33724feb5aaa709cf65668f2823d59f656312544f22', files: same('turbo-encoder.int8.onnx', 'turbo-decoder.int8.onnx', 'turbo-tokens.txt') }],
}
const IDS = Object.keys(PACKS) as SpeechPackId[]
const sum = (parts: Part[], of: 'bytes' | 'disk') => parts.reduce((all, part) => all + part[of], 0)
/** Nothing came for this long: the network is gone. */
const SILENT_MS = 60_000
const TELL_MS = 200

class Problem extends Error {}

export interface SpeechModelsOptions {
  folder: string
  choiceFile: string
  available: boolean
  /** Takes the model files out of a download. */
  unpack(archive: string, folder: string, signal: AbortSignal): Promise<void>
  fetch(url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<Response>
  changed(view: SpeechView): void
  /** For tests. */
  packs?: Record<SpeechPackId, Part[]>
}

export class SpeechModels {
  private readonly options: SpeechModelsOptions
  private readonly packs: Record<SpeechPackId, Part[]>
  private readonly jobs = new Map<SpeechPackId, { stop: AbortController; state: 'waiting' | 'downloading' | 'unpacking'; done: number; over: Promise<void> }>()
  private readonly problems = new Map<SpeechPackId, string>()
  private choice: SpeechChoice = { voice: null, hearing: null }
  /** One download at a time; the next waits for this. */
  private line: Promise<void> = Promise.resolve()
  private told = 0

  constructor(options: SpeechModelsOptions) {
    this.options = options
    this.packs = options.packs ?? PACKS
    try { this.choice = SpeechChoiceSchema.parse(JSON.parse(readFileSync(options.choiceFile, 'utf8'))) } catch { /* nothing chosen yet */ }
  }

  view(): SpeechView {
    const pack = (id: SpeechPackId): SpeechPackView => {
      const job = this.jobs.get(id)
      const bytes = sum(this.packs[id], 'bytes')
      return { state: job?.state ?? (this.has(id) ? 'ready' : 'missing'), bytes, done: job?.done ?? 0, disk: sum(this.packs[id], 'disk'), problem: this.problems.get(id) ?? null }
    }
    return { available: this.options.available, choice: { ...this.choice }, packs: { voices: pack('voices'), light: pack('light'), accurate: pack('accurate') } }
  }

  get folder(): string { return this.options.folder }

  /** The choice, once everything for it is here. */
  ready(): { voice: NonNullable<SpeechChoice['voice']>; hearing: 'light' | 'accurate' } | null {
    const { voice, hearing } = this.choice
    return voice && hearing && this.has('voices') && this.has(hearing) ? { voice, hearing } : null
  }

  choose(change: Partial<SpeechChoice>): void {
    this.keep({ ...this.choice, ...change })
    if (change.voice) this.get('voices')
    if (change.hearing) this.get(change.hearing)
    this.tell()
  }

  cancel(id: SpeechPackId): void { this.jobs.get(id)?.stop.abort() }

  async remove(id: SpeechPackId): Promise<void> {
    const job = this.jobs.get(id)
    job?.stop.abort()
    await job?.over
    // The part that notices speech stays while the other way to hear needs it.
    const others = IDS.filter(other => other !== id && this.has(other)).flatMap(other => this.packs[other])
    for (const part of this.packs[id]) {
      await rm(this.download(part), { force: true })
      if (!others.includes(part)) await rm(join(this.options.folder, part.name), { recursive: true, force: true })
    }
    this.problems.delete(id)
    if (id === 'voices') this.keep({ ...this.choice, voice: null })
    else if (this.choice.hearing === id) this.keep({ ...this.choice, hearing: null })
    this.tell()
  }

  /** Resolves when no download is left. */
  async settled(): Promise<void> { await Promise.all([...this.jobs.values()].map(job => job.over)) }

  close(): void { for (const { stop } of this.jobs.values()) stop.abort() }

  private keep(choice: SpeechChoice): void {
    this.choice = choice
    try { writeFileSync(this.options.choiceFile, JSON.stringify(choice)) } catch { /* kept for this run only */ }
  }
  private has(id: SpeechPackId): boolean { return this.packs[id].every(part => this.hasPart(part)) }
  private hasPart(part: Part): boolean {
    const at = join(this.options.folder, part.name)
    return part.files ? Object.keys(part.files).every(name => existsSync(join(at, name))) : existsSync(at)
  }
  private download(part: Part): string { return join(this.options.folder, `.${part.name}.download`) }

  private tell(): void {
    this.told = Date.now()
    this.options.changed(this.view())
  }

  private get(id: SpeechPackId): void {
    if (!this.options.available || this.jobs.has(id) || this.has(id)) return
    this.problems.delete(id)
    const job = { stop: new AbortController(), state: 'waiting' as 'waiting' | 'downloading' | 'unpacking', done: 0, over: Promise.resolve() }
    this.jobs.set(id, job)
    job.over = this.line = this.line.then(async () => {
      try {
        await this.fetchPack(id, job)
      } catch (error) {
        if (!job.stop.signal.aborted) this.problems.set(id, error instanceof Problem ? error.message : (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'The disk is full.' : 'The download stopped. Check the network, then try again.')
      } finally {
        this.jobs.delete(id)
        this.tell()
      }
    })
  }

  private async fetchPack(id: SpeechPackId, job: { stop: AbortController; state: string; done: number }): Promise<void> {
    const { signal } = job.stop
    const { folder } = this.options
    signal.throwIfAborted()
    await mkdir(folder, { recursive: true })
    const missing = this.packs[id].filter(part => !this.hasPart(part))
    // The download and what is unpacked from it are on the disk together for a while.
    const needs = sum(missing, 'bytes') + sum(missing, 'disk')
    const { bavail, bsize } = await statfs(folder)
    if (bavail * bsize < needs) throw new Problem(`Not enough space: ${(needs / 1e9).toFixed(1)} GB must be free.`)
    let before = sum(this.packs[id], 'bytes') - sum(missing, 'bytes')
    for (const part of missing) {
      job.state = 'downloading'
      this.tell()
      const file = this.download(part)
      await this.fetchPart(part, file, signal, done => {
        job.done = before + done
        if (Date.now() - this.told > TELL_MS) this.tell()
      })
      before += part.bytes
      job.state = 'unpacking'
      this.tell()
      const hash = createHash('sha256')
      for await (const piece of createReadStream(file, { signal })) hash.update(piece as Buffer)
      if (hash.digest('hex') !== part.sha256) {
        await rm(file, { force: true })
        throw new Problem('The download was damaged. Try again.')
      }
      await this.place(part, file, signal)
    }
  }

  private async place(part: Part, file: string, signal: AbortSignal): Promise<void> {
    const at = join(this.options.folder, part.name)
    if (!part.files) return rename(file, at)
    const half = join(this.options.folder, `.${part.name}.unpacking`)
    await rm(half, { recursive: true, force: true })
    try {
      await this.options.unpack(file, half, signal)
      signal.throwIfAborted()
      for (const [name, inside] of Object.entries(part.files)) if (name !== inside) await rename(join(half, inside), join(half, name))
      await rm(at, { recursive: true, force: true })
      await rename(half, at)
    } finally {
      await rm(half, { recursive: true, force: true })
    }
    await rm(file, { force: true })
    if (!this.hasPart(part)) throw new Problem('The download was not complete. Try again.')
  }

  /** Goes on where an earlier try stopped. */
  private async fetchPart(part: Part, file: string, signal: AbortSignal, progress: (done: number) => void): Promise<void> {
    let done = await stat(file).then(({ size }) => size, () => 0)
    if (done === part.bytes) return
    if (done > part.bytes) done = 0
    const silent = new AbortController()
    let timer = setTimeout(() => silent.abort(), SILENT_MS)
    try {
      const answer = await this.options.fetch(part.url, { headers: done ? { Range: `bytes=${done}-` } : {}, signal: AbortSignal.any([signal, silent.signal]) })
      if (!answer.ok || !answer.body) throw new Problem(`GitHub refused the download (${answer.status}). Try again later.`)
      if (answer.status !== 206) done = 0
      const out = await open(file, done ? 'a' : 'w')
      try {
        for await (const piece of answer.body as unknown as AsyncIterable<Uint8Array>) {
          clearTimeout(timer)
          timer = setTimeout(() => silent.abort(), SILENT_MS)
          await out.write(piece)
          done += piece.length
          if (done > part.bytes) break
          progress(done)
        }
      } finally { await out.close() }
      if (done < part.bytes) throw new Error('The connection closed early')
    } finally { clearTimeout(timer) }
  }
}
