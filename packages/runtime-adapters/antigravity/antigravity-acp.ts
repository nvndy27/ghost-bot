import { identifyAntigravityWorkspace, prepareWorkspaceMount, sandboxWorkspaceArgs, startAntigravityKeyringProxy, type WorkspaceIdentity } from './workspace-sandbox.ts'
import { randomUUID } from 'node:crypto'
import { antigravityCliArgs, runAntigravityCli } from './antigravity-cli.ts'
import { projectFolder } from '../claude/claude-plan-cli.ts'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import type {
  AgentEvent, AgentRequest, AgentRuntime, AuthState, EventPayload, ModelInfo, Session, SessionConfig,
} from '@ghost-bot/shared-types/runtime'
import { hostCliEnv } from '../host-cli.ts'
import { JsonRpcClientError, JsonRpcStdioClient } from '../json-rpc-client.ts'

const exec = promisify(execFile)
const windows = process.platform === 'win32'
const MAX_REPLY = 96 * 1024
const MAX_CONTEXT = 32 * 1024
const personalTier = /^g1-(plus|pro|ultra)(?:-[a-z0-9]+)*-tier$/
const tierLabels = { plus: 'Google AI Plus', pro: 'Google AI Pro', ultra: 'Google AI Ultra' } as const

// The CLI updates itself, so any 1.x from the first verified version is tried. The sign-in method, plan, model and
// permission mode are still confirmed over ACP on every connection before a prompt is sent.
export function supportedAntigravityVersion(output: string): boolean {
  const version = /^1\.(\d{1,4})\.(\d{1,4})$/.exec(output.trim())
  return version !== null && (Number(version[1]) > 5 || (Number(version[1]) === 5 && Number(version[2]) >= 23))
}

export const antigravityReadOnlySettings = {
  useG1Credits: false, toolPermission: 'strict', agentMode: 'plan',
  permissions: { deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)'] },
}

