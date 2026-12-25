import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { z } from 'zod'
import { AGENT_CLI_LABELS, ProjectKey, RegistrationResult, TrustChallenge, WorktreeInventory } from '@ghost-bot/shared-types/project-registry'
import {
  FixtureAdmission, WorkspaceTerminalAdmission, Geometry, LeaseKey, SessionId, ShellPreference, Target, TerminalLaunch, type FixtureTargets, type TerminalSession, type RunningAgent,
} from '@ghost-bot/shared-types/terminal-fixture'
import { locateAgentCli } from './agent-cli.js'
import { busyShells, claudeByShell, claudeProcesses, claudeSaved, processTable, shellProcesses, type ProcessInfo } from './agent-running.js'
import { resolveShellPreference } from './terminal-shell-preference.js'
import { Supervisor } from './native-pty/client.cjs'
import { limits, type Frame, type Notice, type Scope } from './native-pty/protocol.cjs'
import { delay, scopeFor, stopScope, unitFor } from './native-pty/scopes.cjs'

const names = ['checkout-a', 'checkout-b'] as const
const opaque = () => randomBytes(16).toString('hex')
const empty = z.strictObject({})
const sessionKey = z.strictObject({ session: SessionId })
const scopeResult = z.strictObject({
  unit: z.string(), group: z.string(), dev: z.string().regex(/^\d+$/), ino: z.string().regex(/^\d+$/),
})

export function createTerminalFixtureRoot() {
  if (process.platform !== 'linux' || !process.getuid?.()) throw new Error('Terminal fixture requires unprivileged Linux')
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'ghost-v23-'))
  const checkouts = join(root, 'checkouts')
  const primary = join(checkouts, names[0])
  mkdirSync(primary, { recursive: true, mode: 0o700 })
  mkdirSync(join(root, 'state'), { mode: 0o700 })
  mkdirSync(join(root, 'git-home'), { mode: 0o700 })
  const git = (...args: string[]) => execFileSync('/usr/bin/git', args, {
    cwd: primary, timeout: 4000, stdio: 'ignore',
    env: {
      PATH: '/usr/bin:/bin', HOME: join(root, 'git-home'), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    },
  })
  git('init', '--object-format=sha1', '-b', 'main', '-q')
  git('commit', '--allow-empty', '-qm', 'Disposable fixture')
  git('worktree', 'add', '-qd', join(checkouts, names[1]), 'HEAD')
  return root
}

type Query = <T>(route: string, schema: z.ZodType<T>, options: {
  method: 'POST'; body: unknown; timeoutMs?: number
}) => Promise<T>
type Owner = {
  root: string
  production?: boolean
  /** Regular profile: shells use the person's own environment and may start an installed agent CLI. */
  userShells?: boolean
  resources: string
  assetManifest: string
  window: () => BrowserWindow | null
  authorized: (event: IpcMainInvokeEvent) => boolean
  epoch: () => number
  query: Query
}
type Entry = {
  view: TerminalSession
  starting: boolean
  admitted: boolean
  scope?: Scope
  supervisor?: Supervisor
  lease?: string
  detaching?: Promise<unknown>
}

export class TerminalFixtureController {
  private readonly owner: Owner
  private targets: FixtureTargets = [
    { label: 'Primary checkout', target: { projectId: '', worktreeId: null } },
    { label: 'Linked worktree', target: { projectId: '', worktreeId: null } },
  ]
  private readonly entries = new Map<string, Entry>()
  private readonly closingProjects = new Set<string>()
  private readonly closing = new Map<string, Promise<boolean>>()
  private readonly launches = new Map<Promise<unknown>, string>()
  private supervisor?: Supervisor
  private selectedShell: ShellPreference = 'bash'
  /** Numbered per kind, so the first Claude pane is "Claude Code 1". */
  private nextTitle(name: string) {
    const next = (this.counts.get(name) ?? 0) + 1
    this.counts.set(name, next)
    return name + ' ' + next
  }
  private get activeShell() {
    let loginShell: string | null = null
    if (this.selectedShell === 'system') {
      try { loginShell = userInfo().shell } catch { /* no OS account lookup available */ }
    }
    return resolveShellPreference(this.selectedShell, loginShell)
  }
  private readonly counts = new Map<string, number>()
  private consentPending = false
  private stopping = false
  private shutdown?: Promise<boolean>
  private reconciliation?: Promise<boolean>

  constructor(owner: Owner) {
    this.owner = owner
  }

