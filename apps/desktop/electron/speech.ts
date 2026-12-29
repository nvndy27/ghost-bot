import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app, ipcMain, net, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import type { CallSound } from '@ghost-bot/shared-types/call'
import { ChooseSpeechSchema, SpeechPackSchema, VOICES, VoiceIdSchema, type SpeechPreview, type SpeechView, type Voice, type VoiceId } from '@ghost-bot/shared-types/speech'
import { soundOf } from './speech-line.js'
import { SpeechModels } from './speech-models.js'

/** The program that hears and speaks; part of the Windows app only. */
const helperPath = (): string => process.env.GHOST_BOT_SPEECH_HELPER
  || (process.platform === 'win32' && app.isPackaged ? join(process.resourcesPath, 'speech-helper', 'ghost-speech-helper.exe') : '')

const TRY = {
  vi: 'Chào bạn! Mình vừa build xong và mở pull request trên GitHub, bạn xem giúp mình nhé.',
  en: 'Hi! The build is done, and I opened a pull request on GitHub. Take a look when you can.',
}
const speaker = (voice: Voice): string[] => ['--' + voice.engine, voice.inside, ...(voice.accent === 'British' ? ['--british'] : [])]
/** One preview may take this long on a slow computer, with the time the model takes to load. */
const PREVIEW_MS = 60_000

/** 16-bit sound of one channel, as a file the page can play. */
export function wavOf(pcm: Uint8Array, rate: number): Uint8Array {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.byteLength, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.byteLength, 40)
  return Buffer.concat([head, pcm])
}

/** The helper while a call lasts. Sound goes through its pipes only, never to a file. */
export interface SpeechProgram {
  hear(pcm: Uint8Array): void
  forget(): void
  speak(id: number, text: string): void
  hush(): void
  close(): void
}

/** Voices and hearing for calls: what is chosen, what is downloaded, and the requests of the Settings page. */
export class Speech {
  readonly models: SpeechModels

  constructor(options: { windows: () => (BrowserWindow | null)[]; trusted: (event: IpcMainInvokeEvent) => boolean }) {
    const helper = helperPath()
    // Large and made again by a download, so not in the folder that Windows copies between computers.
    const home = process.platform === 'win32' && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ghost-bot') : app.getPath('userData')
    this.models = new SpeechModels({
      folder: join(home, 'speech-models'), choiceFile: join(app.getPath('userData'), 'speech.json'), available: Boolean(helper) && existsSync(helper),
      fetch: (url, init) => net.fetch(url, init),
      unpack: (archive, folder, signal) => new Promise((resolve, reject) => {
        execFile(helper, ['--unpack', archive, '--to', folder], { signal, windowsHide: true }, error => { if (error) reject(error); else resolve() })
      }),
      changed: view => { for (const window of options.windows()) this.tell(window, view) },
    })
    const handle = (name: string, run: (raw: unknown) => unknown) => ipcMain.handle('ghost:speech:' + name, (event, raw) => {
      if (!options.trusted(event)) throw new Error('Speech request unauthorized')
      return run(raw)
    })
    handle('view', () => this.models.view())
    handle('choose', raw => { this.models.choose(ChooseSpeechSchema.parse(raw)) })
    handle('cancel', raw => { this.models.cancel(SpeechPackSchema.parse(raw)) })
    handle('remove', raw => this.models.remove(SpeechPackSchema.parse(raw)))
    handle('preview', raw => this.preview(VoiceIdSchema.parse(raw)))
  }

  /** Null when nothing is chosen, or it is not downloaded yet. */
  open(tell: (sound: CallSound) => void): SpeechProgram | null {
    const ready = this.models.ready(), voice = VOICES.find(each => each.id === ready?.voice)
    if (!ready || !voice) return null
    return this.start(voice, ready.hearing, tell)
  }

  /** One sentence by a program of its own. The one before ends, so two are never made at once. */
  private async preview(id: VoiceId): Promise<SpeechPreview | null> {
    this.trying?.()
    if (!this.models.speaks(id)) return this.models.sample(id)
    const voice = VOICES.find(each => each.id === id)!
    return new Promise((resolve, reject) => {
      const end = (work: () => void) => { clearTimeout(late); if (this.trying === stop) this.trying = null; program.close(); work() }
      const stop = this.trying = () => end(() => resolve(null))
      const late = setTimeout(() => end(() => reject(new Error('This voice took too long to start.'))), PREVIEW_MS)
      const program = this.start(voice, 'none', sound => {
        if (sound.kind === 'ready') program.speak(1, TRY[voice.language])
        else if (sound.kind === 'failed') end(() => reject(new Error(sound.message)))
        else if (sound.kind === 'spoken') end(() => sound.pcm ? resolve({ wav: wavOf(sound.pcm, sound.rate), atSpeed: true }) : reject(new Error('This voice could not say the sample.')))
      })
    })
  }
  private trying: (() => void) | null = null

  private start(voice: Voice, hearing: 'light' | 'accurate' | 'none', tell: (sound: CallSound) => void): SpeechProgram {
    const child = spawn(helperPath(), ['--models', this.models.folder, '--language', voice.language, ...speaker(voice), '--hearing', hearing],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    let closed = false
    const fail = (message: string) => { if (!closed) { closed = true; tell({ kind: 'failed', message }) } }
    createInterface({ input: child.stdout }).on('line', line => {
      const sound = closed ? null : soundOf(line)
      if (sound?.kind === 'failed') fail(sound.message)
      else if (sound) tell(sound)
    })
    child.on('error', () => fail('The program that hears and speaks did not start.'))
    child.on('exit', () => fail('The program that hears and speaks stopped.'))
    child.stdin.on('error', () => { /* it left: `exit` says so */ })
    const send = (value: object) => { if (!closed) child.stdin.write(JSON.stringify(value) + '\n') }
    return {
      hear: pcm => send({ op: 'audio', pcm: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64') }),
      forget: () => send({ op: 'clear' }),
      speak: (id, text) => send({ op: 'speak', id, text, speed: this.models.speed }),
      hush: () => send({ op: 'hush' }),
      close: () => { closed = true; child.stdin.end(); child.kill() },
    }
  }

  private tell(window: BrowserWindow | null, view: SpeechView): void {
    if (window && !window.isDestroyed()) window.webContents.send('ghost:speech:changed', view)
  }

  close(): void { this.trying?.(); this.models.close() }
}