/** Read only inside a project: the folder is mounted read-only and only reading it is allowed. */
export const antigravityProjectReadSettings = {
  useG1Credits: false, toolPermission: 'request-review', agentMode: 'plan', allowNonWorkspaceAccess: false,
  permissions: { allow: ['read_file(/workspace)'],
    deny: ['write_file(*)', 'command(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'read_file(/profile)', 'read_file(/dbus-keyring)'] },
}

export interface AntigravityStatus {
  ready: boolean
  workspaceAuto: boolean
  detail: string
  tier: string | null
  models: { id: string; label: string; efforts: string[]; defaultEffort: string }[]
}

const disconnected = (): AntigravityStatus => ({
  ready: false, workspaceAuto: false, detail: 'Connect the personal Google account in Settings → Accounts.', tier: null, models: [],
})

function safeFailure(error: unknown): string {
  if (error instanceof JsonRpcClientError) {
    if (error.rpcCode === -32000) return 'Sign in with a personal Google account using agy, then reconnect.'
    if (error.code === 'TIMEOUT') return 'Antigravity timed out. No request was retried.'
    return 'Antigravity rejected the request. Check the subscription and remaining quota in the official CLI.'
  }
  return error instanceof AntigravityGateError ? error.message : 'Antigravity could not start. Check the official CLI installation.'
}

class AntigravityGateError extends Error {}
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

const validThoughtLevels = new Set(['low', 'medium', 'high', 'xhigh', 'max'])

function selectedOption(value: unknown, id: string): Record<string, unknown> {
  const options = object(value).configOptions
  return Array.isArray(options) ? options.map(object).find(o => o.id === id) ?? {} : {}
}

export function inspectAntigravitySession(value: unknown): { id: string; tier: string; model: AntigravityStatus['models'][number] } {
  const data = object(value)
  const tier = object(object(object(data._meta).antigravity).tier)
  const plan = typeof tier.id === 'string' ? personalTier.exec(tier.id)?.[1] as keyof typeof tierLabels | undefined : undefined
  if (!plan) {
    throw new AntigravityGateError('A personal Google AI Plus, Pro or Ultra plan was not verified. API key and enterprise fallback are disabled.')
  }
  const modelOption = selectedOption(data, 'model')
  const thought = selectedOption(data, 'thought_level')
  const model = Array.isArray(modelOption.options)
    ? modelOption.options.map(object).find(m => m.value === modelOption.currentValue)
    : undefined
  const id = data.sessionId
  const modelId = model?.value
  if (typeof id !== 'string' || !id || id.length > 256 || typeof modelId !== 'string' ||
      !/^gemini-[a-z0-9][a-z0-9.-]{0,95}$/.test(modelId)) {
    throw new AntigravityGateError('Antigravity did not report a verified Gemini model.')
  }
  const efforts = Array.isArray(thought.options) ? [...new Set(thought.options.map(object)
    .map(o => o.value).filter((v): v is string => typeof v === 'string' && validThoughtLevels.has(v)))] : []
  const defaultEffort = thought.currentValue
  if (typeof defaultEffort !== 'string' || !efforts.includes(defaultEffort)) {
    throw new AntigravityGateError('Antigravity did not report the current model’s thinking levels.')
  }
  const label = typeof model?.name === 'string' && /^[a-z0-9 ._()-]{1,100}$/i.test(model.name) ? model.name : modelId
  return { id, tier: tierLabels[plan],
    model: { id: modelId, label, efforts, defaultEffort } }
}

function matchesModel(requested: string, known: AntigravityStatus['models'][number]): boolean {
  return requested === known.id || known.efforts.some(effort => requested === `${known.id}-${effort}`)
}

function isolatedEnv(root: string, command: string): NodeJS.ProcessEnv {
  // Windows keeps the sign-in in Credential Manager, which belongs to the account and not to this folder.
  if (windows) return hostCliEnv(command, root)
  return {
    HOME: root, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
    XDG_CONFIG_HOME: join(root, 'xdg-config'), XDG_CACHE_HOME: join(root, 'cache'),
    XDG_DATA_HOME: join(root, 'data'), XDG_STATE_HOME: join(root, 'state'),
    DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
    TERM: 'dumb',
  }
}

type Turn = { role: 'user' | 'assistant'; content: string }
type StoredSession = { config: SessionConfig; history: Turn[] }
type ActiveTurn = { id: string; agentId: string; abort: AbortController; done: Promise<void> }
type AcpLease = { rpc: JsonRpcStdioClient; root: string; current: ReturnType<typeof inspectAntigravitySession>; stopProxy?: () => void }

export class AntigravityAcpAdapter implements AgentRuntime {
  readonly id = 'antigravity-acp'
  private status = disconnected()
  private readonly workspaceGrants = new Map<string, WorkspaceIdentity>()
  private readonly sessions = new Map<string, StoredSession>()
  private active?: ActiveTurn
  private probe?: Promise<AntigravityStatus>
  private stopped = false
  private readonly command: string | null
  private readonly allow: boolean
  private readonly home: string | null
  constructor(command: string | null, allow = process.platform === 'linux', home: string | null = null) { this.command = command; this.allow = allow; this.home = home }
  private modes(): ('read-only' | 'workspace' | 'auto' | 'full-access')[] {
    return ['read-only', ...(this.status.workspaceAuto ? ['workspace' as const] : []), ...(this.home ? ['auto' as const, 'full-access' as const] : [])]
  }

  getStatus(): AntigravityStatus { return this.status }

  async authorizeWorkspace(agentId: string, path: string): Promise<boolean> {
    if (!this.status.workspaceAuto || this.stopped) return false
    const identity = await identifyAntigravityWorkspace(path)
    const mount = await prepareWorkspaceMount(identity)
    await mount.dir.close()
    this.workspaceGrants.set(agentId, identity)
    return true
  }

  async hasWorkspaceGrant(agentId: string, path: string): Promise<boolean> {
    if (!this.status.workspaceAuto || this.stopped) return false
    const grant = this.workspaceGrants.get(agentId)
    if (!grant || grant.path !== path) return false
    const actual = await identifyAntigravityWorkspace(path).catch(() => null)
    return actual !== null && actual.dev === grant.dev && actual.ino === grant.ino
  }

  async revokeWorkspace(agentId: string): Promise<void> {
    this.workspaceGrants.delete(agentId)
    const current = this.active
    if (current?.agentId === agentId) {
      current.abort.abort()
      await current.done
    }
  }

  connect(): Promise<AntigravityStatus> {
    if (!this.allow || this.stopped || this.active) return Promise.resolve(this.status)
    if (!this.probe) this.probe = this.connectOnce().finally(() => { this.probe = undefined })
    return this.probe
  }

  private async connectOnce(): Promise<AntigravityStatus> {
    let lease: AcpLease | undefined
    try {
      lease = await this.open()
      const preview = await this.open(undefined, undefined, undefined, 'probe').catch(() => undefined)
      if (preview) await this.release(preview.rpc, preview.root, preview.stopProxy)
      if (!this.stopped) {
        this.status = { ready: true, workspaceAuto: Boolean(preview), detail: preview ? 'Personal subscription verified. Workspace Auto can be authorized per bot; extra AI credits disabled.' : 'Personal subscription verified. Text only; Workspace Auto isolation unavailable.',
          tier: lease.current.tier, models: [lease.current.model] }
      }
    } catch (error) {
      this.status = { ...disconnected(), detail: safeFailure(error) }
    } finally {
      if (lease) await this.release(lease.rpc, lease.root, lease.stopProxy)
    }
    return this.status
  }

  private async release(rpc: JsonRpcStdioClient, root: string, stopProxy?: () => void): Promise<void> {
    try { await rpc.close() } finally { stopProxy?.() }
    await rm(root, { recursive: true, force: true }).catch(() => {})
  }

  private async open(signal?: AbortSignal, onText?: (text: string) => void, onTool?: () => void, workspace?: WorkspaceIdentity | 'probe', readOnly = false): Promise<AcpLease> {
    if (!this.allow || this.stopped || !this.command) throw new AntigravityGateError('Install the official Antigravity CLI (agy), then reconnect.')
    const { stdout } = await exec(this.command, ['--version'], {
      timeout: 3000, maxBuffer: 1024, windowsHide: true, env: windows ? hostCliEnv(this.command, this.home ?? tmpdir()) : { PATH: '/usr/bin:/bin' }, signal,
    })
    if (!supportedAntigravityVersion(stdout)) throw new AntigravityGateError('Ghost Chat needs Antigravity CLI 1.5.23 or a later 1.x version. Update agy, then reconnect.')
    const root = await mkdtemp(join(tmpdir(), 'ghost-agy-chat-'))
    const scratch = workspace ? join(root, 'profile') : root
    const profile = join(scratch, 'google')
    const cwd = join(root, 'empty-workspace')
    const settingsDir = join(profile, 'antigravity-cli')
    let rpc: JsonRpcStdioClient | undefined
    let stopProxy: (() => void) | undefined
    let mount: Awaited<ReturnType<typeof prepareWorkspaceMount>> | undefined
    try {
      await mkdir(settingsDir, { recursive: true, mode: 0o700 })
      await mkdir(cwd, { mode: 0o700 })
      const policy = join(settingsDir, 'settings.json')
      const mode = workspace && !readOnly ? 'accept-edits' : 'plan'
      const settings = readOnly && workspace ? antigravityProjectReadSettings : workspace ? {
        useG1Credits: false, toolPermission: 'request-review', agentMode: mode, allowNonWorkspaceAccess: false,
        permissions: { allow: ['read_file(/workspace)', 'write_file(/workspace)'],
          deny: ['command(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'read_file(/profile)', 'read_file(/dbus-keyring)', 'write_file(/profile)', 'write_file(/tmp)'] },
      } : antigravityReadOnlySettings
      await writeFile(policy, JSON.stringify(settings), { mode: 0o600, flag: 'wx' })
      const cliArgs = ['acp', '--gemini-dir', workspace ? '/profile/google' : profile, '--sandbox', '--disable-telemetry', '--include-default-customizations=false']
      const proxy = workspace ? await startAntigravityKeyringProxy(root) : undefined
      stopProxy = proxy?.close
      if (workspace && workspace !== 'probe') mount = await prepareWorkspaceMount(workspace)
      const argv = proxy ? sandboxWorkspaceArgs({
        workspaceMount: mount ? [readOnly ? '--ro-bind-fd' : '--bind-fd', '3', '/workspace'] : ['--bind', cwd, '/workspace'],
        profile: scratch, policy, proxySocket: proxy.socket, executable: this.command, cliArgs, masks: mount?.masks,
      }) : cliArgs
      let sessionId = ''
      rpc = new JsonRpcStdioClient({
        command: proxy?.command ?? this.command, cwd,
        env: workspace ? { PATH: '/usr/bin:/bin', HOME: '/profile', LANG: 'C.UTF-8', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dbus-keyring', TERM: 'dumb' } : isolatedEnv(root, this.command),
        args: argv, ...(mount ? { extraFds: [mount.dir.fd] } : {}),
        defaultTimeoutMs: 14_000, shutdownGraceMs: 1000,
        onServerRequest: ({ method }) => {
          if (method === 'session/request_permission') return { outcome: { outcome: 'cancelled' } }
          throw new Error('Ghost Chat grants no ACP tools or filesystem callbacks.')
        },
        onNotification: ({ method, params }) => {
          if (method !== 'session/update') return
          const p = object(params)
          if (!sessionId || p.sessionId !== sessionId) return
          const u = object(p.update)
          if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
            // Stopped on the attempt: a command in this sandbox could still reach the network and the keyring.
            if (!workspace || ['execute', 'fetch', 'switch_mode'].includes(String(u.kind))) onTool?.()
          }
          const content = object(u.content)
          if (u.sessionUpdate === 'agent_message_chunk' && content.type === 'text' && typeof content.text === 'string') {
            onText?.(content.text)
          }
        },
      })
      rpc.start()
      const init = object(await rpc.request('initialize', { protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'Ghost Bot', version: '0.2.0' } }, { signal }))
      if (init.protocolVersion !== 1 || !Array.isArray(init.authMethods) ||
          !init.authMethods.some(m => object(m).id === 'oauth-personal')) {
        throw new AntigravityGateError('Antigravity ACP v1 personal sign-in is unavailable.')
      }
      const session = object(await rpc.request('session/new', { cwd: workspace ? '/workspace' : cwd, mcpServers: [] }, { signal }))
      const current = inspectAntigravitySession(session)
      const plan = object(await rpc.request('session/set_config_option', {
        sessionId: current.id, configId: 'mode', value: mode,
      }, { signal }))
      if (!Array.isArray(plan.configOptions) ||
          !plan.configOptions.some(o => object(o).id === 'mode' && object(o).currentValue === mode)) {
        throw new AntigravityGateError('Antigravity did not confirm the required isolated permission mode.')
      }
      sessionId = current.id
      return { rpc, root, current, stopProxy }
    } catch (error) {
      if (rpc) await this.release(rpc, root, stopProxy)
      else {
        stopProxy?.()
        await rm(root, { recursive: true, force: true }).catch(() => {})
      }
      throw error
    } finally {
      await mount?.dir.close()
    }
  }

  async authenticate(): Promise<AuthState> { await this.connect(); return this.getAuthStatus() }
  async getAuthStatus(): Promise<AuthState> { return { status: this.status.ready ? 'connected' : 'disconnected', detail: this.status.detail } }
  async listModels(): Promise<ModelInfo[]> {
    return this.status.models.map(model => ({ ...model, permissionModes: this.modes(), supportsTools: this.status.workspaceAuto, supportsAttachments: false }))
  }
  async capabilities() {
    return { streaming: false, cancellation: true, resume: false, approvals: false, usage: false, sandbox: true, models: await this.listModels() }
  }
  async getUsage(): Promise<null> { return null }
  async disconnect(): Promise<void> {
    this.stopped = true
    for (const waiting of this.queued.values()) waiting.abort()
    const current = this.active
    current?.abort.abort()
    await current?.done
    await this.probe
    this.sessions.clear()
    this.workspaceGrants.clear()
    this.status = disconnected()
  }
  async resolveApproval(): Promise<void> { throw new Error('Tool approvals are unsupported for Antigravity text chat.') }
  /** Turns behind the one that is running. */
  private readonly queued = new Map<string, AbortController>()

  async cancel(id: string): Promise<void> {
    this.queued.get(id)?.abort()
    const current = this.active
    if (current?.id !== id) return
    current.abort.abort()
    await current.done
  }

  async createSession(config: SessionConfig): Promise<Session> {
    const commands = config.permission === 'auto' || config.permission === 'full-access'
    if (commands && !projectFolder(config.workspace, this.home)) throw new Error('This permission mode needs a bot inside a project folder.')
    if (!this.status.ready || (!commands && config.permission !== 'read-only' &&
      (config.permission !== 'workspace' || !await this.hasWorkspaceGrant(config.agentId, config.workspace)))) throw new Error('Antigravity subscription text chat is not authorized.')
    const model = this.status.models.find(m => matchesModel(config.modelId, m))
    if (!model) throw new Error('Select the Gemini model reported by Antigravity.')
    if (config.effort && !model.efforts.includes(config.effort)) {
      throw new Error('Select a thinking level supported by the connected Antigravity model.')
    }
    const id = randomUUID()
    if (this.sessions.size >= 32) throw new Error('Antigravity session limit reached. Restart Ghost Bot before creating more conversations.')
    this.sessions.set(id, { config, history: (config.history ?? []).slice(-12) })
    return { id, externalId: id, runtimeId: this.id }
  }

  async *run(request: AgentRequest): AsyncIterable<AgentEvent> {
    const state = this.sessions.get(request.session.externalId)
    const emit = (payload: EventPayload, seq = 1): AgentEvent =>
      ({ ...payload, seq, timestamp: new Date().toISOString(), runId: request.runId })
    // One agy turn at a time: another conversation's turn waits for it instead of failing.
    const waiting = new AbortController()
    this.queued.set(request.runId, waiting)
    const cancelled = new Promise<void>(resolve => waiting.signal.addEventListener('abort', () => resolve(), { once: true }))
    while ((this.active || this.probe) && !waiting.signal.aborted) await Promise.race([this.active?.done ?? this.probe, cancelled])
    this.queued.delete(request.runId)
    if (waiting.signal.aborted) {
      yield emit({ type: 'run.cancelled' })
      return
    }
    if (request.session.runtimeId !== this.id || !state || this.stopped ||
        !this.status.ready || (request.attachments?.length ?? 0) > 0) {
      yield emit({ type: 'run.failed', code: 'ANTIGRAVITY_GATED', message: 'Antigravity is not connected for this chat. Reconnect it in Settings → Accounts; attachments are not supported.' })
      return
    }
    const abort = new AbortController()
    let settle = () => {}
    const done = new Promise<void>(resolve => { settle = resolve })
    this.active = { id: request.runId, agentId: state.config.agentId, abort, done }
    let lease: AcpLease | undefined
    let answer = ''
    let overflow = false
    let toolAttempt = false
    let outcome: EventPayload = { type: 'run.completed' }
    const permission = state.config.permission
    if (permission === 'auto' || permission === 'full-access') {
      const timer = setTimeout(() => abort.abort(), 30 * 60_000)
      let seq = 0
      try {
        const effort = state.config.effort ?? 'medium'
        const prompt = state.history.length
          ? JSON.stringify({ conversationHistory: state.history.slice(-12), latestUserMessage: request.text })
          : request.text
        for await (const event of runAntigravityCli({ command: this.command!, home: this.home!, cwd: state.config.workspace,
          args: antigravityCliArgs(permission, state.config.modelId, effort), prompt, signal: abort.signal })) {
          if (event.type === 'message.delta') answer += event.text
          if (event.type === 'run.completed') {
            state.history = [...state.history, { role: 'user' as const, content: request.text }, { role: 'assistant' as const, content: answer }].slice(-12)
          }
          yield emit(event, ++seq)
        }
      } finally {
        clearTimeout(timer)
        this.active = undefined
        settle()
      }
      return
    }
    try {
      let workspace = state.config.permission === 'workspace' ? this.workspaceGrants.get(state.config.agentId) : undefined
      if (state.config.permission === 'workspace' && (!workspace || !await this.hasWorkspaceGrant(state.config.agentId, state.config.workspace))) {
        throw new AntigravityGateError('Authorize this bot’s workspace before sending edits.')
      }
      let readOnly = false
      if (state.config.permission === 'read-only' && this.status.workspaceAuto && projectFolder(state.config.workspace, this.home)) {
        // A folder the sandbox cannot take leaves the bot with text only, as before.
        workspace = await identifyAntigravityWorkspace(state.config.workspace).catch(() => undefined)
        readOnly = Boolean(workspace)
      }
      lease = await this.open(abort.signal, text => {
        if (Buffer.byteLength(answer) + Buffer.byteLength(text) > MAX_REPLY) {
          overflow = true
          abort.abort()
        } else answer += text
      }, () => { toolAttempt = true; abort.abort() }, workspace, readOnly)
      if (!matchesModel(state.config.modelId, lease.current.model) || lease.current.tier !== this.status.tier) {
        throw new AntigravityGateError('The active subscription or model changed. Reconnect before sending another prompt.')
      }
      const chosenEffort = state.config.effort ?? lease.current.model.defaultEffort
      if (!lease.current.model.efforts.includes(chosenEffort)) {
        throw new AntigravityGateError('This thinking level is no longer offered. Reconnect and select an available level.')
      }
      const selection = await lease.rpc.request('session/set_config_option', {
        sessionId: lease.current.id, configId: 'thought_level', value: chosenEffort,
      }, { signal: abort.signal })
      if (selectedOption(selection, 'thought_level').currentValue !== chosenEffort ||
          selectedOption(selection, 'model').currentValue !== lease.current.model.id ||
          selectedOption(selection, 'mode').currentValue !== (workspace && !readOnly ? 'accept-edits' : 'plan')) {
        throw new AntigravityGateError('Antigravity did not confirm the model, thinking level and plan mode. No prompt was sent.')
      }
      const history: Turn[] = []
      let bytes = 0
      for (const turn of state.history.slice(-12).reverse()) {
        bytes += Buffer.byteLength(turn.content)
        if (bytes > MAX_CONTEXT) break
        history.unshift(turn)
      }
      // One text block only: no attachments, filesystem paths, tools or retrieved workspace context.
      const rules = ' Never try to run a command or open the web: that ends the reply. If the question needs it, say the user can choose Auto.'
      const note = !workspace ? 'You have no files and no tools here. Answer in text only and never try a tool: that ends the reply. If the question needs files or commands, say the user can choose Auto.'
        : readOnly ? `The project is in /workspace. Read its files to answer. You cannot edit files.${rules}`
          : `The project is in /workspace. You can read and edit its files.${rules}`
      const payload = JSON.stringify({ note, conversationHistory: history, latestUserMessage: request.text })
      if (Buffer.byteLength(payload) > 2 * MAX_CONTEXT) throw new AntigravityGateError('This message is too large for the text-only Antigravity preview.')
      const start = lease.rpc.request('session/prompt', {
        sessionId: lease.current.id, prompt: [{ type: 'text', text: payload }],
      }, { signal: abort.signal, timeoutMs: 115_000 })
      const result = object(await start)
      if (result.stopReason !== 'end_turn' || !answer.trim()) throw new AntigravityGateError('Antigravity did not finish a text reply.')
      state.history = [...history, { role: 'user', content: request.text }, { role: 'assistant', content: answer }].slice(-12) as Turn[]
    } catch (error) {
      outcome = toolAttempt ? { type: 'run.failed', code: 'ANTIGRAVITY_TOOL_BLOCKED', message: 'This mode does not allow that tool. ' + (windows ? 'Choose Auto to let Antigravity read files and run commands.'
        : 'Choose Auto to let Antigravity run commands, or link the bot to a project to let it read files.') }
        : overflow ? { type: 'run.failed', code: 'ANTIGRAVITY_REPLY_LIMIT', message: 'Antigravity reply exceeded the size limit.' }
        : abort.signal.aborted ? { type: 'run.cancelled' }
        : { type: 'run.failed', code: 'ANTIGRAVITY_TURN_FAILED', message: safeFailure(error) }
    } finally {
      try {
        if (lease) {
          if (outcome.type !== 'run.completed') {
            try { lease.rpc.notify('session/cancel', { sessionId: lease.current.id }) } catch { /* process might have exited */ }
          }
          await this.release(lease.rpc, lease.root, lease.stopProxy)
        }
      } finally {
        this.active = undefined
        settle()
      }
    }
    if (outcome.type === 'run.completed') yield emit({ type: 'message.delta', text: answer })
    yield emit(outcome, outcome.type === 'run.completed' ? 2 : 1)
  }
}