  private post<T>(path: string, schema: z.ZodType<T>, body: unknown) {
    const route = this.owner.production ? path.replace('/terminal-fixture/', '/workspace-terminal/') : path
    return this.owner.query(route, schema, { method: 'POST', body, timeoutMs: 6500 })
  }

  async initialize() {
    if (this.owner.production) { this.register(); return }
    const registered: FixtureTargets = []
    for (const [index, checkout] of names.entries()) {
      const { projectId } = await this.post('/project-registry/register-selected', RegistrationResult,
        { path: join(this.owner.root, 'checkouts', checkout) })
      const scope = await this.post('/project-registry/worktrees', WorktreeInventory, { projectId })
      if (scope.kind !== 'git') throw new Error('Fixture checkout inventory unavailable')
      registered.push({ label: index === 0 ? 'Primary checkout' : 'Linked worktree', target: { projectId, worktreeId: scope.worktreeId } })
    }
    this.targets = registered
    this.register()
  }

  private publish(channel: string, value?: unknown) {
    const win = this.owner.window()
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('v23:pty:' + channel, value)
  }

  private entry(id: string) {
    const item = this.entries.get(id)
    if (!item || item.starting) throw new Error('Terminal session unavailable')
    return item
  }

  private checkTarget(target: Target) {
    if (this.owner.production) return
    if (!this.targets.some(({ target: known }) =>
      known.projectId === target.projectId && known.worktreeId === target.worktreeId)) {
      throw new Error('Terminal target is outside the disposable fixture')
    }
  }

  private native() {
    if (!this.supervisor) {
      const supervisor = new Supervisor(process.execPath, this.owner.resources, this.owner.root, this.owner.assetManifest,
        this.owner.production, this.owner.userShells ? homedir() : undefined)
      this.supervisor = supervisor
      supervisor.on('frame', (frame: Frame) => {
        const entry = this.entries.get(frame.session)
        if (!entry) return
        if (frame.kind === 'exit') {
          entry.view.state = 'exited'
          entry.view.detail = frame.signal ? 'Signal ' + frame.signal : 'Exit ' + frame.code
          this.publish('changes')
        }
        if (entry.lease === frame.lease) this.publish('frame', frame)
      })
      supervisor.on('notice', (notice: Notice) => {
        if (!('session' in notice)) return
        const entry = this.entries.get(notice.session)
        if (!entry) return
        if (notice.kind === 'exit') {
          entry.view.state = 'exited'
          entry.view.detail = notice.signal ? 'Signal ' + notice.signal : 'Exit ' + notice.code
          this.publish('changes')
        }
        if (notice.kind === 'closed') {
          if (entry.view.state === 'live') entry.view.state = 'exited'
          if (notice.cleanup === 'uncertain') entry.view.detail = 'Scope cleanup unconfirmed'
          this.publish('changes')
        }
        if ((notice.kind === 'gap' || notice.kind === 'detached') && entry.lease === notice.lease) {
          if (notice.kind === 'detached') entry.lease = undefined
          this.publish('notice', notice)
        }
      })
      supervisor.on('unavailable', (reason: string) => {
        if (this.stopping) return
        // The next terminal starts a new supervisor.
        this.supervisor = undefined
        const lost = this.reconcile([...this.entries.values()].filter(entry => entry.supervisor === supervisor))
        this.reconciliation = Promise.all([this.reconciliation, lost]).then(([before, now]) => before !== false && now)
        const record = () => {
          try {
            writeFileSync(join(app.getPath('logs'), 'terminal-supervisor.log'),
              `${new Date().toISOString()} ${reason}, exit ${supervisor.child.exitCode}\n${supervisor.errors}\n`)
          } catch { /* the log is only for diagnosis */ }
        }
        if (supervisor.child.exitCode === null) supervisor.child.once('close', record)
        else setTimeout(record, 200)
      })
    }
    return this.supervisor
  }

