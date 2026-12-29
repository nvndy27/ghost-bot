import { app, globalShortcut, ipcMain, screen, session, shell, type BrowserWindow } from 'electron'
import { CallAskSchema, CallNoteSchema, CallOrderSchema, CallShownSchema, CallSizeSchema, type CallAnswer, type CallBot, type CallOrder, type CallShown, type CallSize, type CallSound } from '@ghost-bot/shared-types/call'
import { DesktopModelRefSchema, DesktopProviderSchema, type DesktopModelRef } from '@ghost-bot/shared-types/desktop-control'
import { BotRecordSchema, BotsListResponseSchema, type BotRecord } from '@ghost-bot/shared-types/ipc'
import { z } from 'zod'
import { CallChat } from './call-chat.js'
import { floating, type ComputerBar, type ComputerBarOptions } from './computer-bar.js'
import { callBounds } from './computer-place.js'
import { KeptModes, modelPatch, readModels, RUNTIMES } from './provider-models.js'
import type { Speech, SpeechProgram } from './speech.js'

export const MUTE_KEY = 'Control+Alt+M'
const id = z.string().min(1).max(200)
const pcm = z.instanceof(Uint8Array).refine(value => value.byteLength > 0 && value.byteLength <= 64_000 && value.byteLength % 2 === 0)
const botOf = ({ id, name, avatar, runtimeId, modelId }: BotRecord): CallBot => ({ id, name, avatar, runtimeId, modelId })
export interface CallsOptions extends Pick<ComputerBarOptions, 'query' | 'main' | 'load' | 'trusted' | 'guard' | 'preloads'> {
  speech: Speech
  computer: () => ComputerBar | null
}

/** One call at a time, in a window of its own that stays over the other apps. The window has the microphone and the speakers;
 *  the words go to the bot's ordinary chat from here. */
export class Calls {
  private readonly options: CallsOptions
  private card: BrowserWindow | null = null
  private bot: CallBot | null = null
  private shown: CallShown | null = null
  private program: SpeechProgram | null = null
  private chat: CallChat | null = null
  private size: CallSize = { width: 424, height: 220, corner: false }
  private kept: { middle: number; bottom: number } | undefined
  private inChat = false
  private readonly modes = new KeptModes()
  /** When the voice of this call was first there. */
  private since: number | null = null
  private closed = false

  constructor(options: CallsOptions) {
    this.options = options
    const { trusted, main } = options
    const handle = (name: string, from: () => BrowserWindow | null, run: (raw: unknown) => unknown) => ipcMain.handle('ghost:call:' + name, (event, raw) => {
      if (this.closed || !trusted(event, from())) throw new Error('Call request unauthorized')
      return run(raw)
    })
    const on = (name: string, from: () => BrowserWindow | null, run: (raw: unknown) => void) => ipcMain.on('ghost:call:' + name, (event, raw) => { if (!this.closed && trusted(event, from())) run(raw) })
    const card = () => this.card
    handle('available', main, () => this.can())
    handle('start', main, raw => this.start(id.parse(raw)))
    handle('order', main, raw => { this.order(CallOrderSchema.parse(raw)) })
    handle('state', main, () => this.shown)
    on('in-chat', main, raw => { this.inChat = z.boolean().parse(raw); this.place() })

    handle('bot', card, () => this.bot)
    handle('models', card, raw => readModels(options.query, DesktopProviderSchema.parse(raw)))
    handle('pick-model', card, raw => this.pickModel(DesktopModelRefSchema.parse(raw)))
    handle('connect', card, () => this.connect())
    handle('ask', card, raw => { void this.talk().ask(CallAskSchema.parse(raw)) })
    on('note', card, raw => { const { botId, text } = CallNoteSchema.parse(raw); void this.talk().note(botId, text) })
    handle('stop-answer', card, () => this.chat?.stop())
    on('hear', card, raw => this.program?.hear(pcm.parse(raw)))
    on('forget', card, () => this.program?.forget())
    on('speak', card, raw => { const { id, text } = z.strictObject({ id: z.number().int(), text: z.string().min(1).max(2000) }).parse(raw); this.program?.speak(id, text) })
    on('hush', card, () => this.program?.hush())
    on('show', card, raw => { this.shown = CallShownSchema.parse(raw); this.tellMain(); this.place() })
    on('over', card, () => this.over())
    on('close', card, () => { this.over(); this.card?.destroy() })
    on('resize', card, raw => {
      const size = CallSizeSchema.parse(raw)
      // The corner is another place, not the one the card was moved to.
      if (size.corner !== this.size.corner) this.kept = undefined
      this.size = size
      this.place()
    })
    on('open-ghost-bot', card, raw => {
      const window = this.main()
      if (!window) return
      if (window.isMinimized()) window.restore()
      window.show(); window.focus()
      window.webContents.send('ghost:call:show-bot', id.parse(raw))
    })
    on('microphone-settings', card, () => { if (process.platform === 'win32') void shell.openExternal('ms-settings:privacy-microphone') })

    app.on('browser-window-focus', this.look)
    app.on('browser-window-blur', this.look)
    // Only the window of a call may hear. Everything else stays as it was.
    session.defaultSession.setPermissionRequestHandler((contents, permission, answer) => answer(permission !== 'media' || this.isCard(contents)))
    session.defaultSession.setPermissionCheckHandler((contents, permission) => permission !== 'media' || this.isCard(contents))
  }

