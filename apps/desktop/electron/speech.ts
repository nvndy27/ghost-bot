import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, ipcMain, net, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { ChooseSpeechSchema, SpeechPackSchema, type SpeechView } from '@ghost-bot/shared-types/speech'
import { SpeechModels } from './speech-models.js'

/** The program that hears and speaks; part of the Windows app only. */
const helperPath = (): string => process.env.GHOST_BOT_SPEECH_HELPER
  || (process.platform === 'win32' && app.isPackaged ? join(process.resourcesPath, 'speech-helper', 'ghost-speech-helper.exe') : '')

/** Voices and hearing for calls: what is chosen, what is downloaded, and the requests of the Settings page. */
export class Speech {
  readonly models: SpeechModels

  constructor(options: { main: () => BrowserWindow | null; trusted: (event: IpcMainInvokeEvent) => boolean }) {
    const helper = helperPath()
    // Large and made again by a download, so not in the folder that Windows copies between computers.
    const home = process.platform === 'win32' && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ghost-bot') : app.getPath('userData')
    this.models = new SpeechModels({
      folder: join(home, 'speech-models'), choiceFile: join(app.getPath('userData'), 'speech.json'), available: Boolean(helper) && existsSync(helper),
      fetch: (url, init) => net.fetch(url, init),
      unpack: (archive, folder, signal) => new Promise((resolve, reject) => {
        execFile(helper, ['--unpack', archive, '--to', folder], { signal, windowsHide: true }, error => { if (error) reject(error); else resolve() })
      }),
      changed: view => this.tell(options.main(), view),
    })
    const handle = (name: string, run: (raw: unknown) => unknown) => ipcMain.handle('ghost:speech:' + name, (event, raw) => {
      if (!options.trusted(event)) throw new Error('Speech request unauthorized')
      return run(raw)
    })
    handle('view', () => this.models.view())
    handle('choose', raw => { this.models.choose(ChooseSpeechSchema.parse(raw)) })
    handle('cancel', raw => { this.models.cancel(SpeechPackSchema.parse(raw)) })
    handle('remove', raw => this.models.remove(SpeechPackSchema.parse(raw)))
  }

  private tell(window: BrowserWindow | null, view: SpeechView): void {
    if (window && !window.isDestroyed()) window.webContents.send('ghost:speech:changed', view)
  }

  close(): void { this.models.close() }
}