  private async create(target: Target, size: Geometry, guard: () => void, launch?: TerminalLaunch) {
    const agent = launch?.agent
    const program = agent && this.owner.userShells ? locateAgentCli(agent) : undefined
    if (agent && !program) throw new Error(AGENT_CLI_LABELS[agent] + ' is not installed.')
    this.checkTarget(target)
    if ([...this.entries.values()].filter(entry => entry.view.state === 'live').length >= limits.sessions) throw new Error('Close a terminal before opening another')
    const supervisor = this.native()
    const profile = launch?.profile ?? this.activeShell
    const id = opaque()
    const entry: Entry = { view: { id, target, title: this.nextTitle(agent ? AGENT_CLI_LABELS[agent] : 'Terminal'), profile, state: 'live',
      ...(launch?.chat ? { chat: launch.chat } : {}) },
      starting: true, admitted: false, supervisor }
    this.entries.set(id, entry)
    try {
      await supervisor.ready
      guard()
      const admission = await this.post('/terminal-fixture/prepare', this.owner.production ? WorkspaceTerminalAdmission.or(FixtureAdmission) : FixtureAdmission, { session: id, target, profile })
      guard()
      if (Boolean(this.owner.production) !== ('workspacePath' in admission)) throw new Error('Terminal admission mode refused')
      // Keep the starting session discoverable for cleanup even when scope admission fails.
      entry.admitted = true
      const scope = scopeResult.parse(await supervisor.call({ op: 'start', session: id, size, profile, ...admission,
        ...(program ? { program } : {}) }))
      if (scope.unit !== unitFor(id) || (process.platform === 'win32' ? scope.group !== 'windows' : !scope.group.startsWith('/user.slice/') ||
          scope.group.includes('..') || !scope.group.endsWith('/' + scope.unit))) throw new Error('Scope identity unavailable')
      entry.scope = scope
      guard()
      await this.post('/terminal-fixture/release', z.null(), { session: id })
      await supervisor.call({ op: 'release', session: id })
      guard()
      entry.starting = false
      this.publish('changes')
      return entry.view
    } catch (error) {
      await this.post('/terminal-fixture/cancel', z.null(), { session: id }).catch(() => undefined)
      if (!entry.admitted || await this.terminate(entry)) {
        this.entries.delete(id)
      } else {
        entry.view.state = 'disconnected'
        entry.view.detail = 'Launch failed. Scope cleanup unconfirmed.'
        entry.starting = false
      }
      this.publish('changes')
      throw error
    }
  }

  private async attach(id: string, guard: () => void) {
    const entry = this.entry(id)
    if (entry.lease) throw new Error('Terminal already attached')
    const lease = opaque()
    entry.lease = lease
    try {
      await entry.detaching
      guard()
      if (entry.lease !== lease) throw new Error('Attachment changed')
      const response = await this.native().call({ op: 'attach', session: id, lease })
      const { gap, ...resume } = z.strictObject({ gap: z.boolean(), first: z.number().int().positive().optional(),
        shown: z.number().int().nonnegative().optional() }).parse(response)
      guard()
      if (gap && entry.lease === lease) entry.lease = undefined
      return { lease, gap, ...resume }
    } catch (error) {
      this.detach(entry, lease)
      throw error
    }
  }

  private detach(entry: Entry, lease: string) {
    if (entry.lease !== lease) return
    entry.lease = undefined
    const session = entry.view.id
    entry.detaching = (entry.detaching ?? Promise.resolve()).then(() =>
      this.supervisor?.call({ op: 'detach', session, lease }).catch(() => undefined))
    return entry.detaching
  }

  detachAll() {
    for (const entry of this.entries.values()) if (entry.lease) void this.detach(entry, entry.lease)
  }

  private bound(key: LeaseKey) {
    if (this.entry(key.session).lease !== key.lease) throw new Error('Stale terminal attachment')
    return key
  }

  private async trust(target: Target, guard: () => void) {
    this.checkTarget(target)
    const win = this.owner.window()
    if (!win || this.consentPending) throw new Error('Workspace consent unavailable')
    this.consentPending = true
    try {
      const challenge = await this.post('/project-registry/trust/challenge', TrustChallenge, target)
      try {
        guard()
        const result = await dialog.showMessageBox(win, {
          type: 'warning', title: 'Authorize Disposable Workspace',
          message: 'Trust this disposable checkout for human-operated fixture shells?',
          detail: challenge.path + '\nShells inherit your operating-system access. Use synthetic commands only.',
          buttons: ['Cancel', 'Trust for This Session', 'Remember Trust'],
          defaultId: 0, cancelId: 0, noLink: true,
        })
        guard()
        if (result.response !== 1 && result.response !== 2) return false
        await this.post('/project-registry/trust/confirm', z.null(), {
          id: challenge.id, mode: result.response === 2 ? 'remembered' : 'session',
        })
        return true
      } finally {
        await this.post('/project-registry/trust/cancel', z.null(), { id: challenge.id }).catch(() => undefined)
      }
    } finally {
      this.consentPending = false
    }
  }

