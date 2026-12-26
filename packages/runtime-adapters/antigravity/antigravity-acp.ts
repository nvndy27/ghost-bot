import { identifyAntigravityWorkspace, prepareWorkspaceMount, sandboxWorkspaceArgs, startAntigravityKeyringProxy, type WorkspaceIdentity } from './workspace-sandbox.ts'
import { createHash, randomUUID } from 'node:crypto'
import { antigravityCliArgs, runAntigravityCli, saveImages } from './antigravity-cli.ts'
import { projectFolder } from '../claude/claude-plan-cli.ts'
import { execFile, spawn } from 'node:child_process'
import { access, copyFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import type {
  AgentEvent, AgentRequest, AgentRuntime, AuthState, EventPayload, ModelInfo, Session, SessionConfig,
} from '@ghost-bot/shared-types/runtime'
import { hostCliEnv, quoteSaid, silenceLimit, silenceMs, silentFor } from '../host-cli.ts'
import { activeAccount, accountEmail, accountEnv } from '@ghost-bot/shared-types/accounts'
import { IsolatedTextTerminationUncertain, type IsolatedTextBinding, type IsolatedTextRuntime } from '../isolated-text.ts'
import { JsonRpcClientError, JsonRpcStdioClient } from '../json-rpc-client.ts'

const exec = promisify(execFile)
const windows = process.platform === 'win32'
const MAX_REPLY = 96 * 1024
const MAX_CONTEXT = 32 * 1024
/** agy starts slowly on a busy or first-run machine (Windows Defender scans it): its version and each ACP step get time. */
const VERSION_MS = 15_000
const ACP_STEP_MS = 45_000
/** A failed connect that may pass on its own is tried again after these waits. */
export const CONNECT_RETRY_MS = [5_000, 15_000, 45_000, 120_000]
const MAX_SESSIONS = 32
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

/** `said`: the last lines agy wrote to stderr, which name why it quit. */
export function safeFailure(error: unknown, said = ''): string {
  if (error instanceof JsonRpcClientError) {
    if (error.rpcCode === -32000) return 'Sign in with a personal Google account using agy, then reconnect.'
    if (error.code === 'TIMEOUT') return 'Antigravity timed out. No request was retried.'
    if (['PROCESS_EXITED', 'PROCESS_ERROR', 'TRANSPORT_ERROR'].includes(error.code)) {
      return `Antigravity quit before finishing the reply.${quoteSaid(said)} Retry to ask again.`
    }
    return 'Antigravity rejected the request. Check the subscription and remaining quota in the official CLI.'
  }
  return error instanceof AntigravityGateError ? error.message : 'Antigravity could not start. Check the official CLI installation.'
}

class AntigravityGateError extends Error {}

/** Bounded official metadata command in its own Linux group. Never log output,
 * use a shell, or treat an unobserved close as success. */
async function isolatedMetadata(command:string,args:string[],env:NodeJS.ProcessEnv,signal?:AbortSignal):Promise<string>{
  if(process.platform!=='linux')throw new AntigravityGateError('Isolated metadata process ownership is not verified here.')
  signal?.throwIfAborted()
  const child=spawn(command,args,{env,detached:true,stdio:['ignore','pipe','ignore'],windowsHide:true})
  return new Promise<string>((resolve,reject)=>{
    let finished=false,invalid=false,stopping=false,bytes=0
    const chunks:Buffer[]=[]
    let forceTimer:ReturnType<typeof setTimeout>|undefined
    let reapTimer:ReturnType<typeof setTimeout>|undefined
    const groupGone=()=>{
      if(!child.pid)return true
      try{process.kill(-child.pid,0);return false}catch(error){return (error as NodeJS.ErrnoException).code==='ESRCH'}
    }
    const signalOwned=(name:NodeJS.Signals)=>{
      if(child.pid&&child.exitCode===null&&child.signalCode===null){try{process.kill(-child.pid,name)}catch{/* close/group proof below */}}
    }
    const done=(error?:Error)=>{
      if(finished)return
      finished=true;clearTimeout(timer);clearTimeout(forceTimer);clearTimeout(reapTimer);signal?.removeEventListener('abort',stop)
      if(error)reject(error);else resolve(Buffer.concat(chunks).toString('utf8'))
    }
    const stop=()=>{
      if(stopping||finished)return
      stopping=true;invalid=true
      signalOwned('SIGTERM')
      forceTimer=setTimeout(()=>signalOwned('SIGKILL'),500)
      reapTimer=setTimeout(()=>done(new IsolatedTextTerminationUncertain()),2000)
    }
    const timer=setTimeout(stop,VERSION_MS)
    signal?.addEventListener('abort',stop,{once:true})
    if(signal?.aborted)stop()
    child.stdout.on('data',(chunk:Buffer)=>{
      bytes+=chunk.length
      if(bytes>4096){stop();return}
      chunks.push(chunk)
    })
    child.once('error',()=>{invalid=true;stop()})
    child.once('close',code=>{
      if(!groupGone())done(new IsolatedTextTerminationUncertain())
      else if(invalid||code!==0)done(new AntigravityGateError('Isolated provider metadata did not complete.'))
      else done()
    })
  })
}


/** A slow start or an agy that quit: worth one more try. Sign-in, plan and policy refusals are not. */
export function reopenable(error: unknown): boolean {
  if (error instanceof JsonRpcClientError) return ['TIMEOUT', 'PROCESS_EXITED', 'PROCESS_ERROR', 'TRANSPORT_ERROR'].includes(error.code)
  return Boolean(error && typeof error === 'object' && (error as { killed?: boolean }).killed) // `agy --version` timed out
}
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

const validThoughtLevels = new Set(['low', 'medium', 'high', 'xhigh', 'max'])

function selectedOption(value: unknown, id: string): Record<string, unknown> {
  const options = object(value).configOptions
  return Array.isArray(options) ? options.map(object).find(o => o.id === id) ?? {} : {}
}

export function inspectAntigravitySession(value: unknown): { id: string; tier: string; model: AntigravityStatus['models'][number]; offered: string[] } {
  const data = object(value)
  const tier = object(object(object(data._meta).antigravity).tier)
  const plan = typeof tier.id === 'string' ? personalTier.exec(tier.id)?.[1] as keyof typeof tierLabels | undefined : undefined
  if (!plan) {
    throw new AntigravityGateError('A personal Google AI Plus, Pro or Ultra plan was not verified. API key and enterprise fallback are disabled.')
  }
  const id = data.sessionId
  if (typeof id !== 'string' || !id || id.length > 256) throw new AntigravityGateError('Antigravity did not start a session.')
  return { id, tier: tierLabels[plan], model: inspectModel(data),
    offered: modelOptions(data).map(o => o.value).filter((v): v is string => typeof v === 'string').slice(0, 64) }
}

/** ACP may list the choices flat or in named groups. */
function modelOptions(data: unknown): Record<string, unknown>[] {
  const { options } = selectedOption(data, 'model')
  return Array.isArray(options) ? options.map(object).flatMap(o => Array.isArray(o.options) ? o.options.map(object) : [o]) : []
}

/** The model a session is on now, with the thinking levels agy reports for that model. */
function inspectModel(data: unknown): AntigravityStatus['models'][number] {
  const modelOption = selectedOption(data, 'model')
  const thought = selectedOption(data, 'thought_level')
  const model = modelOptions(data).find(m => m.value === modelOption.currentValue)
  const modelId = model?.value
  if (typeof modelId !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,95}$/i.test(modelId)) {
    throw new AntigravityGateError('Antigravity did not report a usable model.')
  }
  const efforts = Array.isArray(thought.options) ? [...new Set(thought.options.map(object)
    .map(o => o.value).filter((v): v is string => typeof v === 'string' && validThoughtLevels.has(v)))] : []
  const defaultEffort = thought.currentValue
  // Some models have no thinking levels at all.
  if (!Array.isArray(thought.options) || !thought.options.length) return { id: modelId, label: modelLabel(model, modelId), efforts: [], defaultEffort: '' }
  if (typeof defaultEffort !== 'string' || !efforts.includes(defaultEffort)) {
    throw new AntigravityGateError('Antigravity did not report the current model’s thinking levels.')
  }
  return { id: modelId, label: modelLabel(model, modelId), efforts, defaultEffort }
}

