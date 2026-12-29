import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, globalShortcut, ipcMain, screen, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { DesktopCommandSchema, DesktopGrantsSchema, DesktopHistorySchema, DesktopProviderSchema, DesktopSessionSchema, DesktopStatusSchema, DesktopWatchSchema, RevokeAppSchema,
  StartDesktopSchema, type StartDesktop, type DesktopCatalog, type DesktopProvider, type DesktopSessionView, type OverlayView, type ScreenBox } from '@ghost-bot/shared-types/desktop-control'
import { AntigravityStatusSchema, BotsListResponseSchema, ClaudePlanStatusSchema, RuntimeSnapshotSchema } from '@ghost-bot/shared-types/ipc'
import { z } from 'zod'
import { barBounds, overlayView, type BarPlace } from './computer-place.js'

type Query = <T>(path: string, schema: z.ZodType<T>, options?: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number }) => Promise<T>
export interface ComputerBarOptions {
  query: Query
  main: () => BrowserWindow | null
  /** The window of a call, which shows the task of the bot it is with. */
  call: () => { window: BrowserWindow | null; botId: string | null }
  /** Shows that call instead of the bar. False when there is none. */
  showCall: () => boolean
  /** The same page as the main window; its bridge says which part it draws. */
  load: (window: BrowserWindow) => Promise<void>
  /** Whether a request comes from the untouched page of this window. */
  trusted: (event: IpcMainInvokeEvent | IpcMainEvent, window: BrowserWindow | null) => boolean
  /** A page may not open windows or go elsewhere. */
  guard: (window: BrowserWindow) => void
  preloads: string
  placesFile: string
}

/** A see-through window without a frame that stays over the other apps. */
export function floating(options: Pick<ComputerBarOptions, 'preloads' | 'guard'>, preload: string, bounds: ScreenBox, more: Electron.BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    ...bounds, show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, title: 'Ghost Bot Computer use', ...more,
    webPreferences: { preload: join(options.preloads, preload), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false },
  })
  window.setAlwaysOnTop(true, 'screen-saver')
  window.setMenu(null)
  options.guard(window)
  return window
}

export const OPEN_KEY = 'Control+Alt+G'
const Places = z.record(z.string(), z.object({ x: z.number(), bottom: z.number() }))
const id = z.string().min(1).max(200)

/** The floating bar and what is drawn over the app a bot uses. Both are windows of their own, so they stay when the main window is minimized;
 *  the helper knows their process and never clicks them. */
export class ComputerBar {
  private readonly options: ComputerBarOptions
  private bar: BrowserWindow | null = null
  private overlay: BrowserWindow | null = null
  private session: DesktopSessionView | null = null
  private bots: { id: string; name: string; avatar: unknown; runtimeId: string; modelId: string }[] = []
  private height = 80
  private notes = true
  private closed = false
  private watching = false
  private inside = false
  private places: Record<string, BarPlace> = {}
  private openFor: string | null = null

  constructor(options: ComputerBarOptions) {
    this.options = options
    try { this.places = Places.parse(JSON.parse(readFileSync(options.placesFile, 'utf8'))) } catch { /* the usual place */ }
    this.register()
  }

  private post<T>(path: string, schema: z.ZodType<T>, body: unknown = {}, timeoutMs?: number): Promise<T> {
    return this.options.query('/desktop-control/' + path, schema, { method: 'POST', body, ...(timeoutMs ? { timeoutMs } : {}) })
  }

  /** The key works only where a bot can use the computer; another program may hold it already. */
  async begin(): Promise<void> {
    const { available } = await this.post('status', DesktopStatusSchema)
    if (!available || this.closed) return
    if (!globalShortcut.register(OPEN_KEY, () => void this.toggle())) console.error('Another program uses Ctrl Alt G, so it does not open Computer use.')
    this.watching = true
    void this.watch()
  }