  // A process never changes parent: read the table once per new session file, or a file left by a dead one would reread it forever.
  private parents = new Map<number, ProcessInfo>()
  private looked = new Set<string>()
  private async runningAgents(): Promise<RunningAgent[]> {
    if (process.platform !== 'win32') return []
    const claudes = await claudeProcesses()
    const live = [...this.entries.values()].filter(entry => !entry.starting && entry.view.state === 'live')
    if (!claudes.length || !live.length) return []
    const fresh = claudes.map(item => item.pid + ':' + item.sessionId).filter(key => !this.looked.has(key))
    if (fresh.length) {
      this.parents = await processTable()
      if (this.parents.size) fresh.forEach(key => this.looked.add(key))
    }
    const shells = await this.shellPids(live)
    return [...claudeByShell([...shells.keys()], claudes, this.parents)]
      .map(([pid, claude]) => ({ terminal: shells.get(pid)!, sessionId: claude.sessionId, cwd: claude.cwd }))
  }

  private async shellPids(entries: Entry[]) {
    const shells = new Map<number, string>()
    for (const entry of entries) {
      const stats = await entry.supervisor?.call({ op: 'stats', session: entry.view.id }).catch(() => undefined) as { pid?: number } | undefined
      if (stats?.pid) shells.set(stats.pid, entry.view.id)
    }
    return shells
  }

  /** The live terminals known to have nothing running in them; null when the system would not say. */
  private async idleSessions(): Promise<string[] | null> {
    const live = [...this.entries.values()].filter(entry => !entry.starting && entry.view.state === 'live')
    const [shells, table] = await Promise.all([this.shellPids(live), shellProcesses()])
    if (!table) return null
    const busy = busyShells([...shells.keys()], table)
    return [...shells].filter(([pid]) => !busy.has(pid)).map(([, session]) => session)
  }

  private register() {
    const register = <T>(name: string, schema: z.ZodType<T>, action: (value: T, guard: () => void) => unknown,
      foreground = false) => {
      ipcMain.handle('v23:pty:' + name, async (event, raw) => {
        const epoch = this.owner.epoch()
        const guard = () => {
          if (this.stopping || epoch !== this.owner.epoch() || !this.owner.authorized(event) ||
              (foreground && !this.owner.window()?.isFocused())) throw new Error('Terminal request unauthorized')
        }
        guard()
        return await action(schema.parse(raw), guard)
      })
    }
    if (!this.owner.production) {
      register('targets', empty, () => this.targets)
      register('trust', Target, (target, guard) => this.trust(target, guard), true)
      register('revoke', Target, (target) => {
        this.checkTarget(target)
        return this.post('/project-registry/trust/revoke', z.null(), ProjectKey.parse({ projectId: target.projectId }))
      })
    }
    register('sessions', empty, () => [...this.entries.values()].filter(entry => !entry.starting).map(entry => entry.view))
    register('agents', empty, () => this.runningAgents())
    register('idle', empty, () => this.idleSessions())
    register('saved', z.string().max(64), id => claudeSaved(id))
    // The page's own write reaches this process a moment after it was made, hence the second flush.
    register('keep', empty, () => {
      const session = this.owner.window()?.webContents.session
      session?.flushStorageData()
      setTimeout(() => session?.flushStorageData(), 250)
    })
    register('profile', empty, () => this.activeShell)
    register('set-profile', ShellPreference, (profile) => { this.selectedShell = profile })
    register('create', z.strictObject({ target: Target, size: Geometry, launch: TerminalLaunch.optional() }), async ({ target, size, launch: options }, guard) => {
      const projectId = target.projectId
      if (this.closingProjects.has(projectId)) throw new Error('Project removal in progress')
      const launch = this.create(target, size, guard, options)
      this.launches.set(launch, projectId)
      try { return await launch } finally { this.launches.delete(launch) }
    }, true)
    register('attach', sessionKey, ({ session }, guard) => this.attach(session, guard))
    register('detach', LeaseKey, ({ session, lease }) => {
      const entry = this.entries.get(session)
      if (entry && !entry.starting) return this.detach(entry, lease)
    })
    register('input', LeaseKey.extend({ text: z.string().max(limits.input).refine(text => Buffer.byteLength(text) <= limits.input) }),
      ({ session, lease, text }) => this.native().call({ op: 'input', ...this.bound({ session, lease }), text }))
    register('resize', LeaseKey.extend({ size: Geometry }),
      ({ session, lease, size }) => this.native().call({ op: 'resize', ...this.bound({ session, lease }), size }))
    register('ack', LeaseKey.extend({ seq: z.number().int().positive() }),
      ({ session, lease, seq }) => this.native().call({ op: 'ack', ...this.bound({ session, lease }), seq }))
    register('rename', sessionKey.extend({ title: z.string().trim().min(1).max(100).regex(/^[^\p{Cc}\p{Bidi_Control}]+$/u) }),
      ({ session, title }) => { this.entry(session).view.title = title; this.publish('changes') })
    register('close', sessionKey, async ({ session }) => { await this.closeSession(session) })
  }