const modelLabel = (model: Record<string, unknown> | undefined, id: string) =>
  typeof model?.name === 'string' && /^[a-z0-9 ._()-]{1,100}$/i.test(model.name) ? model.name : id

async function selectModel(lease: AcpLease, id: string, signal?: AbortSignal): Promise<AntigravityStatus['models'][number]> {
  const model = inspectModel(await lease.rpc.request('session/set_config_option', { sessionId: lease.current.id, configId: 'model', value: id }, { signal }))
  if (model.id !== id) throw new AntigravityGateError('Antigravity did not switch to the selected model. No prompt was sent.')
  return model
}

function matchesModel(requested: string, known: AntigravityStatus['models'][number]): boolean {
  return requested === known.id || known.efforts.some(effort => requested === `${known.id}-${effort}`)
}

/** agy marks its newer sign-in with an empty file in the home folder; without it a separate home looks signed out. */
export async function carrySignInMarker(home: string, isolated: string): Promise<void> {
  const marker = join('.gemini', 'antigravity-unified-session')
  if (!await access(join(home, marker)).then(() => true, () => false)) return
  await mkdir(join(isolated, '.gemini'), { recursive: true, mode: 0o700 })
  await writeFile(join(isolated, marker), '')
}

const TOKEN = join('antigravity-cli', 'antigravity-oauth-token-unified')
/** An added account keeps its sign-in in a file; `agy acp` reads it from the Gemini folder it is given. */
export async function carryAccountToken(accountHome: string, geminiDir: string): Promise<void> {
  await mkdir(join(geminiDir, 'antigravity-cli'), { recursive: true, mode: 0o700 })
  await copyFile(join(accountHome, '.gemini', TOKEN), join(geminiDir, TOKEN))
  await copyFile(join(accountHome, '.gemini', TOKEN + '-session'), join(geminiDir, TOKEN + '-session')).catch(() => {})
}

