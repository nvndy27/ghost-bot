/** The speech models: downloaded when chosen, checked against a hash written here, unpacked, and deleted when asked. */
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { SPEED, SpeechChoiceSchema, VOICES, type SpeechChoice, type SpeechPreview, type VoiceId, type SpeechPackId, type SpeechPackView, type SpeechView } from '@ghost-bot/shared-types/speech'

interface Part {
  /** The name `ghost-speech-helper` looks for in the models folder, or `folder/name` where a pack is many single files. */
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
/** One version of KorvaTTS, so that what is fetched later is what was tried. */
const KORVA_FROM = 'https://huggingface.co/dogenthq/KorvaTTS/resolve/e5c8c218e93c1d8daa53bfe0e62b8fbc5a5e991d/'
const KORVA: Record<string, [bytes: number, sha256: string]> = {
  'onnx/duration_predictor.onnx': [3_573_391, 'c59dd540d003e781f55efc3f39807ad9939164a34dbc74eb05f39ab41b4632d7'],
  'onnx/text_encoder.onnx': [35_678_255, '4522eea5c39f68c101f27fc14758cc65311a4abfc64500ddf32e6d582de5daab'],
  'onnx/vector_estimator.onnx': [256_700_640, 'f7a5abb7feca5e657977781953cd30997869eb54363bdcc729e848b4c7ca2702'],
  'onnx/vocoder.onnx': [101_426_104, '7d305c4cc06e9cd2ac47834d90e9b97b69df316cbda75682dd0f4c17d289324f'],
  'onnx/tts.json': [8_493, 'd9b6bd2844a45ecccfd521b2defeaf74d45ea23e8cc099b980c1e0198c7f2365'],
  'onnx/unicode_indexer.json': [277_676, '9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f'],
  'voice_styles/ngoc_huyen.json': [273_504, '9acca9036984db64c5dc72d79e5ec685354bd6f9676827c9e5839c72e2c1adeb'],
  'voice_styles/khanh_vy.json': [270_909, '8fae3454ffb773fc0cbcdbe75625c4f2779b9a657d485416835287a95b673e8e'],
  'voice_styles/phuong_linh.json': [271_332, 'a79ea59ad370023e34f24da9e4feafb748262e0800d070f8d84f7776beef7dbb'],
  'voice_styles/gia_bao.json': [271_907, 'c6e04d3219695fd0f76ad7602c572c0a10d2d4750237e46ec68b57befc3d1e74'],
  'voice_styles/hoang_nam.json': [271_277, 'e18fbef2e3b85ca3a883c019031dcb135f3d52f75a75678d95d677b05e61c77a'],
  'voice_styles/quang_huy.json': [271_867, 'f58c5ad23292b04f5d3dc4588babcd45d5e4e095e5f02fc10891764618c3f163'],
}
/** What KorvaTTS's makers recorded with each voice, to hear before the model is here. */
const KORVA_SAMPLES: Record<string, [bytes: number, sha256: string]> = {
  ngoc_huyen: [883_482, '31f77f79343ba0ee27f792595f74ba0fc7d7d1b3912e214fb204d2c7bc7af689'],
  khanh_vy: [975_538, '5ece30edded3ed71d0570f72066da934c45e2c29300e993622efa540d9ed2ef9'],
  phuong_linh: [1_137_870, 'dc60cf129d0542e834419c3254d2651e756dc0d9965fa416492587785567a395'],
  gia_bao: [947_006, '23e19f016fa53eb03d9104a052159da4c8cec08b31ccc679c6392c4a47d86435'],
  hoang_nam: [961_188, '9dd79a7c3fe4862e37d3d74bad2f9f1a3d8e67553afc26eae63da3f856968427'],
  quang_huy: [960_100, '1602fc0937087b4e92e8556d0de77bd9e654e6af81a10d5f4db53216660767cd'],
}
export const PACKS: Record<SpeechPackId, Part[]> = {
  // All six voices speak with the same model; each is one small file more.
  korva: Object.entries(KORVA).map(([name, [bytes, sha256]]) => ({ name: 'korva/' + name.split('/')[1]!, url: KORVA_FROM + name, sha256, bytes, disk: bytes })),
  kokoro: [{ name: 'kokoro', url: FROM + 'tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2', bytes: 132_371_493, disk: 154_785_702,
    sha256: '986f8279096a8feeba7debbb229c9d878cb52caed46ad53279b2a0557bf121d7', files: same('model.int8.onnx', 'voices.bin', 'tokens.txt', 'lexicon-us-en.txt', 'lexicon-gb-en.txt') }],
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
const engineOf = (id: VoiceId | null) => VOICES.find(voice => voice.id === id)?.engine ?? null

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
  private choice: SpeechChoice = { voice: null, hearing: null, speed: SPEED.first }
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
    return { available: this.options.available, choice: { ...this.choice }, packs: { korva: pack('korva'), kokoro: pack('kokoro'), light: pack('light'), accurate: pack('accurate') } }
  }