  private register(): void {
    const handle = (name: string, run: (raw: unknown) => unknown, barOnly = false) => ipcMain.handle('ghost:desktop-control:' + name, (event, raw) => {
      const { trusted, main, call } = this.options
      if (this.closed || !(trusted(event, this.bar) || (!barOnly && (trusted(event, main()) || trusted(event, call().window))))) throw new Error('Computer use request unauthorized')
      return run(raw)
    })
    handle('status', () => this.post('status', DesktopStatusSchema))
    // The helper may take ten seconds on its first start, while the virus scanner looks at it.
    handle('start', raw => this.start(StartDesktopSchema.parse(raw)))
    handle('command', async raw => (await this.post('command', z.object({ accepted: z.boolean() }), DesktopCommandSchema.parse(raw))).accepted)
    handle('grants', async () => (await this.post('grants', DesktopGrantsSchema)).grants)
    handle('revoke', async raw => (await this.post('grants/revoke', z.object({ revoked: z.boolean() }), RevokeAppSchema.parse(raw))).revoked)
    handle('history', async raw => (await this.post('history', DesktopHistorySchema, { botId: id.parse(raw), limit: 20 })).sessions)
    handle('session', () => this.session)
    handle('open', async raw => { this.openFor = id.parse(raw); await this.show() })
    handle('notes', raw => { this.notes = z.boolean().parse(raw); this.draw() })
    handle('bots', () => this.readBots(), true)
    handle('models', raw => this.readModels(DesktopProviderSchema.parse(raw)), true)
    handle('opened-for', () => this.openFor, true)

    const on = (name: string, run: (raw: unknown) => void) => ipcMain.on('ghost:desktop-control:' + name, (event, raw) => { if (!this.closed && this.options.trusted(event, this.bar)) run(raw) })
    on('resize', raw => { this.height = z.number().min(0).max(2000).parse(raw); this.place() })
    on('hide', () => this.bar?.hide())
    on('open-ghost-bot', raw => {
      const main = this.options.main()
      if (!main || main.isDestroyed()) return
      if (main.isMinimized()) main.restore()
      main.show(); main.focus()
      main.webContents.send('ghost:desktop-control:show-bot', id.parse(raw))
    })
  }

  private start(input: StartDesktop): Promise<DesktopSessionView> {
    return this.post('start', DesktopSessionSchema, { ...input, mainWindow: this.mainWindow() }, 20_000)
  }
  /** For a call: whether this bot can work in the apps on the screen, and a task that was said. */
  async canUse(botId: string): Promise<boolean> {
    const { available, bots } = await this.post('status', DesktopStatusSchema)
    return available && bots.some(bot => bot.botId === botId && bot.provider && !bot.problem)
  }
  async startFor(botId: string, task: string): Promise<void> { await this.start({ botId, task }) }

  /** The windows that show the task of a bot. */
  private get shows(): BrowserWindow[] {
    return [this.options.main(), this.bar, this.options.call().window].filter((window): window is BrowserWindow => window !== null && !window.isDestroyed())
  }

  /** Windows' number for the main window. The bar and the drawing are never given to a bot. */
  private mainWindow(): number | undefined {
    const main = this.options.main()
    if (process.platform !== 'win32' || !main || main.isDestroyed()) return undefined
    const handle = main.getNativeWindowHandle()
    return Number(handle.length >= 8 ? handle.readBigUInt64LE() : handle.readUInt32LE())
  }

  /** The bot may press something in the main window now. Not while it waits for Continue, or for an answer after which it looks again. */
  get usesGhostBot(): boolean { return this.session !== null && this.session.ghost && ['working', 'held', 'approval'].includes(this.session.phase) }

  private async readBots() {
    const { bots } = await this.options.query('/bots', BotsListResponseSchema)
    this.bots = bots.map(({ id, name, avatar, runtimeId, modelId }) => ({ id, name, avatar, runtimeId, modelId }))
    return this.bots
  }

  /** The same lists the chat's model menu has. */
  private async readModels(provider: DesktopProvider): Promise<DesktopCatalog> {
    const { query } = this.options
    if (provider === 'codex') {
      const { status, authStatus, detail, models } = await query('/runtime/snapshot', RuntimeSnapshotSchema, { timeoutMs: 25_000 })
      return { ready: status === 'available' && authStatus === 'connected', detail, models: models.map(({ id, label }) => ({ id, label })) }
    }
    const { ready, detail, models } = provider === 'claude' ? await query('/claude-plan/status', ClaudePlanStatusSchema, { timeoutMs: 20_000 })
      : await query('/antigravity/status', AntigravityStatusSchema, { timeoutMs: 90_000 })
    return { ready, detail, models: models.map(({ id, label }) => ({ id, label })) }
  }

  private window(preload: string, bounds: ScreenBox, more: Electron.BrowserWindowConstructorOptions): BrowserWindow {
    return floating(this.options, preload, bounds, more)
  }

  private async toggle(): Promise<void> {
    if (this.options.showCall()) return
    // Hiding it never stops a bot: Esc twice and the main window still do.
    if (this.bar && !this.bar.isDestroyed() && this.bar.isVisible() && this.bar.isFocused()) return this.bar.hide()
    await this.show()
  }