function isolatedEnv(root: string, command: string, fileBackedOnly=false): NodeJS.ProcessEnv {
  // Windows keeps the sign-in in Credential Manager, which belongs to the account and not to this folder.
  if (windows) return hostCliEnv(command, root)
  return {
    HOME: root, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
    XDG_CONFIG_HOME: join(root, 'xdg-config'), XDG_CACHE_HOME: join(root, 'cache'),
    XDG_DATA_HOME: join(root, 'data'), XDG_STATE_HOME: join(root, 'state'),
    ...(!fileBackedOnly?{DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS}:{}),
    TERM: 'dumb',
  }
}

type Turn = { role: 'user' | 'assistant'; content: string }
type StoredSession = { config: SessionConfig; history: Turn[] }
type ActiveTurn = { id: string; agentId: string; sessionId: string; abort: AbortController; done: Promise<void> }
type AcpLease = { rpc: JsonRpcStdioClient; root: string; current: ReturnType<typeof inspectAntigravitySession>; stopProxy?: () => void }

export class AntigravityAcpAdapter implements AgentRuntime, IsolatedTextRuntime {
  readonly id = 'antigravity-acp'
  private status = disconnected()
  private readonly workspaceGrants = new Map<string, WorkspaceIdentity>()
  private readonly sessions = new Map<string, StoredSession>()
  private stderrTail: string[] = []
  private active?: ActiveTurn
  private probe?: Promise<AntigravityStatus>
  private retryTimer?: ReturnType<typeof setTimeout>
  private retries = 0
  private stopped = false
  private readonly command: string | null
  private readonly allow: boolean
  private readonly home: string | null
  constructor(command: string | null, allow = process.platform === 'linux', home: string | null = null) { this.command = command; this.allow = allow; this.home = home }
  private modes(): ('read-only' | 'workspace' | 'auto' | 'full-access')[] {
    return ['read-only', ...(this.status.workspaceAuto ? ['workspace' as const] : []), ...(this.home ? ['auto' as const, 'full-access' as const] : [])]
  }

