import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import type {
  AgentEvent, AgentRequest, AgentRuntime, AuthState, EventPayload, ModelInfo, Session, SessionConfig,
} from '@ghost-bot/shared-types/runtime'
import { JsonRpcClientError, JsonRpcStdioClient } from '../json-rpc-client.ts'

const exec = promisify(execFile)
const MAX_REPLY = 96 * 1024
const MAX_CONTEXT = 32 * 1024
const VERIFIED_VERSION = '1.5.23'
const personalTier = /^g1-(?:pro|ultra)(?:-[a-z0-9]+)*-tier$/

export const antigravityReadOnlySettings = {
  useG1Credits: false, toolPermission: 'strict', agentMode: 'plan',
  permissions: { deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)'] },
}

export interface AntigravityStatus {
  ready: boolean
  detail: string
  tier: string | null
  models: { id: string; label: string; efforts: string[]; defaultEffort: string }[]
}

const disconnected = (): AntigravityStatus => ({
  ready: false, detail: 'Connect the personal Google account in Settings → Accounts.', tier: null, models: [],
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
  if (typeof tier.id !== 'string' || !personalTier.test(tier.id)) {
    throw new AntigravityGateError('A personal Google AI Pro or Ultra plan was not verified. API key and enterprise fallback are disabled.')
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
  return { id, tier: tier.id.startsWith('g1-pro-') ? 'Google AI Pro' : 'Google AI Ultra',
    model: { id: modelId, label, efforts, defaultEffort } }
}

function matchesModel(requested: string, known: AntigravityStatus['models'][number]): boolean {
  return requested === known.id || known.efforts.some(effort => requested === `${known.id}-${effort}`)
}

function isolatedEnv(root: string): NodeJS.ProcessEnv {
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
type ActiveTurn = { id: string; abort: AbortController; done: Promise<void> }
type AcpLease = { rpc: JsonRpcStdioClient; root: string; current: ReturnType<typeof inspectAntigravitySession> }

export class AntigravityAcpAdapter implements AgentRuntime {
  readonly id = 'antigravity-acp'
  private status = disconnected()
  private readonly sessions = new Map<string, StoredSession>()
  private active?: ActiveTurn
  private probe?: Promise<AntigravityStatus>
  private stopped = false
  private readonly command: string | null
  private readonly allow: boolean
  constructor(command: string | null, allow = process.platform === 'linux') { this.command = command; this.allow = allow }

  getStatus(): AntigravityStatus { return this.status }

  connect(): Promise<AntigravityStatus> {
    if (!this.allow || this.stopped || this.active) return Promise.resolve(this.status)
    if (!this.probe) this.probe = this.connectOnce().finally(() => { this.probe = undefined })
    return this.probe
  }

  private async connectOnce(): Promise<AntigravityStatus> {
    let lease: AcpLease | undefined
    try {
      lease = await this.open()
      if (!this.stopped) {
        this.status = { ready: true, detail: 'Personal subscription verified by Antigravity. Text only; extra AI credits disabled.',
          tier: lease.current.tier, models: [lease.current.model] }
      }
    } catch (error) {
      this.status = { ...disconnected(), detail: safeFailure(error) }
    } finally {
      if (lease) await this.release(lease.rpc, lease.root)
    }
    return this.status
  }

  private async release(rpc: JsonRpcStdioClient, root: string): Promise<void> {
    await rpc.close()
    await rm(root, { recursive: true, force: true }).catch(() => {})
  }

  private async open(signal?: AbortSignal, onText?: (text: string) => void, onTool?: () => void): Promise<AcpLease> {
    if (!this.allow || this.stopped || !this.command) throw new AntigravityGateError('Install official Antigravity CLI in ~/.local/bin/agy on Linux.')
    const { stdout } = await exec(this.command, ['--version'], {
      timeout: 3000, maxBuffer: 1024, env: { PATH: '/usr/bin:/bin' }, signal,
    })
    if (stdout.trim() !== VERIFIED_VERSION) throw new AntigravityGateError('This preview only supports the verified Antigravity CLI version 1.5.23.')
    const root = await mkdtemp(join(tmpdir(), 'ghost-agy-chat-'))
    const profile = join(root, 'google')
    const cwd = join(root, 'empty-workspace')
    const settingsDir = join(profile, 'antigravity-cli')
    let rpc: JsonRpcStdioClient | undefined
    try {
      await mkdir(settingsDir, { recursive: true, mode: 0o700 })
      await mkdir(cwd, { mode: 0o700 })
      await writeFile(join(settingsDir, 'settings.json'), JSON.stringify(antigravityReadOnlySettings), { mode: 0o600, flag: 'wx' })
      let sessionId = ''
      rpc = new JsonRpcStdioClient({
        command: this.command, cwd, env: isolatedEnv(root),
        args: ['acp', '--gemini-dir', profile, '--sandbox', '--disable-telemetry', '--include-default-customizations=false'],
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
          if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') onTool?.()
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
      const session = object(await rpc.request('session/new', { cwd, mcpServers: [] }, { signal }))
      const current = inspectAntigravitySession(session)
      const plan = object(await rpc.request('session/set_config_option', {
        sessionId: current.id, configId: 'mode', value: 'plan',
      }, { signal }))
      if (!Array.isArray(plan.configOptions) ||
          !plan.configOptions.some(o => object(o).id === 'mode' && object(o).currentValue === 'plan')) {
        throw new AntigravityGateError('Antigravity did not confirm the isolated plan-mode configuration.')
      }
      sessionId = current.id
      return { rpc, root, current }
    } catch (error) {
      if (rpc) await this.release(rpc, root)
      else await rm(root, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  }

  async authenticate(): Promise<AuthState> { await this.connect(); return this.getAuthStatus() }
  async getAuthStatus(): Promise<AuthState> { return { status: this.status.ready ? 'connected' : 'disconnected', detail: this.status.detail } }
  async listModels(): Promise<ModelInfo[]> {
    return this.status.models.map(model => ({ ...model, permissionModes: ['read-only'], supportsTools: false, supportsAttachments: false }))
  }
  async capabilities() {
    return { streaming: false, cancellation: true, resume: false, approvals: false, usage: false, sandbox: true, models: await this.listModels() }
  }
  async getUsage(): Promise<null> { return null }
  async disconnect(): Promise<void> {
    this.stopped = true
    const current = this.active
    current?.abort.abort()
    await current?.done
    await this.probe
    this.sessions.clear()
    this.status = disconnected()
  }
  async resolveApproval(): Promise<void> { throw new Error('Tool approvals are unsupported for Antigravity text chat.') }
  async cancel(id: string): Promise<void> {
    const current = this.active
    if (current?.id !== id) return
    current.abort.abort()
    await current.done
  }

  async createSession(config: SessionConfig): Promise<Session> {
    if (config.permission !== 'read-only' || !this.status.ready) throw new Error('Antigravity subscription text chat is not authorized.')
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
    if (request.session.runtimeId !== this.id || !state || this.active || this.probe || this.stopped ||
        !this.status.ready || (request.attachments?.length ?? 0) > 0) {
      yield emit({ type: 'run.failed', code: 'ANTIGRAVITY_GATED', message: 'Antigravity supports one connected, text-only turn at a time.' })
      return
    }
    const abort = new AbortController()
    let settle = () => {}
    const done = new Promise<void>(resolve => { settle = resolve })
    this.active = { id: request.runId, abort, done }
    let lease: AcpLease | undefined
    let answer = ''
    let overflow = false
    let toolAttempt = false
    let outcome: EventPayload = { type: 'run.completed' }
    try {
      lease = await this.open(abort.signal, text => {
        if (Buffer.byteLength(answer) + Buffer.byteLength(text) > MAX_REPLY) {
          overflow = true
          abort.abort()
        } else answer += text
      }, () => { toolAttempt = true; abort.abort() })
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
          selectedOption(selection, 'mode').currentValue !== 'plan') {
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
      const payload = JSON.stringify({ conversationHistory: history, latestUserMessage: request.text })
      if (Buffer.byteLength(payload) > 2 * MAX_CONTEXT) throw new AntigravityGateError('This message is too large for the text-only Antigravity preview.')
      const start = lease.rpc.request('session/prompt', {
        sessionId: lease.current.id, prompt: [{ type: 'text', text: payload }],
      }, { signal: abort.signal, timeoutMs: 115_000 })
      const result = object(await start)
      if (result.stopReason !== 'end_turn' || !answer.trim()) throw new AntigravityGateError('Antigravity did not finish a text reply.')
      state.history = [...history, { role: 'user', content: request.text }, { role: 'assistant', content: answer }].slice(-12) as Turn[]
    } catch (error) {
      outcome = toolAttempt ? { type: 'run.failed', code: 'ANTIGRAVITY_TOOL_BLOCKED', message: 'Antigravity attempted a tool in text-only chat.' }
        : overflow ? { type: 'run.failed', code: 'ANTIGRAVITY_REPLY_LIMIT', message: 'Antigravity reply exceeded the size limit.' }
        : abort.signal.aborted ? { type: 'run.cancelled' }
        : { type: 'run.failed', code: 'ANTIGRAVITY_TURN_FAILED', message: safeFailure(error) }
    } finally {
      try {
        if (lease) {
          if (outcome.type !== 'run.completed') {
            try { lease.rpc.notify('session/cancel', { sessionId: lease.current.id }) } catch { /* process might have exited */ }
          }
          await this.release(lease.rpc, lease.root)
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