  private async show(): Promise<void> {
    if (this.closed) return
    if (!this.bar || this.bar.isDestroyed()) {
      const bar = this.window('bar-preload.cjs', barBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, this.height), {})
      this.bar = bar
      // Dragged by the person; `place` moves it too, but not with the mouse.
      bar.on('moved', () => this.keepPlace())
      bar.on('closed', () => { if (this.bar === bar) this.bar = null })
      await this.options.load(bar)
      if (bar.isDestroyed()) return
    }
    if (!this.bar.isVisible()) this.place(true)
    this.bar.webContents.send('ghost:desktop-control:opened', this.openFor)
    this.bar.show()
    this.bar.focus()
  }

  private place(underCursor = false): void {
    const bar = this.bar
    if (!bar || bar.isDestroyed()) return
    const display = underCursor ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) : screen.getDisplayMatching(bar.getBounds())
    bar.setBounds(barBounds(display.workArea, this.height, this.places[display.id]))
  }

  private keepPlace(): void {
    if (!this.bar) return
    const bounds = this.bar.getBounds()
    this.places[screen.getDisplayMatching(bounds).id] = { x: bounds.x, bottom: bounds.y + bounds.height }
    try {
      mkdirSync(dirname(this.options.placesFile), { recursive: true })
      writeFileSync(this.options.placesFile, JSON.stringify(this.places))
    } catch { /* kept for this run only */ }
  }

  private async watch(): Promise<void> {
    let version = -1
    while (this.watching) {
      try {
        const answer = await this.post('watch', DesktopWatchSchema, { after: version }, 30_000)
        if (answer.version === version) continue
        version = answer.version
        const started = answer.session && answer.session.id !== this.session?.id
        this.session = answer.session
        // Without this Chromium tells Windows nothing about its buttons, and every press would have to ask.
        const inside = Boolean(answer.session?.ghost && !['done', 'stopped', 'failed'].includes(answer.session.phase))
        if (inside !== this.inside) { this.inside = inside; app.setAccessibilitySupportEnabled(inside) }
        if (started && !this.bots.some(bot => bot.id === answer.session!.botId)) await this.readBots()
        // A question has to be seen even when the bar was hidden. It does not take the keyboard.
        if (this.session && this.options.call().botId !== this.session.botId && ['app', 'approval', 'question', 'blocked'].includes(this.session.phase) && this.bar && !this.bar.isVisible()) { this.place(true); this.bar.showInactive() }
        for (const window of this.shows) window.webContents.send('ghost:desktop-control:changed', this.session)
        this.draw()
      } catch {
        if (this.watching) await new Promise(resolve => setTimeout(resolve, 1000))
      }
    }
  }

  private draw(): void {
    const { session } = this
    const toDip = (box: ScreenBox) => process.platform === 'win32' ? screen.screenToDipRect(null, { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }) : box
    const area = session?.window ? screen.getDisplayMatching(toDip(session.window)).workArea : null
    const found = this.bots.find(bot => bot.id === session?.botId)
    const view = area && overlayView(session, found ? { id: found.id, name: found.name, avatar: found.avatar } : null, area, this.notes, toDip)
    const at = view?.pointer && area ? { x: view.pointer.x + area.x, y: view.pointer.y + area.y } : null
    for (const window of this.shows) window.webContents.send('ghost:desktop-control:pointer', at)
    if (!view || !area) { this.overlay?.hide(); return }
    void this.over(area, view)
  }

  private async over(area: ScreenBox, view: OverlayView): Promise<void> {
    if (!this.overlay || this.overlay.isDestroyed()) {
      // The mouse goes through it, and it never takes the keyboard.
      const overlay = this.window('overlay-preload.cjs', area, { focusable: false })
      this.overlay = overlay
      overlay.setIgnoreMouseEvents(true)
      overlay.on('closed', () => { if (this.overlay === overlay) this.overlay = null })
      await this.options.load(overlay)
      // It may have ended meanwhile.
      return this.draw()
    }
    if (this.overlay.webContents.isLoading()) return
    this.overlay.setBounds(area)
    this.overlay.webContents.send('ghost:desktop-control:view', view)
    if (!this.overlay.isVisible()) this.overlay.showInactive()
    // An app's open menu is on top as well, and the newest one wins: without this it covers the bot's pointer.
    this.overlay.moveTop()
    this.bar?.moveTop()
    const { window } = this.options.call()
    if (window && !window.isDestroyed()) window.moveTop()
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.watching = false
    globalShortcut.unregister(OPEN_KEY)
    this.overlay?.destroy()
    this.bar?.destroy()
  }
}
