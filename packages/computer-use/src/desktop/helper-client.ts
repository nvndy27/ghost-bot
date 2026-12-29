import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import type { InstalledApp } from './apps.ts'
import type { Act } from './command.ts'
import { HelperError, type AppWindow, type DesktopHelper, type HelperErrorCode, type HelperEvent, type Picture } from './contracts.ts'
import { normalizeKeys, type ElementInfo } from './risk.ts'

/** The longest side of a picture sent to a model. */
export const PICTURE_EDGE = 1280
const STEP_MS = 10_000

const Window = z.object({ hwnd: z.number().int(), pid: z.number().int(), exe: z.string().min(1), app: z.string(), title: z.string(),
  elevated: z.boolean(), own: z.boolean(), ghost: z.boolean().default(false) })
const App = z.object({ id: z.string().min(1).max(1000), name: z.string().min(1).max(200) })
const Shot = z.object({ id: z.number().int(), hwnd: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive(), png: z.string(),
  screen: z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }) })
const Control = z.object({ name: z.string(), role: z.string(), password: z.boolean() })
const Event = z.discriminatedUnion('event', [
  z.object({ event: z.literal('stopped') }),
  z.object({ event: z.literal('user_input'), kind: z.enum(['move', 'press']), own: z.boolean() }),
  z.object({ event: z.literal('hotkey'), name: z.enum(['open', 'mute']), state: z.enum(['down', 'held', 'up']) }),
  z.object({ event: z.literal('locked') }),
])
const CODES: HelperErrorCode[] = ['stale_epoch', 'user_active', 'wrong_window', 'own_window', 'elevated', 'changed', 'window_gone', 'bad_request', 'partial', 'failed']

/** An app the bot opens gets the helper's own environment, and these would change what it does or tell it too much. */
const ownEnv = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:ELECTRON_|GHOST_|NODE_|npm_|CHROME_|VITE_)/i.test(name)))

interface Waiting { act: boolean; resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }

export interface HelperOptions {
  command: string
  args?: string[]
  /** Ghost Bot's own processes: their windows can never be clicked or typed into, except `mainWindow`. */
  ownPids: number[]
  mainWindow?: number | undefined
  pictureEdge?: number
  onLine?: (line: Record<string, unknown>) => void
}

/** Starts ghost-computer-helper and speaks its one-JSON-per-line protocol. */
export class HelperClient implements DesktopHelper {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly waiting = new Map<number, Waiting>()
  private readonly listeners = new Set<(event: HelperEvent) => void>()
  private readonly edge: number
  private nextId = 0
  private latest: Picture | null = null
  private gone = false

  private constructor(options: HelperOptions) {
    this.edge = options.pictureEdge ?? PICTURE_EDGE
    this.child = spawn(options.command, [...(options.args ?? []), ...options.ownPids.flatMap(pid => ['--own-pid', String(pid)]),
      ...(options.mainWindow ? ['--main-window', String(options.mainWindow)] : [])],
      { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: ownEnv() })
    this.child.stdin.on('error', () => {})
    this.child.stderr.resume()
  }

