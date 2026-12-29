import { createHash, randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve as resolvePath } from 'node:path'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import type {
  AgentEvent, AgentRequest, AgentRuntime, ApprovalDecision, AuthState, EventPayload, ModelInfo, Session, SessionConfig,
} from '@ghost-bot/shared-types/runtime'
import { hostCliEnv, ownGroup, silenceLimit, silenceMs, silentFor, stopCli, stopOnAbort } from '../host-cli.ts'
import { activeAccountEnv } from '@ghost-bot/shared-types/accounts'
import { completedFileWrites, patchCounts } from '../codex/file-writes.ts'
import { TOOL_DETAIL_MAX, keptOutput } from '@ghost-bot/shared-types/tool-result'

// Ghost Chat on the user's own Claude plan: it runs the unmodified, already signed-in `claude` binary in print
// mode with only the tools of the chosen mode. Outside a project folder, Plan (read only) gets no tools. Ghost Bot never reads, stores or forwards the Claude.ai login.
const exec = promisify(execFile)
const MAX_REPLY = 96 * 1024
const MAX_CONTEXT = 32 * 1024
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
/** Used only when an older Claude Code does not list its models. */
const MODELS = [['sonnet', 'Sonnet 5.6'], ['opus', 'Opus 5.6'], ['haiku', 'Haiku 5.5']] as const
/** The saved id stays short; the run asks for the exact generation the label names. */
const EXACT: Record<string, string> = { sonnet: 'claude-sonnet-5-6', opus: 'claude-opus-5-6', haiku: 'claude-haiku-5-5' }
const PLANS: Record<string, string> = { pro: 'Claude Pro', max: 'Claude Max', ultra: 'Claude Ultra', team: 'Claude Team', enterprise: 'Claude Enterprise' }

export interface ClaudePlanStatus {
  ready: boolean
  detail: string
  tier: string | null
  models: ClaudeModel[]
}
type ClaudeModel = { id: string; label: string; efforts: string[]; defaultEffort: string; exact?: string }

const signedOut = (detail = 'Sign in to Claude Code with your Claude plan (run claude once), then reconnect.'): ClaudePlanStatus =>
  ({ ready: false, detail, tier: null, models: [] })

/** Reads `claude auth status --json`; only a Claude.ai plan login counts, never an API key. */
export function inspectClaudeAuth(stdout: string): ClaudePlanStatus {
  let data: Record<string, unknown>
  try { data = JSON.parse(stdout) as Record<string, unknown> } catch { return signedOut('Claude Code did not report its sign-in status. Update Claude Code.') }
  const plan = typeof data.subscriptionType === 'string' ? PLANS[data.subscriptionType] : undefined
  if (data.loggedIn !== true || data.authMethod !== 'claude.ai') return signedOut()
  if (!plan) return signedOut('Claude Code is signed in without a Pro, Max, Team or Enterprise plan.')
  return { ready: true, tier: plan, detail: `Uses your ${plan} limits through Claude Code. The permission chosen in the chat decides which tools it may use.`,
    models: MODELS.map(([id, label]) => ({ id, label, efforts: EFFORTS, defaultEffort: 'medium' })) }
}

/** The models Claude Code offers this plan, from its answer to `initialize`. */
export function inspectClaudeModels(value: unknown): ClaudeModel[] {
  const list = Array.isArray(value) ? value.map(object) : []
  return list.flatMap(model => {
    const { value: id, displayName, resolvedModel, supportedEffortLevels: levels } = model
    // "default" repeats one of the others.
    if (typeof id !== 'string' || id === 'default' || !/^[a-z0-9][a-z0-9._[\]-]{0,95}$/i.test(id) || model.disabled === true) return []
    const efforts = Array.isArray(levels) ? EFFORTS.filter(level => levels.includes(level)) : []
    return [{ id, label: typeof displayName === 'string' && displayName ? displayName.slice(0, 100) : id, efforts,
      defaultEffort: efforts.includes('medium') ? 'medium' : efforts[0] ?? '',
      ...(typeof resolvedModel === 'string' && /^[a-z0-9][a-z0-9._[\]-]{0,95}$/i.test(resolvedModel) ? { exact: resolvedModel } : {}) }]
  }).slice(0, 64)
}