  get folder(): string { return this.options.folder }

  /** The choice, once everything for it is here. */
  ready(): { voice: VoiceId; hearing: 'light' | 'accurate' } | null {
    const { voice, hearing } = this.choice
    return voice && hearing && this.speaks(voice) && this.has(hearing) ? { voice, hearing } : null
  }
  /** What this voice needs is here. */
  speaks(voice: VoiceId): boolean { return this.has(engineOf(voice)!) }
  get speed(): number { return this.choice.speed }

  /** A recording of the voice by its makers; only KorvaTTS's are fetched. */
  async sample(voice: VoiceId): Promise<SpeechPreview | null> {
    const [bytes, sha256] = KORVA_SAMPLES[voice] ?? []
    if (!sha256 || !this.options.available) return null
    const file = join(this.options.folder, 'samples', `${voice}.wav`)
    const good = (wav: Uint8Array) => createHash('sha256').update(wav).digest('hex') === sha256
    const kept = await readFile(file).catch(() => null)
    if (kept && good(kept)) return { wav: kept, atSpeed: false }
    const answer = await this.options.fetch(`${KORVA_FROM}samples/${voice}.wav`, { headers: {}, signal: AbortSignal.timeout(20_000) }).catch(() => null)
    if (!answer?.ok || Number(answer.headers.get('content-length') ?? bytes) !== bytes) throw new Error('The sample could not be fetched. Check the network.')
    const wav = new Uint8Array(await answer.arrayBuffer())
    if (!good(wav)) throw new Error('The sample was damaged. Try again.')
    await mkdir(dirname(file), { recursive: true }).then(() => writeFile(file, wav)).catch(() => { /* fetched again next time */ })
    return { wav, atSpeed: false }
  }

  choose(change: Partial<SpeechChoice>): void {
    this.keep({ ...this.choice, ...change })
    if (change.voice) {
      const engine = engineOf(change.voice)!
      // The person changed their mind: the other engine is not fetched to the end for nothing.
      this.cancel(engine === 'korva' ? 'kokoro' : 'korva')
      this.get(engine)
    }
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
      // With the folder goes what the helper made of its files.
      if (!others.includes(part)) await rm(join(this.options.folder, part.name.split('/')[0]!), { recursive: true, force: true })
    }
    this.problems.delete(id)
    if (id === 'korva') await rm(join(this.options.folder, 'samples'), { recursive: true, force: true })
    if (engineOf(this.choice.voice) === id) this.keep({ ...this.choice, voice: null })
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
  private download(part: Part): string { return join(this.options.folder, `.${part.name.replace('/', '-')}.download`) }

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
      if (part.files) {
        job.state = 'unpacking'
        this.tell()
      }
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
    if (!part.files) {
      await mkdir(dirname(at), { recursive: true })
      return rename(file, at)
    }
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
      if (!answer.ok || !answer.body) throw new Problem(`The server refused the download (${answer.status}). Try again later.`)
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