  private closeSession(session: string) {
    const existing = this.closing.get(session)
    if (existing) return existing
    const cleanup = this.stopSession(session).finally(() => this.closing.delete(session))
    this.closing.set(session, cleanup)
    return cleanup
  }

  private async stopSession(session: string) {
    const entry = this.entries.get(session)
    if (!entry) return true
    if (entry.starting) return false
    if (entry.lease) await this.detach(entry, entry.lease)
    const clean = await this.terminate(entry)
    if (!clean) {
      entry.view.state = 'disconnected'
      entry.view.detail = 'Scope cleanup unconfirmed'
    } else this.entries.delete(session)
    this.publish('changes')
    return clean
  }

  /** True once nothing of this terminal can still be running. */
  private async terminate(entry: Entry): Promise<boolean> {
    const { supervisor, view } = entry
    if (supervisor && supervisor === this.supervisor) {
      const cleanup = await supervisor.call<string>({ op: 'terminate', session: view.id }).catch(() => undefined)
      if (cleanup || supervisor === this.supervisor) return cleanup === 'confirmed'
    }
    return this.scopeGone(entry)
  }

  /** Without its supervisor: Linux still has the systemd scope; Windows closes the pseudoconsoles with the process. */
  private async scopeGone({ supervisor, scope, view }: Entry): Promise<boolean> {
    if (process.platform === 'win32') {
      const child = supervisor?.child
      const running = () => child?.exitCode === null && child.signalCode === null
      for (let attempt = 0; attempt < 100 && running(); attempt++) {
        if (attempt === 60) child?.kill('SIGKILL')
        await delay(50)
      }
      return !running()
    }
    const found = scope ?? await scopeFor(unitFor(view.id))
    return !!found && await stopScope(found) === 'confirmed'
  }

  async withProjectClosed(projectId: string, remove: () => Promise<void>) {
    if (this.closingProjects.has(projectId)) throw new Error('Project removal in progress')
    this.closingProjects.add(projectId)
    try {
      await Promise.allSettled([...this.launches].filter(([, id]) => id === projectId).map(([promise]) => promise))
      const owned = [...this.entries.values()].filter(entry => entry.view.target.projectId === projectId)
      // Clean up only sessions belonging to this registration, never external terminals or sibling worktrees.
      for (const entry of owned) {
        if (!await this.closeSession(entry.view.id)) throw new Error('Could not confirm embedded terminal cleanup for the project')
      }
      await remove()
    } finally {
      this.closingProjects.delete(projectId)
    }
  }

  private async reconcile(entries = [...this.entries.values()]) {
    for (const entry of entries) {
      if (!entry.admitted || entry.view.state !== 'live') continue
      entry.view.state = 'disconnected'
      entry.view.detail = 'Terminal service stopped'
      entry.lease = undefined
    }
    this.publish('changes')
    const results = await Promise.all(entries.map(async entry => {
      if (!entry.admitted) return true
      const clear = await this.scopeGone(entry)
      if (!clear) entry.view.detail = 'Scope cleanup unconfirmed'
      return clear
    }))
    this.publish('changes')
    return results.every(Boolean)
  }

  stop() {
    this.stopping = true
    this.detachAll()
    this.shutdown ??= (async () => {
      await this.post('/terminal-fixture/fence', z.null(), {}).catch(() => undefined)
      let clean = await (this.reconciliation ?? Promise.resolve(true))
      try {
        const result = await this.supervisor?.shutdown()
        if (result?.some(value => value !== 'confirmed')) clean = await this.reconcile()
      } catch {
        this.supervisor?.child.kill('SIGKILL')
        clean = await this.reconcile()
      }
      return clean
    })()
    return this.shutdown
  }
}

export function terminalFixtureEnabled() {
  return process.argv.includes('--ghost-v23-terminal-fixture') && !process.env.GHOST_BOT_DEV_URL && !app.isReady()
}