/** Real home, no app overrides: Claude Code keeps its login and its own install there. */
/** Claude Code retrying the API itself (`system/api_retry`); null for any other message. */
export function claudeApiRetry(msg: Record<string, unknown>): Extract<EventPayload, { type: 'run.reconnecting' }> | null {
  if (msg.type !== 'system' || msg.subtype !== 'api_retry') return null
  return { type: 'run.reconnecting', attempt: typeof msg.attempt === 'number' ? msg.attempt : 1,
    maxAttempts: typeof msg.max_retries === 'number' ? msg.max_retries : null,
    message: typeof msg.error_status === 'number' ? `Claude answered ${msg.error_status}` : 'Connection problem' }
}

export function claudeEnv(command: string, home: string): NodeJS.ProcessEnv {
  return { ...hostCliEnv(command, home), ...activeAccountEnv('claude'), DISABLE_AUTOUPDATER: '1' }
}

const FILE_TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write']
const ALL_TOOLS = [...FILE_TOOLS, 'Bash', 'WebFetch', 'WebSearch']

/** Claude Code's own modes. Only `ask` has someone to answer prompts; elsewhere a prompt is a denial. */
const MODES: Record<string, { mode: string; tools: string[]; ask?: boolean; prompt?: string }> = {
  // Not `--permission-mode plan`: checked on 2026-12-22, that mode reads files outside the project; manual does not.
  'read-only': { mode: 'manual', tools: ['Read', 'Grep', 'Glob'], prompt: 'Read the project and answer with a plan. You cannot change files in this mode.' },
  'ask-approval': { mode: 'manual', tools: ALL_TOOLS, ask: true },
  workspace: { mode: 'acceptEdits', tools: FILE_TOOLS },
  // These two run commands as the user, and commands are not confined to the project.
  auto: { mode: 'auto', tools: ALL_TOOLS },
  'full-access': { mode: 'bypassPermissions', tools: ALL_TOOLS },
}
const APPROVAL_MS = 10 * 60_000

/** A folder that holds the whole home directory is not a project; reading gets no tools there. */
export function projectFolder(workspace: string | undefined, home: string | null): string | null {
  if (!workspace || !home) return null
  const toHome = relative(workspace, home)
  return toHome.startsWith('..') || isAbsolute(toHome) ? workspace : null
}

/** Saved by Claude Code under this id, so a later turn resumes it and `/compact` has something to compact. */
export type ClaudeSaved = { id: string; resume: boolean; compact?: boolean }

/** `mcpConfig` is a file path: the servers' secrets stay out of the command line. */
export function claudePrintArgs(model: string, effort: string, permission?: string, saved?: ClaudeSaved, images = false, mcpConfig?: string): string[] {
  const tools = permission ? MODES[permission] : undefined
  return ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', tools?.tools.join(',') ?? '',
    ...(tools ? ['--permission-mode', tools.mode, '--permission-prompts', tools.ask ? 'host' : 'none'] : []),
    ...(tools?.ask || images ? ['--input-format', 'stream-json'] : []),
    ...(tools?.ask ? ['--permission-prompt-tool', 'stdio'] : []),
    ...(tools?.prompt ? ['--append-system-prompt', tools.prompt] : []),
    // Strict: only the servers Ghost Bot passed, never the user's own Claude Code config.
    '--strict-mcp-config', ...(mcpConfig ? ['--mcp-config', mcpConfig] : []), '--setting-sources', '',
    // Only the compact turn may run a command; typed messages stay plain text.
    ...(saved?.compact ? [] : ['--disable-slash-commands']),
    ...(saved ? [saved.resume ? '--resume' : '--session-id', saved.id] : ['--no-session-persistence']),
    '--model', EXACT[model] ?? model, ...(effort ? ['--effort', effort] : [])]
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

