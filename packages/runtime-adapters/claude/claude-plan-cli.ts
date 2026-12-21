import { randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import type {
  AgentEvent, AgentRequest, AgentRuntime, AuthState, EventPayload, ModelInfo, Session, SessionConfig,
} from '@ghost-bot/shared-types/runtime'

// Ghost Chat on the user's own Claude plan: it runs the unmodified, already signed-in `claude` binary in print
// mode with every tool off. Ghost Bot never reads, stores or forwards the Claude.ai login.
const exec = promisify(execFile)
const MAX_REPLY = 96 * 1024
const MAX_CONTEXT = 32 * 1024
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const MODELS = [['sonnet', 'Sonnet'], ['opus', 'Opus'], ['haiku', 'Haiku']] as const
const PLANS: Record<string, string> = { pro: 'Claude Pro', max: 'Claude Max', ultra: 'Claude Ultra', team: 'Claude Team', enterprise: 'Claude Enterprise' }

export interface ClaudePlanStatus {
  ready: boolean
  detail: string
  tier: string | null
  models: { id: string; label: string; efforts: string[]; defaultEffort: string }[]
}

const signedOut = (detail = 'Sign in to Claude Code with your Claude plan (run claude once), then reconnect.'): ClaudePlanStatus =>
  ({ ready: false, detail, tier: null, models: [] })

/** Reads `claude auth status --json`; only a Claude.ai plan login counts, never an API key. */
export function inspectClaudeAuth(stdout: string): ClaudePlanStatus {
  let data: Record<string, unknown>
  try { data = JSON.parse(stdout) as Record<string, unknown> } catch { return signedOut('Claude Code did not report its sign-in status. Update Claude Code.') }
  const plan = typeof data.subscriptionType === 'string' ? PLANS[data.subscriptionType] : undefined
  if (data.loggedIn !== true || data.authMethod !== 'claude.ai') return signedOut()
  if (!plan) return signedOut('Claude Code is signed in without a Pro, Max, Team or Enterprise plan.')
  return { ready: true, tier: plan, detail: `Uses your ${plan} limits through Claude Code. Text only; tools are off.`,
    models: MODELS.map(([id, label]) => ({ id, label, efforts: EFFORTS, defaultEffort: 'medium' })) }
}

/** Real home, no app overrides: Claude Code keeps its login and its own install there. */
export function claudeEnv(command: string, home: string): NodeJS.ProcessEnv {
  return { HOME: home, PATH: `${dirname(command)}:/usr/local/bin:/usr/bin:/bin`, LANG: 'C.UTF-8', TERM: 'dumb', DISABLE_AUTOUPDATER: '1' }
}

export function claudePrintArgs(model: string, effort: string): string[] {
  return ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', '',
    '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    '--model', model, '--effort', effort]
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

type Turn = { role: 'user' | 'assistant'; content: string }

export class ClaudePlanCliAdapter implements AgentRuntime {
  readonly id = 'claude-plan'
  private status = signedOut()
  private readonly sessions = new Map<string, { config: SessionConfig; history: Turn[] }>()
  private readonly active = new Map<string, AbortController>()
  private probe?: Promise<ClaudePlanStatus>
  private readonly command: string | null
  private readonly home: string | null
  constructor(command: string | null, home: string | null) { this.command = command; this.home = home }

  getStatus(): ClaudePlanStatus { return this.status }

  connect(): Promise<ClaudePlanStatus> {
    if (!this.probe) this.probe = this.check().finally(() => { this.probe = undefined })
    return this.probe
  }

  private async check(): Promise<ClaudePlanStatus> {
    if (!this.command || !this.home) return (this.status = signedOut('Install Claude Code in ~/.local/bin/claude.'))
    try {
      const { stdout } = await exec(this.command, ['auth', 'status', '--json'], { timeout: 15_000, maxBuffer: 64 * 1024, env: claudeEnv(this.command, this.home) })
      this.status = inspectClaudeAuth(stdout)
    } catch (error) {
      const out = object(error).stdout
      this.status = typeof out === 'string' && out.trim() ? inspectClaudeAuth(out) : signedOut('Claude Code is not installed or could not start.')
    }
    return this.status
  }

  async authenticate(): Promise<AuthState> { await this.connect(); return this.getAuthStatus() }
  async getAuthStatus(): Promise<AuthState> { return { status: this.status.ready ? 'connected' : 'disconnected', detail: this.status.detail } }
  async listModels(): Promise<ModelInfo[]> {
    return this.status.models.map(m => ({ ...m, permissionModes: ['read-only'], supportsTools: false, supportsAttachments: false }))
  }
  async capabilities() {
    return { streaming: true, cancellation: true, resume: false, approvals: false, usage: false, sandbox: false, models: await this.listModels() }
  }
  async getUsage(): Promise<null> { return null }
  async disconnect(): Promise<void> {
    for (const abort of this.active.values()) abort.abort()
    this.sessions.clear()
  }
  async resolveApproval(): Promise<void> { throw new Error('Claude plan chat has no tools to approve.') }
  async cancel(id: string): Promise<void> { this.active.get(id)?.abort() }

  async createSession(config: SessionConfig): Promise<Session> {
    if (!this.status.ready || config.permission !== 'read-only') throw new Error('Claude plan chat is text only. Select Read Only.')
    if (!MODELS.some(([id]) => id === config.modelId)) throw new Error('Select Sonnet, Opus or Haiku.')
    if (config.effort && !EFFORTS.includes(config.effort)) throw new Error('Select a supported effort level.')
    if (this.sessions.size >= 64) this.sessions.delete(this.sessions.keys().next().value!)
    const id = randomUUID()
    this.sessions.set(id, { config, history: (config.history ?? []).slice(-12) })
    return { id, externalId: id, runtimeId: this.id }
  }

  async *run(request: AgentRequest): AsyncIterable<AgentEvent> {
    let seq = 0
    const emit = (payload: EventPayload): AgentEvent => ({ ...payload, seq: ++seq, timestamp: new Date().toISOString(), runId: request.runId })
    const state = this.sessions.get(request.session.externalId)
    if (request.session.runtimeId !== this.id || !state || !this.status.ready || !this.command || !this.home ||
        (request.attachments?.length ?? 0) > 0) {
      yield emit({ type: 'run.failed', code: 'CLAUDE_PLAN_GATED', message: 'Connect Claude Code in Settings → Accounts. Attachments are not supported.' })
      return
    }
    const history: Turn[] = []
    let bytes = 0
    for (const turn of state.history.slice(-12).reverse()) {
      bytes += Buffer.byteLength(turn.content)
      if (bytes > MAX_CONTEXT) break
      history.unshift(turn)
    }
    const prompt = history.length
      ? JSON.stringify({ conversationHistory: history, latestUserMessage: request.text })
      : request.text
    const abort = new AbortController()
    this.active.set(request.runId, abort)
    const cwd = await mkdtemp(join(tmpdir(), 'ghost-claude-chat-'))
    const child = spawn(this.command, claudePrintArgs(state.config.modelId, state.config.effort ?? 'medium'), {
      cwd, env: claudeEnv(this.command, this.home), stdio: ['pipe', 'pipe', 'pipe'], signal: abort.signal, killSignal: 'SIGTERM',
    })
    const timer = setTimeout(() => abort.abort(), 300_000)
    let stderr = ''
    child.stderr.on('data', (d: Buffer) => { if (stderr.length < 2000) stderr += d.toString() })
    child.on('error', () => {})
    child.stdin.on('error', () => {})
    const exited = new Promise<number | null>(resolve => child.on('close', code => resolve(code)))
    child.stdin.end(prompt)
    let answer = ''
    let outcome: EventPayload | undefined
    try {
      for await (const line of createInterface({ input: child.stdout })) {
        let msg: Record<string, unknown>
        try { msg = object(JSON.parse(line)) } catch { continue }
        if (msg.type === 'system' && msg.subtype === 'init' && msg.apiKeySource !== 'none') {
          outcome = { type: 'run.failed', code: 'CLAUDE_PLAN_NOT_PLAN', message: 'Claude Code is using an API key, not your Claude plan. No reply was used.' }
          abort.abort(); break
        }
        const event = object(msg.event)
        if (msg.type === 'stream_event' && event.type === 'content_block_start' && object(event.content_block).type === 'tool_use') {
          outcome = { type: 'run.failed', code: 'CLAUDE_PLAN_TOOL_BLOCKED', message: 'Claude tried to use a tool in text-only chat.' }
          abort.abort(); break
        }
        const delta = object(event.delta)
        if (msg.type === 'stream_event' && event.type === 'content_block_delta' && delta.type === 'text_delta' && typeof delta.text === 'string') {
          if (Buffer.byteLength(answer) + Buffer.byteLength(delta.text) > MAX_REPLY) {
            outcome = { type: 'run.failed', code: 'CLAUDE_PLAN_REPLY_LIMIT', message: 'Claude reply exceeded the size limit.' }
            abort.abort(); break
          }
          answer += delta.text
          yield emit({ type: 'message.delta', text: delta.text })
        }
        if (msg.type === 'result') {
          outcome = msg.subtype === 'success' && msg.is_error !== true && answer.trim()
            ? { type: 'run.completed' }
            : { type: 'run.failed', code: 'CLAUDE_PLAN_TURN_FAILED', message: String(msg.result ?? 'Claude did not finish a reply.').slice(0, 300) }
        }
      }
      const code = await exited
      if (!outcome) {
        outcome = abort.signal.aborted ? { type: 'run.cancelled' }
          : { type: 'run.failed', code: 'CLAUDE_PLAN_TURN_FAILED', message: `Claude Code stopped (${code ?? 'signal'}). ${stderr.trim().slice(0, 200)}`.trim() }
      }
    } finally {
      clearTimeout(timer)
      if (child.exitCode === null) child.kill('SIGTERM')
      this.active.delete(request.runId)
      await rm(cwd, { recursive: true, force: true }).catch(() => {})
    }
    if (outcome.type === 'run.completed') {
      state.history = [...history, { role: 'user' as const, content: request.text }, { role: 'assistant' as const, content: answer }].slice(-12)
    }
    yield emit(outcome)
  }
}