  /** Resolves once it can capture and hears Esc; without either it does not run at all. */
  static start(options: HelperOptions): Promise<HelperClient> {
    const client = new HelperClient(options)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail('Computer use did not start in time.'), 20_000)
      const fail = (message: string) => { clearTimeout(timer); void client.close(); reject(new HelperError('failed', message)) }
      client.child.once('error', () => fail('Computer use could not start on this computer.'))
      client.child.once('close', code => {
        clearTimeout(timer)
        client.lost()
        reject(new HelperError('failed', code === 3 ? 'Another program stops Ghost Bot from hearing Esc, so Computer use is off.' : 'Computer use could not start on this computer.'))
      })
      createInterface({ input: client.child.stdout }).on('line', line => {
        let value: unknown
        try { value = JSON.parse(line) } catch { return }
        if (!value || typeof value !== 'object') return
        const message = value as Record<string, unknown>
        options.onLine?.(message)
        if (message.event === 'ready') { clearTimeout(timer); resolve(client) }
        else if (message.event === 'unavailable') fail('Windows cannot give Ghost Bot a picture of an app on this computer.')
        else client.read(message)
      })
    })
  }

  private read(message: Record<string, unknown>): void {
    const event = Event.safeParse(message)
    if (event.success) { for (const listener of [...this.listeners]) listener(event.data); return }
    const waiting = typeof message.id === 'number' ? this.waiting.get(message.id) : undefined
    if (!waiting) return
    this.waiting.delete(message.id as number)
    clearTimeout(waiting.timer)
    if (message.ok === true) return waiting.resolve(message.result)
    const code = CODES.find(known => known === message.error) ?? 'failed'
    const said = typeof message.message === 'string' && message.message.trim() ? message.message.trim().slice(0, 300) : code
    waiting.reject(new HelperError(code, said))
  }

  private lost(): void {
    if (this.gone) return
    this.gone = true
    for (const { act, reject, timer } of this.waiting.values()) {
      clearTimeout(timer)
      reject(new HelperError(act ? 'uncertain' : 'failed', act ? 'uncertain' : 'Computer use closed.'))
    }
    this.waiting.clear()
    for (const listener of [...this.listeners]) listener({ event: 'exit' })
  }

  request(op: string, body: object = {}, ms = STEP_MS): Promise<unknown> {
    if (this.gone) return Promise.reject(new HelperError('failed', 'Computer use closed.'))
    const id = ++this.nextId
    const act = op === 'act'
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new HelperError(act ? 'uncertain' : 'failed', act ? 'uncertain' : 'Computer use did not answer.'))
      }, ms)
      this.waiting.set(id, { act, resolve, reject, timer })
      this.child.stdin.write(JSON.stringify({ id, op, ...body }) + '\n')
    })
  }

  private async ask<T>(schema: z.ZodType<T>, op: string, body: object = {}): Promise<T> {
    const parsed = schema.safeParse(await this.request(op, body))
    if (!parsed.success) throw new HelperError('failed', 'Computer use gave an answer Ghost Bot does not understand.')
    return parsed.data
  }

  foreground(): Promise<AppWindow | null> { return this.ask(Window.nullable(), 'foreground') }
  windows(): Promise<AppWindow[]> { return this.ask(z.array(Window), 'windows') }
  async focus(hwnd: number): Promise<void> { await this.request('focus', { hwnd }) }
  apps(): Promise<InstalledApp[]> { return this.ask(z.array(App), 'apps') }
  async open(id: string, epoch: number): Promise<void> { await this.request('open', { app: id, epoch }, 20_000) }
  async capture(hwnd: number): Promise<Picture> {
    const shot = await this.ask(Shot, 'capture', { hwnd, longest: this.edge })
    this.latest = { ...shot, png: Buffer.from(shot.png, 'base64') }
    return this.latest
  }
  inspect(hwnd: number, at?: { x: number; y: number }): Promise<ElementInfo | null> {
    return this.ask(Control.nullable(), 'inspect', { hwnd, ...(at ? { at, picture: this.latest?.id ?? 0 } : {}) })
  }
  async act(act: Act, picture: Picture, epoch: number): Promise<void> {
    const body = act.action === 'click' ? { action: 'click', x: act.x, y: act.y, right: act.button === 'right', double: act.double }
      : act.action === 'type' ? { action: 'type', text: act.text }
        : act.action === 'key' ? { action: 'key', keys: normalizeKeys(act.keys) ?? '' }
          : act.action === 'scroll' ? { action: 'scroll', x: act.x, y: act.y, dx: act.dx, dy: act.dy }
            : { action: 'drag', x: act.x, y: act.y, toX: act.toX, toY: act.toY }
    // Typing takes its time: about 15 ms a letter, more on a busy computer.
    await this.request('act', { epoch, hwnd: picture.hwnd, picture: picture.id, act: body }, STEP_MS + (act.action === 'type' ? act.text.length * 60 : 0))
  }
  async resume(): Promise<number> { return (await this.ask(z.object({ epoch: z.number().int() }), 'resume')).epoch }
  async hold(): Promise<void> { await this.request('hold') }
  async halt(): Promise<void> { await this.request('halt') }
  async listen(open: boolean, mute: boolean): Promise<void> { await this.request('listen', { open, mute }) }
  onEvent(listener: (event: HelperEvent) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  get pid(): number | undefined { return this.child.pid }
  /** Closing its input makes it let go of everything and leave; it is only killed if it does not. */
  close(): Promise<void> {
    if (this.child.exitCode !== null || this.child.signalCode !== null || !this.child.pid) return Promise.resolve()
    return new Promise(resolve => {
      const timer = setTimeout(() => this.child.kill(), 2000)
      this.child.once('close', () => { clearTimeout(timer); resolve() })
      this.child.stdin.end()
    })
  }
}