/** Claude Code sends with a saved file the hunks it changed; a new file has none, only its content. */
function changedLines(result: unknown): { added?: number; removed?: number } {
  const { type, structuredPatch, content } = object(result)
  if (type === 'create' && typeof content === 'string') return { added: content ? content.replace(/\n$/, '').split('\n').length : 0, removed: 0 }
  return Array.isArray(structuredPatch) ? patchCounts(structuredPatch.flatMap(hunk => { const { lines } = object(hunk); return Array.isArray(lines) ? lines : [] })) : {}
}

/** Claude Code starts what a failed command printed with its exit code. */
function exitCode(content: unknown): { exitCode?: number } {
  const said = typeof content === 'string' ? content : object(Array.isArray(content) ? content[0] : null).text
  const code = typeof said === 'string' ? /^Exit code (\d{1,9})\b/.exec(said)?.[1] : undefined
  return code ? { exitCode: Number(code) } : {}
}

type Turn = { role: 'user' | 'assistant'; content: string }

export class ClaudePlanCliAdapter implements AgentRuntime {
  readonly id = 'claude-plan'
  private status = signedOut()
  private readonly sessions = new Map<string, { config: SessionConfig; history: Turn[]; saved: boolean }>()
  private readonly active = new Map<string, AbortController>()
  private readonly approvals = new Map<string, { argsHash: string; answer: (allow: boolean) => void }>()
  private probe?: Promise<ClaudePlanStatus>
  private readonly command: string | null
  private readonly home: string | null
  constructor(command: string | null, home: string | null) { this.command = command; this.home = home }

  getStatus(): ClaudePlanStatus { return this.status }

  /** Another account has none of the saved conversations: they start again from the history Ghost Bot keeps. */
  async accountChanged(): Promise<ClaudePlanStatus> {
    for (const abort of this.active.values()) abort.abort()
    for (const state of this.sessions.values()) state.saved = false
    await this.probe
    return this.connect()
  }

  connect(): Promise<ClaudePlanStatus> {
    if (!this.probe) this.probe = this.check().finally(() => { this.probe = undefined })
    return this.probe
  }

  private async check(): Promise<ClaudePlanStatus> {
    if (!this.command || !this.home) return (this.status = signedOut('Install Claude Code in ~/.local/bin/claude.'))
    try {
      const { stdout } = await exec(this.command, ['auth', 'status', '--json'], { timeout: 15_000, maxBuffer: 64 * 1024, windowsHide: true, env: claudeEnv(this.command, this.home) })
      const status = inspectClaudeAuth(stdout)
      const models = status.ready ? await this.discover(this.command, this.home) : []
      this.status = models.length ? { ...status, models } : status
    } catch (error) {
      const out = object(error).stdout
      this.status = typeof out === 'string' && out.trim() ? inspectClaudeAuth(out) : signedOut('Claude Code is not installed or could not start.')
    }
    return this.status
  }