  getStatus(): AntigravityStatus { return this.status }
  /** False once the session made room for newer ones. */
  hasSession(externalId: string): boolean { return this.sessions.has(externalId) }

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
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    let lease: AcpLease | undefined
    try {
      lease = await this.open()
      // The model in use comes first; each other one is selected once, because thinking levels belong to the model.
      const models = [lease.current.model]
      for (const id of lease.current.offered) {
        if (id !== models[0]!.id) await selectModel(lease, id).then(model => models.push(model), () => { /* not usable on this plan */ })
      }
      const preview = await this.open(undefined, undefined, undefined, 'probe').catch(() => undefined)
      if (preview) await this.release(preview.rpc, preview.root, preview.stopProxy)
      if (!this.stopped) {
        this.status = { ready: true, workspaceAuto: Boolean(preview), detail: preview ? 'Personal subscription verified. Accept edits can be allowed per bot; extra AI credits disabled.' : 'Personal subscription verified. Text only; Accept edits is unavailable.',
          tier: lease.current.tier, models }
        this.retries = 0
      }
    } catch (error) {
      this.status = { ...disconnected(), detail: safeFailure(error) }
      // A start that was only slow is tried again by itself, waiting longer each time.
      const wait = CONNECT_RETRY_MS[this.retries]
      if (!this.stopped && wait !== undefined && reopenable(error)) {
        this.retries += 1
        this.status.detail = `Antigravity did not start in time. Trying again in ${wait / 1000} seconds.`
        this.retryTimer = setTimeout(() => { this.retryTimer = undefined; void this.connect() }, wait)
        this.retryTimer.unref?.()
      }
    } finally {
      if (lease) await this.release(lease.rpc, lease.root, lease.stopProxy)
    }
    return this.status
  }

  private async removeIsolatedRoot(root:string){
    await rm(root,{recursive:true,force:true})
    try{await access(root)}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error}
    throw new IsolatedTextTerminationUncertain()
  }
  private async release(rpc: JsonRpcStdioClient, root: string, stopProxy?: () => void, isolated=false): Promise<void> {
    try { await rpc.close() } finally { stopProxy?.() }
    if(isolated)await this.removeIsolatedRoot(root)
    else await rm(root, { recursive: true, force: true }).catch(() => {})
  }

  private async open(signal?: AbortSignal, onText?: (text: string) => void, onTool?: () => void, workspace?: WorkspaceIdentity | 'probe', readOnly = false, onActivity?: () => void, isolated?: {account:NonNullable<ReturnType<typeof activeAccount>>;binding:IsolatedTextBinding}): Promise<AcpLease> {
    if (!this.allow || this.stopped || !this.command) throw new AntigravityGateError('Install the official Antigravity CLI (agy), then reconnect.')
    const versionEnv=windows ? hostCliEnv(this.command,this.home??tmpdir()) : {PATH:'/usr/bin:/bin'}
    const stdout=isolated?await isolatedMetadata(this.command,['--version'],versionEnv,signal):(await exec(this.command, ['--version'], {
      timeout: VERSION_MS, maxBuffer: 1024, windowsHide: true, env:versionEnv, signal,
    })).stdout
    if (isolated && (!this.isolatedVersion(stdout)||isolated.binding.policyVersion!=='agy-isolated-v1:'+stdout.trim())) throw new AntigravityGateError('The isolated planner requires a verified standalone CLI mode.')
    if (!supportedAntigravityVersion(stdout)) throw new AntigravityGateError('Ghost Chat needs Antigravity CLI 1.5.23 or a later 1.x version. Update agy, then reconnect.')
    const root = await mkdtemp(join(tmpdir(), 'ghost-agy-chat-'))
    const scratch = workspace ? join(root, 'profile') : root
    const profile = join(scratch, isolated ? '.gemini' : 'google')
    const cwd = join(root, 'empty-workspace')
    const settingsDir = join(profile, 'antigravity-cli')
    let rpc: JsonRpcStdioClient | undefined
    let stopProxy: (() => void) | undefined
    let mount: Awaited<ReturnType<typeof prepareWorkspaceMount>> | undefined
    try {
      await mkdir(settingsDir, { recursive: true, mode: 0o700 })
      await mkdir(cwd, { mode: 0o700 })
      const currentAccount = activeAccount('antigravity')
      if(isolated && (!currentAccount || currentAccount.id!==isolated.account.id || currentAccount.home!==isolated.account.home))throw new AntigravityGateError('The selected isolated account changed.')
      const account=isolated?.account??currentAccount
      if (account) await carryAccountToken(account.home, profile)
      else if (this.home) await carrySignInMarker(this.home, scratch)
      const tokenStore: NodeJS.ProcessEnv = account ? { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: 'true' } : {}
      const policy = join(settingsDir, 'settings.json')
      const mode = workspace && !readOnly ? 'accept-edits' : 'plan'
      const settings = readOnly && workspace ? antigravityProjectReadSettings : workspace ? {
        useG1Credits: false, toolPermission: 'request-review', agentMode: mode, allowNonWorkspaceAccess: false,
        permissions: { allow: ['read_file(/workspace)', 'write_file(/workspace)'],
          deny: ['command(*)', 'mcp(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'read_file(/profile)', 'read_file(/dbus-keyring)', 'write_file(/profile)', 'write_file(/tmp)'] },
      } : isolated ? {...antigravityReadOnlySettings,allowNonWorkspaceAccess:false,sharedServer:'off',historySize:0} : antigravityReadOnlySettings
      await writeFile(policy, JSON.stringify(settings), { mode: 0o600, flag: 'wx' })
      if(isolated)await this.assertIsolatedAccount(isolated.binding,isolated.account,root,signal)
      const cliArgs = [...(isolated?['--no-server']:[]),'acp', '--gemini-dir', workspace ? '/profile/google' : profile, '--sandbox', '--disable-telemetry', '--include-default-customizations=false']
      const proxy = workspace ? await startAntigravityKeyringProxy(root) : undefined
      stopProxy = proxy?.close
      if (workspace && workspace !== 'probe') mount = await prepareWorkspaceMount(workspace)
      const argv = proxy ? sandboxWorkspaceArgs({
        workspaceMount: mount ? [readOnly ? '--ro-bind-fd' : '--bind-fd', '3', '/workspace'] : ['--bind', cwd, '/workspace'],
        profile: scratch, policy, proxySocket: proxy.socket, executable: this.command, cliArgs, masks: mount?.masks,
      }) : cliArgs
      let sessionId = ''
      this.stderrTail = []
      rpc = new JsonRpcStdioClient({
        command: proxy?.command ?? this.command, cwd,
        env: { ...(workspace ? { PATH: '/usr/bin:/bin', HOME: '/profile', LANG: 'C.UTF-8', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dbus-keyring', TERM: 'dumb' } : isolatedEnv(root, this.command,Boolean(isolated))), ...tokenStore },
        args: argv, ...(mount ? { extraFds: [mount.dir.fd] } : {}),
        defaultTimeoutMs: ACP_STEP_MS, shutdownGraceMs: 1000, ...(isolated?{isolatedProcessGroup:true}:{}),
        ...(isolated?{onMalformedPayload:()=>onTool?.()}:{}),
        onStderrLine: line => { if (!isolated && line.trim()) this.stderrTail = [...this.stderrTail, line.trim()].slice(-3) },
        onServerRequest: ({ method }) => {
          if(isolated)onTool?.()
          if (method === 'session/request_permission') return { outcome: { outcome: 'cancelled' } }
          throw new Error('Ghost Chat grants no ACP tools or filesystem callbacks.')
        },
        onNotification: ({ method, params }) => {
          if (method !== 'session/update') {if(isolated)onTool?.();return}
          const p = object(params)
          if (!sessionId || p.sessionId !== sessionId) {if(isolated)onTool?.();return}
          onActivity?.()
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
      if (rpc) {
        try{await this.release(rpc, root, stopProxy,Boolean(isolated))}catch(error){if(isolated)throw new IsolatedTextTerminationUncertain();throw error}
      }
      else {
        stopProxy?.()
        if(isolated){try{await this.removeIsolatedRoot(root)}catch{throw new IsolatedTextTerminationUncertain()}}
        else await rm(root, { recursive: true, force: true }).catch(() => {})
      }
      throw error
    } finally {
      await mount?.dir.close()
    }
  }

  private isolatedVersion(value:string){
    const match=/^1\.(\d{1,4})\.(\d{1,4})$/.exec(value.trim())
    return Boolean(match&&(Number(match[1])>6||Number(match[1])===6&&Number(match[2])>=1))
  }
  private async isolatedEmail(env:NodeJS.ProcessEnv,signal?:AbortSignal){
    if(!this.command)throw new AntigravityGateError('Antigravity is unavailable.')
    const output=await isolatedMetadata(this.command,['--no-server','login','--status'],env,signal)
    const identity=accountEmail('antigravity',output)?.trim().toLowerCase()
    if(!identity||!/^\S+@\S+\.\S+$/.test(identity))throw new AntigravityGateError('The selected account could not be independently verified.')
    return identity
  }
  private accountFingerprint(accountId:string,email:string){
    return createHash('sha256').update(JSON.stringify([this.id,accountId,email])).digest('hex')
  }
  private async assertIsolatedAccount(binding:IsolatedTextBinding,account:NonNullable<ReturnType<typeof activeAccount>>,root:string,signal?:AbortSignal){
    const email=await this.isolatedEmail({...isolatedEnv(root,this.command!,true),AGY_CLI_FORCE_FILE_TOKEN_STORAGE:'true'},signal)
    if(this.accountFingerprint(account.id,email)!==binding.accountFingerprint)throw new AntigravityGateError('The copied isolated profile is not the selected account.')
  }

  private isolatedQuarantine=false
  async prepareIsolatedText(modelId:string,effort:string,signal?:AbortSignal):Promise<IsolatedTextBinding>{
    if(this.isolatedQuarantine)throw new IsolatedTextTerminationUncertain()
    if(process.platform!=='linux')throw new AntigravityGateError('Isolated provider process-group shutdown is not verified on this platform.')
    if(!this.command||!this.allow||this.stopped||!this.status.ready||!this.status.tier)throw new AntigravityGateError('Connect the personal subscription before reviewing a planner.')
    // An ordinary keyring can change under the app. This route deliberately requires
    // the user's explicitly selected file-backed profile; never fall back to keyring/API.
    const account=activeAccount('antigravity')
    if(!account)throw new AntigravityGateError('Select an added Antigravity account to verify isolated planning.')
    const wanted=this.status.models.find(model=>model.id===modelId)
    if(!wanted||(wanted.efforts.length&&!wanted.efforts.includes(effort)))throw new AntigravityGateError('The selected isolated model or thinking level is unavailable.')
    const env={...hostCliEnv(this.command,account.home),...accountEnv('antigravity',account.home)}
    const guarded=async<T>(operation:()=>Promise<T>)=>{try{return await operation()}catch(error){if(error instanceof IsolatedTextTerminationUncertain)this.isolatedQuarantine=true;throw error}}
    const version=(await guarded(()=>isolatedMetadata(this.command!,['--version'],env,signal))).trim()
    if(!this.isolatedVersion(version))throw new AntigravityGateError('The isolated planner requires standalone CLI 1.6.1 or later 1.x.')
    const email=await guarded(()=>this.isolatedEmail(env,signal))
    const current=activeAccount('antigravity')
    if(!current||current.id!==account.id||current.home!==account.home)throw new AntigravityGateError('The selected account changed.')
    return {runtimeId:this.id,accountFingerprint:this.accountFingerprint(account.id,email),modelId:wanted.id,effort,tier:this.status.tier,policyVersion:'agy-isolated-v1:'+version}
  }

  async runIsolatedText(binding:IsolatedTextBinding,text:string,signal:AbortSignal,revalidate:()=>Promise<void>|void):Promise<string>{
    if(this.isolatedQuarantine)throw new IsolatedTextTerminationUncertain()
    if(this.active||this.probe||this.queued.size)throw new AntigravityGateError('Antigravity is busy. Review again when it is idle.')
    if(binding.runtimeId!==this.id||Buffer.byteLength(text,'utf8')>MAX_CONTEXT||!text.trim())throw new AntigravityGateError('Invalid bounded planner request.')
    signal.throwIfAborted()
    const abort=new AbortController()
    const cancel=()=>abort.abort()
    signal.addEventListener('abort',cancel,{once:true})
    let settle=()=>{}
    const done=new Promise<void>(resolve=>{settle=resolve})
    const id=randomUUID()
    this.active={id,agentId:'isolated-planner',sessionId:id,abort,done}
    let lease:AcpLease|undefined
    let reply='',tool=false,overflow=false,promptSent=false
    let failure:Error|undefined
    let silence:ReturnType<typeof silenceLimit>|undefined
    try{
      const current=await this.prepareIsolatedText(binding.modelId,binding.effort,abort.signal)
      if(JSON.stringify(current)!==JSON.stringify(binding))throw new AntigravityGateError('The selected account, plan or model changed.')
      const account=activeAccount('antigravity')
      if(!account)throw new AntigravityGateError('The selected account changed.')
      lease=await this.open(abort.signal,chunk=>{
        if(!promptSent){tool=true;abort.abort();return}
        if(Buffer.byteLength(reply)+Buffer.byteLength(chunk)>MAX_REPLY){overflow=true;abort.abort()}
        else reply+=chunk
      },()=>{tool=true;abort.abort()},undefined,false,()=>silence?.touch(),{account,binding})
      if(lease.current.tier!==binding.tier)throw new AntigravityGateError('The personal subscription changed.')
      if(lease.current.model.id!==binding.modelId)lease.current.model=await selectModel(lease,binding.modelId,abort.signal)
      if(lease.current.model.efforts.length&&!lease.current.model.efforts.includes(binding.effort))throw new AntigravityGateError('The selected thinking level changed.')
      const levels=lease.current.model.efforts.length>0
      const selected=await lease.rpc.request('session/set_config_option',{sessionId:lease.current.id,...(levels?{configId:'thought_level',value:binding.effort}:{configId:'model',value:binding.modelId})},{signal:abort.signal})
      if(selectedOption(selected,'mode').currentValue!=='plan'||selectedOption(selected,'model').currentValue!==binding.modelId||
         (levels&&selectedOption(selected,'thought_level').currentValue!==binding.effort))throw new AntigravityGateError('The isolated mode, model or effort was not confirmed.')
      await this.assertIsolatedAccount(binding,account,lease.root,abort.signal)
      await revalidate()
      abort.signal.throwIfAborted()
      if(activeAccount('antigravity')?.id!==account.id||tool)throw new AntigravityGateError('The isolated account or tool boundary changed.')
      silence=silenceLimit(silenceMs.antigravityReading,()=>abort.abort())
      promptSent=true
      const result=object(await lease.rpc.request('session/prompt',{sessionId:lease.current.id,prompt:[{type:'text',text}]},{signal:abort.signal,timeoutMs:0}))
      if(result.stopReason!=='end_turn'||overflow||tool||abort.signal.aborted||!reply.trim())throw new AntigravityGateError('The isolated planner did not finish a valid text reply.')
      await this.assertIsolatedAccount(binding,account,lease.root,abort.signal)
      await revalidate()
      if(activeAccount('antigravity')?.id!==account.id||tool||abort.signal.aborted)throw new AntigravityGateError('The isolated account or scope changed before reply acceptance.')
    }catch(error){
      if(error instanceof IsolatedTextTerminationUncertain){this.isolatedQuarantine=true;failure=error}
      else failure=new AntigravityGateError('Isolated planning stopped. No automatic retry was made.')
    }finally{
      silence?.clear();signal.removeEventListener('abort',cancel)
      try{
        if(lease){
          if(abort.signal.aborted){try{lease.rpc.notify('session/cancel',{sessionId:lease.current.id})}catch{/* transport closed */}}
          try{await this.release(lease.rpc,lease.root,lease.stopProxy,true)}catch{this.isolatedQuarantine=true;failure=new IsolatedTextTerminationUncertain()}
        }
      }finally{this.active=undefined;settle()}
    }
    if(failure)throw failure
    if(signal.aborted)throw new AntigravityGateError('Isolated planning was cancelled. No automatic retry was made.')
    return reply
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
    clearTimeout(this.retryTimer)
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
    if (!this.status.ready || (!commands && config.permission !== 'read-only' &&
      (config.permission !== 'workspace' || !await this.hasWorkspaceGrant(config.agentId, config.workspace)))) throw new Error('Antigravity subscription text chat is not authorized.')
    const model = this.status.models.find(m => matchesModel(config.modelId, m))
    if (!model) throw new Error('Select a model reported by Antigravity.')
    if (config.effort && model.efforts.length && !model.efforts.includes(config.effort)) {
      throw new Error('Select a thinking level supported by the connected Antigravity model.')
    }
    const id = randomUUID()
    // The oldest conversation that is not answering makes room; the daemon seeds it again from its history when used.
    for (const old of this.sessions.keys()) {
      if (this.sessions.size < MAX_SESSIONS) break
      if (old !== this.active?.sessionId) this.sessions.delete(old)
    }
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
    const images = request.attachments ?? []
    if (request.session.runtimeId !== this.id || !state || this.stopped || !this.status.ready) {
      yield emit({ type: 'run.failed', code: 'ANTIGRAVITY_GATED', message: 'Antigravity is not connected for this chat. Reconnect it in Settings → Accounts.' })
      return
    }
    const abort = new AbortController()
    let settle = () => {}
    const done = new Promise<void>(resolve => { settle = resolve })
    this.active = { id: request.runId, agentId: state.config.agentId, sessionId: request.session.externalId, abort, done }
    let lease: AcpLease | undefined
    let answer = ''
    let overflow = false
    let toolAttempt = false
    let seq = 0
    let ended = false
    const written: string[] = []
    let wake = () => {}
    let outcome: EventPayload = { type: 'run.completed' }
    let silence: ReturnType<typeof silenceLimit> | undefined
    const permission = state.config.permission
    if (permission === 'auto' || permission === 'full-access') {
      const silence = silenceLimit(silenceMs.acting, () => abort.abort())
      let saved: Awaited<ReturnType<typeof saveImages>> | undefined
      try {
        if (images.length) saved = await saveImages(images)
        const text = request.text + (saved?.note ?? '')
        const model = this.status.models.find(m => matchesModel(state.config.modelId, m))
        const effort = model && !model.efforts.length ? '' : state.config.effort ?? model?.defaultEffort ?? 'medium'
        const reference = request.prepareReferenceContext ? await request.prepareReferenceContext() : request.referenceContext
        const prompt = state.history.length || reference
          ? JSON.stringify({ ...(reference ? { referenceData: reference } : {}), conversationHistory: state.history.slice(-12), latestUserMessage: text })
          : text
        for await (const event of runAntigravityCli({ command: this.command!, home: this.home!, cwd: state.config.workspace || this.home!,
          args: antigravityCliArgs(permission, state.config.modelId, effort, saved?.dir), prompt, signal: abort.signal, onProcess: request.onProcess,
          onActivity: silence.touch })) {
          if (event.type === 'run.cancelled' && silence.fired()) {
            yield emit({ type: 'run.failed', code: 'ANTIGRAVITY_SILENT', message: silentFor('Antigravity', silenceMs.acting) }, ++seq)
            continue
          }
          if (event.type === 'message.delta') answer += event.text
          if (event.type === 'run.completed') {
            state.history = [...state.history, { role: 'user' as const, content: request.text }, { role: 'assistant' as const, content: answer }].slice(-12)
          }
          yield emit(event, ++seq)
        }
      } finally {
        silence.clear()
        if (saved) await rm(saved.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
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
      // Everything before session/prompt may be done again once: nothing was asked yet. The prompt itself is never sent twice.
      const setUp = async (): Promise<AcpLease> => {
        const opened = await this.open(abort.signal, text => {
          if (Buffer.byteLength(answer) + Buffer.byteLength(text) > MAX_REPLY) {
            overflow = true
            abort.abort()
          } else {
            answer += text
            written.push(text)
            wake()
          }
        }, () => { toolAttempt = true; abort.abort() }, workspace, readOnly, () => silence?.touch())
        try {
          const wanted = this.status.models.find(model => matchesModel(state.config.modelId, model))
          if (wanted && wanted.id !== opened.current.model.id) opened.current.model = await selectModel(opened, wanted.id, abort.signal)
          if (!wanted || opened.current.tier !== this.status.tier) {
            throw new AntigravityGateError('The active subscription or model changed. Reconnect before sending another prompt.')
          }
          const chosenEffort = state.config.effort ?? opened.current.model.defaultEffort
          const levels = opened.current.model.efforts.length > 0
          if (levels && !opened.current.model.efforts.includes(chosenEffort)) {
            throw new AntigravityGateError('This thinking level is no longer offered. Reconnect and select an available level.')
          }
          const selection = await opened.rpc.request('session/set_config_option', {
            sessionId: opened.current.id, ...(levels ? { configId: 'thought_level', value: chosenEffort } : { configId: 'model', value: opened.current.model.id }),
          }, { signal: abort.signal })
          if ((levels && selectedOption(selection, 'thought_level').currentValue !== chosenEffort) ||
              selectedOption(selection, 'model').currentValue !== opened.current.model.id ||
              selectedOption(selection, 'mode').currentValue !== (workspace && !readOnly ? 'accept-edits' : 'plan')) {
            throw new AntigravityGateError('Antigravity did not confirm the model, thinking level and plan mode. No prompt was sent.')
          }
          return opened
        } catch (error) {
          await this.release(opened.rpc, opened.root, opened.stopProxy)
          throw error
        }
      }
      lease = await setUp().catch(error => {
        if (abort.signal.aborted || !reopenable(error)) throw error
        return setUp()
      })
      if (lease.rpc.pid) request.onProcess?.(lease.rpc.pid)
      const reference = request.prepareReferenceContext ? await request.prepareReferenceContext() : request.referenceContext
      const history: Turn[] = []
      let bytes = Buffer.byteLength(reference ?? '') // Older turns make room for saved notes and documents.
      for (const turn of state.history.slice(-12).reverse()) {
        bytes += Buffer.byteLength(turn.content)
        if (bytes > MAX_CONTEXT) break
        history.unshift(turn)
      }
      // One text block only: no attachments, filesystem paths or tools. Saved notes and documents go in as untrusted data.
      const rules = ' Never try to run a command or open the web: that ends the reply. If the question needs it, say the user can choose Auto.'
      const note = !workspace ? 'You have no files and no tools here. Answer in text only and never try a tool: that ends the reply. If the question needs files or commands, say the user can choose Auto.'
        : readOnly ? `The project is in /workspace. Read its files to answer. You cannot edit files.${rules}`
          : `The project is in /workspace. You can read and edit its files.${rules}`
      const payload = JSON.stringify({ note, ...(reference ? { referenceData: reference } : {}), conversationHistory: history, latestUserMessage: request.text })
      if (Buffer.byteLength(payload) > 2 * MAX_CONTEXT) throw new AntigravityGateError('This message is too large for the text-only Antigravity preview.')
      // Counted from the last sign of life, not from the start: a long reply that keeps writing is never cut.
      silence = silenceLimit(silenceMs.antigravityReading, () => abort.abort())
      const start = lease.rpc.request('session/prompt', {
        sessionId: lease.current.id,
        prompt: [{ type: 'text', text: payload }, ...images.map(image => ({ type: 'image', mimeType: image.mime, data: image.data }))],
      }, { signal: abort.signal, timeoutMs: 0 })
      const settled = () => { ended = true; wake() }
      start.then(settled, settled)
      // The reply is shown while it is written, not only once it is complete.
      while (!ended || written.length) {
        if (written.length) yield emit({ type: 'message.delta', text: written.splice(0).join('') }, ++seq)
        else await new Promise<void>(resolve => { wake = resolve })
      }
      const result = object(await start)
      if (result.stopReason !== 'end_turn' || !answer.trim()) throw new AntigravityGateError('Antigravity did not finish a text reply.')
      state.history = [...history, { role: 'user', content: request.text }, { role: 'assistant', content: answer }].slice(-12) as Turn[]
    } catch (error) {
      outcome = toolAttempt ? { type: 'run.failed', code: 'ANTIGRAVITY_TOOL_BLOCKED', message: 'This mode does not allow that tool. ' + (windows ? 'Choose Auto to let Antigravity read files and run commands.'
        : 'Choose Auto to let Antigravity run commands, or link the bot to a project to let it read files.') }
        : overflow ? { type: 'run.failed', code: 'ANTIGRAVITY_REPLY_LIMIT', message: 'Antigravity reply exceeded the size limit.' }
        : silence?.fired() ? { type: 'run.failed', code: 'ANTIGRAVITY_SILENT', message: silentFor('Antigravity', silenceMs.antigravityReading) }
        : abort.signal.aborted ? { type: 'run.cancelled' }
        : { type: 'run.failed', code: 'ANTIGRAVITY_TURN_FAILED', message: safeFailure(error, this.stderrTail.join(' ')) }
    } finally {
      silence?.clear()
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
    yield emit(outcome, ++seq)
  }
}