  /** For the floating bar: the task of this bot is shown here. */
  get now(): { window: BrowserWindow | null; botId: string | null } { return { window: this.card, botId: this.shown?.botId ?? null } }
  /** The key of the floating bar brings the call back to the front. */
  reveal(): boolean {
    if (!this.shown || !this.card || this.card.isDestroyed()) return false
    this.order('show')
    this.card.showInactive()
    return true
  }

  private readonly look = (): void => { this.place() }
  private isCard(contents: Electron.WebContents | null): boolean { return contents !== null && this.card !== null && !this.card.isDestroyed() && contents === this.card.webContents }
  private main(): BrowserWindow | null { const window = this.options.main(); return window && !window.isDestroyed() ? window : null }
  private tellMain(): void { this.main()?.webContents.send('ghost:call:shown', this.shown) }
  private send(name: string, value: unknown): void { if (this.card && !this.card.isDestroyed()) this.card.webContents.send('ghost:call:' + name, value) }

  can(): boolean { return this.options.speech.models.view().available }

  /** The bot's own model, as if it was chosen in its chat: calls and typed messages are one conversation. */
  private async pickModel(model: DesktopModelRef): Promise<CallBot> {
    const { query } = this.options, { bot } = this
    if (!bot) throw new Error('This bot is not there any more.')
    const [catalog, found] = await Promise.all([readModels(query, model.provider), this.find(bot.id)])
    const changed = await query(`/bots/${encodeURIComponent(bot.id)}`, BotRecordSchema, { method: 'PATCH', body: modelPatch(found, model, catalog, this.modes.leave(found, RUNTIMES[model.provider])) })
    this.modes.arrive(changed)
    this.main()?.webContents.send('ghost:call:bot-changed', changed)
    return this.bot = botOf(changed)
  }
  private async find(botId: string): Promise<BotRecord> {
    const { bots } = await this.options.query('/bots', BotsListResponseSchema)
    const found = bots.find(bot => bot.id === botId)
    if (!found) throw new Error('This bot is not there any more.')
    return found
  }

  async start(botId: string): Promise<void> {
    // A second call would need a second pair of ears.
    if (this.shown) { this.reveal(); return }
    if (!this.can()) throw new Error('Calls work in the Windows app only.')
    this.bot = botOf(await this.find(botId))
    if (!this.card || this.card.isDestroyed()) {
      this.kept = undefined
      const card = this.card = floating(this.options, 'call-preload.cjs', callBounds(this.area(), this.size), { title: 'Ghost Bot call' })
      card.on('moved', () => {
        const { x, y, width, height } = card.getBounds()
        this.kept = { middle: x + width / 2, bottom: y + height }
      })
      card.webContents.on('render-process-gone', () => card.destroy())
      card.on('closed', () => { if (this.card === card) this.card = null; this.over() })
      await this.options.load(card)
      if (card.isDestroyed()) return
    } else this.send('call', this.bot)
    this.place()
    this.card?.showInactive()
  }

  private area() { return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea }

  /** Hidden only while its strip is in front of the person, and nothing waits for a button. It is never hidden without the strip. */
  private place(): void {
    const { card } = this
    if (!card || card.isDestroyed()) return
    const area = card.isVisible() ? screen.getDisplayMatching(card.getBounds()).workArea : this.area()
    card.setBounds(callBounds(area, this.size, this.kept))
    const main = this.main()
    const seen = this.inChat && this.shown !== null && !this.shown.waits && main !== null && main.isFocused()
    if (seen) card.hide()
    else if (this.shown && !card.isVisible()) card.showInactive()
  }

  private order(order: CallOrder): void { this.send('order', order) }

  private connect(): void {
    this.program?.close()
    const tell = (sound: CallSound) => this.send('sound', sound)
    this.program = this.options.speech.open(tell)
    if (!this.program) throw new Error('Choose a voice first.')
    this.since ??= Date.now()
    if (!globalShortcut.isRegistered(MUTE_KEY) && !globalShortcut.register(MUTE_KEY, () => this.order('mute'))) console.error('Another program uses Ctrl Alt M, so it does not mute calls.')
  }

  private talk(): CallChat {
    return this.chat ??= new CallChat({
      query: this.options.query, tell: (answer: CallAnswer) => this.send('answer', answer),
      said: at => this.main()?.webContents.send('ghost:call:said', at),
      canUseComputer: async botId => await this.options.computer()?.canUse(botId) ?? false,
      useComputer: async (botId, task) => {
        const computer = this.options.computer()
        if (!computer) throw new Error('Computer use is off.')
        await computer.startFor(botId, task)
      },
    })
  }

  /** The voice ends; what the bot does goes on. */
  private over(): void {
    this.program?.close()
    this.program = null
    this.chat?.close(this.since === null ? 0 : Date.now() - this.since)
    this.chat = null
    this.since = null
    globalShortcut.unregister(MUTE_KEY)
    if (this.shown) { this.shown = null; this.tellMain() }
  }

  close(): void {
    if (this.closed) return
    this.over()
    this.closed = true
    app.off('browser-window-focus', this.look)
    app.off('browser-window-blur', this.look)
    this.card?.destroy()
  }
}