  /** Only the handshake: no message is sent, so no plan limit is used. */
  private async discover(command: string, home: string): Promise<ClaudeModel[]> {
    const child = spawn(command, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '',
      '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence'],
    { cwd: tmpdir(), env: claudeEnv(command, home), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    const timer = setTimeout(() => stopCli(child), 15_000)
    child.on('error', () => {})
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } }) + '\n')
    try {
      for await (const line of createInterface({ input: child.stdout })) {
        let message: Record<string, unknown>
        try { message = object(JSON.parse(line)) } catch { continue }
        if (message.type === 'control_response') return inspectClaudeModels(object(object(message.response).response).models)
      }
      return []
    } finally {
      clearTimeout(timer)
      stopCli(child)
    }
  }

  async authenticate(): Promise<AuthState> { await this.connect(); return this.getAuthStatus() }
  async getAuthStatus(): Promise<AuthState> { return { status: this.status.ready ? 'connected' : 'disconnected', detail: this.status.detail } }
  async listModels(): Promise<ModelInfo[]> {
    return this.status.models.map(m => ({ ...m, permissionModes: Object.keys(MODES) as ModelInfo['permissionModes'], supportsTools: false, supportsAttachments: false }))
  }
  async capabilities() {
    return { streaming: true, cancellation: true, resume: false, approvals: false, usage: false, sandbox: false, models: await this.listModels() }
  }
  async getUsage(): Promise<null> { return null }
  async disconnect(): Promise<void> {
    for (const abort of this.active.values()) abort.abort()
    this.sessions.clear()
  }
  async resolveApproval(decision: ApprovalDecision): Promise<void> {
    const pending = this.approvals.get(decision.approvalId)
    if (!pending || pending.argsHash !== decision.argsHash) throw new Error('That approval is no longer waiting.')
    pending.answer(decision.decision === 'allow-once')
  }
  async cancel(id: string): Promise<void> { this.active.get(id)?.abort() }

  /** Messages added to running turns that Claude Code has not read yet. */
  private steers = new Map<string, { pending: string[]; send: (text: string) => void }>()

  /** Claude Code reads it after the command it is running, within the same turn. */
  async steer(runId: string, text: string): Promise<boolean> {
    const open = this.steers.get(runId)
    if (!open || this.active.get(runId)?.signal.aborted !== false) return false
    open.pending.push(text)
    open.send(text)
    return true
  }

  async createSession(config: SessionConfig): Promise<Session> {
    if (!this.status.ready || !MODES[config.permission]) throw new Error('Claude plan chat does not support this permission mode.')
    const model = this.status.models.find(({ id }) => id === config.modelId)
    if (!model) throw new Error('Select a model your Claude plan offers.')
    if (config.effort && model.efforts.length && !model.efforts.includes(config.effort)) throw new Error('Select a supported effort level.')
    if (this.sessions.size >= 64) this.sessions.delete(this.sessions.keys().next().value!)
    return this.open(randomUUID(), config, false)
  }

  /** Claude Code holds the conversation itself; after a restart only its id is needed. */
  async resumeSession(externalId: string, config: SessionConfig): Promise<Session> {
    const known = this.sessions.get(externalId)
    if (!known) return this.open(externalId, config, true)
    known.config = config
    return { id: externalId, externalId, runtimeId: this.id }
  }

  private open(id: string, config: SessionConfig, saved: boolean): Session {
    this.sessions.set(id, { config, history: (config.history ?? []).slice(-12), saved })
    return { id, externalId: id, runtimeId: this.id }
  }

  async *run(request: AgentRequest): AsyncIterable<AgentEvent> {
    let seq = 0
    const emit = (payload: EventPayload): AgentEvent => ({ ...payload, seq: ++seq, timestamp: new Date().toISOString(), runId: request.runId })
    const state = this.sessions.get(request.session.externalId)
    if (request.session.runtimeId !== this.id || !state || !this.status.ready || !this.command || !this.home) {
      yield emit({ type: 'run.failed', code: 'CLAUDE_PLAN_GATED', message: 'Connect Claude Code in Settings → Accounts.' })
      return
    }
    const history: Turn[] = []
    let bytes = 0
    for (const turn of state.history.slice(-12).reverse()) {
      bytes += Buffer.byteLength(turn.content)
      if (bytes > MAX_CONTEXT) break
      history.unshift(turn)
    }
    const id = request.session.externalId
    const compact = request.text === '/compact'
    if (compact && !state.saved) {
      yield emit({ type: 'run.failed', code: 'CLAUDE_PLAN_NOTHING_TO_COMPACT', message: 'There is nothing to compact yet. Send a message first.' })
      return
    }
    // Saved notes and documents travel inside the user turn, labelled as untrusted data; never in the system prompt.
    const reference = compact ? undefined : request.prepareReferenceContext ? await request.prepareReferenceContext() : request.referenceContext
    // A resumed session already holds the history. A leading slash is wrapped so it is not read as a command.
    const prompt = compact || (!reference && !request.text.startsWith('/') && (state.saved || !history.length))
      ? request.text
      : JSON.stringify({ ...(reference ? { referenceData: reference } : {}), ...(state.saved ? {} : { conversationHistory: history }), latestUserMessage: request.text })
    let missing = false
    let compacted = ''
    const abort = new AbortController()
    this.active.set(request.runId, abort)
    // The person chose a mode with tools, so it also works in the bot's folder outside a project, even the home folder.
    // Reading alone is the default mode: there it still takes a project before anything on this computer is readable.
    const project = state.config.permission === 'read-only' ? projectFolder(state.config.workspace, this.home) : state.config.workspace || this.home
    // Only this throwaway folder is ever removed; a project folder is never touched.
    // It has the same path every turn: Claude Code finds a saved session by its folder.
    const scratch = project ? null : join(tmpdir(), `ghost-claude-chat-${id}`)
    if (scratch) await mkdir(scratch, { recursive: true, mode: 0o700 })
    const cwd = project ?? scratch!
    const permission = project ? state.config.permission : undefined
    const allowed = permission ? MODES[permission]!.tools : []
    const model = this.status.models.find(({ id }) => id === state.config.modelId)
    const effort = model && !model.efforts.length ? '' : state.config.effort ?? model?.defaultEffort ?? 'medium'
    const images = request.attachments ?? []
    const content = images.length ? [{ type: 'text', text: prompt }, ...images.map(image => (
      { type: 'image', source: { type: 'base64', media_type: image.mime, data: image.data } }))] : prompt
    const live = Boolean(request.steerable) && !compact
    // MCP servers only in a mode that asks or decides itself; the daemon already left out every other mode.
    const mcp = permission && (MODES[permission]!.ask || permission === 'auto') ? state.config.mcpServers ?? [] : []
    const mcpDir = mcp.length ? await mkdtemp(join(tmpdir(), 'ghost-claude-mcp-')) : null
    const mcpConfig = mcpDir ? join(mcpDir, 'mcp.json') : undefined
    if (mcpConfig) await writeFile(mcpConfig, JSON.stringify({ mcpServers: Object.fromEntries(mcp.map(server =>
      [server.name, { type: 'stdio', command: server.command, args: server.args, cwd: server.cwd, env: server.env }])) }), { mode: 0o600 })
    const args = claudePrintArgs(model?.exact ?? state.config.modelId, effort, permission, { id, resume: state.saved, compact }, live || Boolean(images.length), mcpConfig)
    // Each message is echoed when Claude Code takes it, which says whether an added one was read.
    const child = spawn(this.command, live ? [...args, '--replay-user-messages'] : args, {
      cwd, env: claudeEnv(this.command, this.home), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: ownGroup,
    })
    stopOnAbort(child, abort.signal)
    if (child.pid) request.onProcess?.(child.pid)
    const asks = Boolean(permission && MODES[permission]!.ask)
    const limitMs = permission && permission !== 'read-only' ? silenceMs.acting : silenceMs.reading
    const silence = silenceLimit(limitMs, () => abort.abort())
    const send = (message: unknown) => child.stdin.write(JSON.stringify(message) + '\n')
    let stderr = ''
    child.stderr.on('data', (d: Buffer) => { if (stderr.length < 2000) stderr += d.toString() })
    child.on('error', () => {})
    child.stdin.on('error', () => {})
    const exited = new Promise<number | null>(resolve => child.on('close', code => resolve(code)))
    if (asks) {
      send({ type: 'control_request', request_id: 'init', request: { subtype: 'initialize' } })
      send({ type: 'user', message: { role: 'user', content } })
    } else if (live) send({ type: 'user', message: { role: 'user', content } })
    else child.stdin.end(images.length ? JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n' : prompt)
    const added = { pending: [] as string[], send: (text: string) => { send({ type: 'user', message: { role: 'user', content: text } }) } }
    if (live) this.steers.set(request.runId, added)
    let answer = ''
    let outcome: EventPayload | undefined
    let contextTokens: number | undefined
    const tools = new Map<string, string>()
    const writes = new Map<string, string>()
    try {
      for await (const line of createInterface({ input: child.stdout, signal: abort.signal })) {
        silence.touch()
        let msg: Record<string, unknown>
        try { msg = object(JSON.parse(line)) } catch { continue }
        if (msg.type === 'system' && msg.subtype === 'init' && msg.apiKeySource !== 'none') {
          outcome = { type: 'run.failed', code: 'CLAUDE_PLAN_NOT_PLAN', message: 'Claude Code is using an API key, not your Claude plan. No reply was used.' }
          abort.abort(); break
        }
        if (msg.type === 'system' && msg.subtype === 'init') state.saved = true
        if (msg.type === 'system' && msg.subtype === 'compact_boundary') {
          const size = object(msg.compact_metadata)
          compacted = `Context compacted (${Number(size.pre_tokens)} → ${Number(size.post_tokens)} tokens).`
        }
        if (msg.type === 'control_request') {
          const ask = object(msg.request)
          const input = object(ask.input)
          let allow = false
          const tool = String(ask.tool_name)
          if (ask.subtype === 'can_use_tool' && (allowed.includes(tool) || (mcp.length > 0 && tool.startsWith('mcp__')))) {
            const approvalId = randomUUID()
            const argsHash = createHash('sha256').update(JSON.stringify([ask.tool_name, input])).digest('hex')
            let timeout: NodeJS.Timeout | undefined
            let stop = () => {}
            const answered = new Promise<boolean>(resolve => {
              stop = () => resolve(false)
              abort.signal.addEventListener('abort', stop, { once: true })
              timeout = setTimeout(stop, APPROVAL_MS)
              this.approvals.set(approvalId, { argsHash, answer: resolve })
            })
            // The card shows the real command or file, so the user knows what "allow" does.
            const target = String(input.command ?? input.file_path ?? input.url ?? input.query ?? JSON.stringify(input))
            yield emit({ type: 'approval.requested', approvalId, tool: String(ask.tool_name), argsHash,
              summary: `${String(ask.tool_name)}: ${target.slice(0, 1500)}`, expiresAt: new Date(Date.now() + APPROVAL_MS).toISOString() })
            silence.pause() // the person deciding is not silence
            allow = await answered
            silence.touch()
            clearTimeout(timeout)
            abort.signal.removeEventListener('abort', stop)
            this.approvals.delete(approvalId)
          }
          if (!abort.signal.aborted) send({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id,
            response: allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The user did not allow this.' } } })
          continue
        }
        // The CLI retries on its own; the chat says so and Ghost Bot does not retry on top of it.
        const retrying = claudeApiRetry(msg)
        if (retrying) {
          yield emit(retrying)
          continue
        }
        // Whole messages carry what the panel shows: the tools Claude ran and how full its context is.
        if (msg.type === 'assistant' || msg.type === 'user') {
          const message = object(msg.message)
          if (msg.isReplay === true) {
            const said = typeof message.content === 'string' ? message.content
              : String(object(Array.isArray(message.content) ? message.content[0] : null).text ?? '')
            const read = added.pending.indexOf(said)
            if (read >= 0) added.pending.splice(read, 1)
          }
          const usage = object(message.usage)
          const used = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']
            .reduce((sum, key) => sum + (typeof usage[key] === 'number' ? usage[key] as number : 0), 0)
          if (msg.type === 'assistant' && used) contextTokens = used
          for (const part of Array.isArray(message.content) ? message.content.map(object) : []) {
            if (part.type === 'tool_use' && typeof part.id === 'string' && !tools.has(part.id)) {
              const input = object(part.input)
              tools.set(part.id, String(part.name))
              if ((part.name === 'Edit' || part.name === 'Write') && typeof input.file_path === 'string') writes.set(part.id, input.file_path)
              yield emit({ type: 'tool.started', tool: String(part.name), callId: part.id,
                summary: String(input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? '').slice(0, TOOL_DETAIL_MAX) })
            }
            if (part.type === 'tool_result' && typeof part.tool_use_id === 'string' && tools.has(part.tool_use_id)) {
              const written = part.is_error === true ? undefined : writes.get(part.tool_use_id)
              const writtenPaths = written ? completedFileWrites({ type: 'fileChange', status: 'completed', changes: [{ path: written, kind: { type: 'update' } }] }, cwd) : []
              yield emit({ type: 'tool.completed', tool: tools.get(part.tool_use_id)!, callId: part.tool_use_id, summary: part.is_error === true ? 'failed' : 'ok',
                output: keptOutput(part.content), ...(part.is_error === true ? exitCode(part.content) : {}), ...(writtenPaths.length ? { writtenPaths, edits: [{ path: resolvePath(cwd, writtenPaths[0]!), ...changedLines(msg.tool_use_result) }] } : {}) })
            }
          }
        }
        const event = object(msg.event)
        const block = object(msg.type === 'stream_event' && event.type === 'content_block_start' ? event.content_block : null)
        if (block.type === 'text' && answer && !answer.endsWith('\n')) {
          answer += '\n\n'
          yield emit({ type: 'message.delta', text: '\n\n' })
        }
        if (block.type === 'tool_use' && !allowed.includes(String(block.name))) {
          outcome = { type: 'run.failed', code: 'CLAUDE_PLAN_TOOL_BLOCKED', message: 'Claude tried to use a tool this mode does not allow.' }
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
          const windows = Object.values(object(msg.modelUsage)).map(value => object(value).contextWindow)
            .filter((value): value is number => typeof value === 'number')
          if (contextTokens) yield emit({ type: 'usage.updated', usage: { source: 'provider', observedAt: new Date().toISOString(),
            windows: [], contextTokens, ...(windows.length ? { contextWindow: Math.max(...windows) } : {}) } })
          // One added too late for this turn gets its own, which ends with another result.
          if (added.pending.length && msg.subtype === 'success' && msg.is_error !== true) continue
          this.steers.delete(request.runId)
          if (asks || live) child.stdin.end()
          if (compacted) {
            answer = compacted
            yield emit({ type: 'message.delta', text: compacted })
          }
          outcome = msg.subtype === 'success' && msg.is_error !== true && answer.trim()
            ? { type: 'run.completed' }
            : { type: 'run.failed', code: 'CLAUDE_PLAN_TURN_FAILED', message: (String(msg.result ?? '').trim() || 'Claude did not finish a reply.').slice(0, 300) }
          break
        }
      }
      child.stdout.resume()
      // The reply is in: a command Claude left running may hold the output open, so it gets 5 seconds, not forever.
      const code = await (outcome ? Promise.race([exited, new Promise<null>(resolve => setTimeout(resolve, 5000, null).unref())]) : exited)
      missing = state.saved && !answer && stderr.includes('No conversation found')
      if (!outcome) {
        outcome = silence.fired() ? { type: 'run.failed', code: 'CLAUDE_PLAN_SILENT', message: silentFor('Claude', limitMs) }
          : abort.signal.aborted ? { type: 'run.cancelled' }
          : { type: 'run.failed', code: 'CLAUDE_PLAN_TURN_FAILED', message: `Claude Code stopped (${code ?? 'signal'}). ${stderr.trim().slice(0, 200)}`.trim() }
      }
    } finally {
      silence.clear()
      stopCli(child)
      this.active.delete(request.runId)
      this.steers.delete(request.runId)
      if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => {})
      if (mcpDir) await rm(mcpDir, { recursive: true, force: true }).catch(() => {})
    }
    if (missing) {
      // The saved session is gone: start it again from the history Ghost Bot keeps.
      state.saved = false
      yield* this.run(request)
      return
    }
    if (outcome.type === 'run.completed' && !compact) {
      state.history = [...history, { role: 'user' as const, content: request.text }, { role: 'assistant' as const, content: answer }].slice(-12)
    }
    yield emit(outcome)
  }
}
