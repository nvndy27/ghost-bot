import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { JsonRpcClientError, JsonRpcStdioClient } from '../json-rpc-client.ts'
import type { JsonRpcClientOptions, JsonRpcNotification } from '../json-rpc-client.ts'
import { runWindowsCodexText, windowsCodexTextConfig } from './windows-codex-text.ts'

// Exact native x64 asset from the official rust-v0.172.0 release, not a PATH shim.
export const windowsCodexVersion = '0.172.0'
export const windowsCodexSha256 = '3f42b12274b353ecb3ec555e6c8d0a43f6c6cb29c3a546179bc12dee4855deb6'
// Pin the official encrypted secrets backend instead of storing a whole OAuth
// payload in one Windows Credential Manager entry. Never fall back to auth.json.
export const windowsCodexCredentialConfig = Object.freeze([
  'features.secret_auth_storage=true',
  'cli_auth_credentials_store="keyring"',
  'forced_login_method="chatgpt"',
])
const identity = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function windowsCodexAuthEnvironment(profile: string, systemRoot: string): NodeJS.ProcessEnv {
  return {
    SystemRoot: systemRoot,
    PATH: join(systemRoot, 'System32'),
    HOME: profile,
    USERPROFILE: profile,
    CODEX_HOME: profile,
    APPDATA: join(profile, 'roaming'),
    LOCALAPPDATA: join(profile, 'local'),
    TEMP: join(profile, 'tmp'),
    TMP: join(profile, 'tmp'),
  }
}

export function verifiedCodexBrowserLogin(value: unknown) {
  const { type, loginId, authUrl } = record(value)
  if (type !== 'chatgpt' || typeof loginId !== 'string' || !identity.test(loginId) ||
      typeof authUrl !== 'string' || authUrl.length > 8192) throw new Error('Invalid ChatGPT login response')
  const url = new URL(authUrl)
  const callback = new URL(url.searchParams.get('redirect_uri') ?? '')
  if (!['https://auth.openai.com', 'https://chatgpt.com'].includes(url.origin) ||
      url.username || url.password ||
      callback.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(callback.hostname) ||
      callback.username || callback.password || !callback.port || callback.pathname !== '/auth/callback') {
    throw new Error('Unexpected ChatGPT login destination')
  }
  return { loginId, authUrl: url.href }
}

type AuthRpc = Pick<JsonRpcStdioClient, 'request' | 'close'>

/** No thread, turn, shell, or raw JSON-RPC surface is exposed by this account-only client. */
export class WindowsCodexAuth {
  private activeLogin: string | undefined
  private starting = false
  private browserOutcome: 'pending' | 'succeeded' | 'failed' = 'pending'
  private readonly rpc: AuthRpc
  constructor(rpc: AuthRpc) { this.rpc = rpc }

  async read() {
    const { account, requiresOpenaiAuth } = record(await this.rpc.request('account/read', { refreshToken: false }))
    if (typeof requiresOpenaiAuth !== 'boolean' || (account !== null && !record(account).type)) {
      throw new Error('Invalid Codex account response')
    }
    const type = record(account).type
    return {
      state: account === null ? 'signed-out' : type === 'chatgpt' ? 'chatgpt' : 'unsupported-account',
      requiresOpenaiAuth,
    } as const
  }

  async beginBrowserLogin() {
    if (this.starting || this.activeLogin) throw new Error('A ChatGPT sign-in is already pending')
    this.browserOutcome = 'pending'
    this.starting = true
    try {
      const result = await this.rpc.request('account/login/start', { type: 'chatgpt' })
      try {
        const login = verifiedCodexBrowserLogin(result)
        this.activeLogin = login.loginId
        return login
      } catch {
        // Do not keep an unexpected login callback server running.
        await this.rpc.close()
        throw new Error('ChatGPT sign-in returned an unexpected destination')
      }
    } finally {
      this.starting = false
    }
  }

  observeBrowserLogin(notification: JsonRpcNotification) {
    if (notification.method !== 'account/login/completed' || !this.activeLogin) return
    const { loginId, success } = record(notification.params)
    if (loginId === this.activeLogin && typeof success === 'boolean' && this.browserOutcome === 'pending') {
      // Never retain or relay the provider's raw error or login payload.
      this.browserOutcome = success ? 'succeeded' : 'failed'
    }
  }

  get browserLoginFailed() { return this.browserOutcome === 'failed' }

  async cancelBrowserLogin() {
    if (!this.activeLogin) return
    const loginId = this.activeLogin
    try { await this.rpc.request('account/login/cancel', { loginId }) }
    catch { await this.rpc.close(); throw new Error('ChatGPT sign-in could not be cancelled cleanly') }
    finally { this.activeLogin = undefined }
  }

  async close() {
    this.activeLogin = undefined
    await this.rpc.close()
  }
}

async function verifiedWindowsCodexPaths(executable: string, directory: string) {
  if (process.platform !== 'win32' || process.arch !== 'x64' ||
      !isAbsolute(executable) || !isAbsolute(directory) || !/^[a-z]:\\/i.test(executable) ||
      !/^[a-z]:\\/i.test(directory) || !/\.exe$/i.test(executable)) throw new Error('Native Windows x64 Codex is required')
  const entry = await lstat(executable)
  if (!entry.isFile() || entry.isSymbolicLink() || entry.size > 512 * 1024 * 1024) throw new Error('Invalid Codex executable')
  const binary = await realpath(executable)
  if (binary.toLowerCase() !== resolve(executable).toLowerCase()) throw new Error('Redirected Codex executable')
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(binary)) hash.update(bytes)
  if (hash.digest('hex') !== windowsCodexSha256) throw new Error('Codex does not match the pinned OpenAI release')
  if ((await lstat(binary)).mtimeMs !== entry.mtimeMs) throw new Error('Codex executable changed during inspection')

  await mkdir(directory, { recursive: true })
  const profile = await realpath(directory)
  if (profile.toLowerCase() !== resolve(directory).toLowerCase()) throw new Error('Redirected Codex profile')
  const systemRoot = process.env.SystemRoot
  if (!systemRoot || !/^[a-z]:\\/i.test(systemRoot)) throw new Error('Windows system folder is unavailable')
  for (const sub of ['roaming', 'local', 'tmp']) {
    const path = join(profile, sub)
    await mkdir(path, { recursive: true })
    if ((await realpath(path)).toLowerCase() !== path.toLowerCase()) throw new Error('Redirected Codex profile folder')
  }
  return { binary, profile, systemRoot }
}

async function initializeWindowsCodex(rpc: JsonRpcStdioClient, name: string, experimentalApi = false) {
  rpc.start()
  const answer = record(await rpc.request('initialize', {
    clientInfo: { name, version: '0.2.0' },
    ...(experimentalApi ? { capabilities: { experimentalApi: true } } : {}),
  }, { timeoutMs: 35_000 }))
  if (typeof answer.userAgent !== 'string' || !answer.userAgent) throw new Error('Invalid Codex handshake')
  rpc.notify('initialized')
}

// Development acceptance only until Windows profile ACL and signed-in persistence are qualified.
export async function openWindowsCodexAuth(executable: string, directory: string) {
  const { binary, profile, systemRoot } = await verifiedWindowsCodexPaths(executable, directory)
  let auth: WindowsCodexAuth | undefined
  const rpc = new JsonRpcStdioClient({
    command: binary,
    args: windowsCodexCredentialConfig.flatMap(option => ['-c', option]).concat(['app-server', '--listen', 'stdio://']),
    onNotification: notification => auth?.observeBrowserLogin(notification),
    cwd: profile, env: windowsCodexAuthEnvironment(profile, systemRoot),
    defaultTimeoutMs: 12_000,
  })
  try {
    await initializeWindowsCodex(rpc, 'ghost-bot-windows-auth')
    auth = new WindowsCodexAuth(rpc)
    return auth
  } catch (error) {
    await rpc.close()
    if (error instanceof JsonRpcClientError && error.code === 'TIMEOUT') {
      throw new Error('Official Codex startup timed out')
    }
    throw new Error('Official Codex app-server did not initialize')
  }
}

/** Windows review only. A one-shot isolated text turn with no API-key or tool surface. */
export async function sendWindowsCodexReviewText(
  executable: string, directory: string, text: string, signal: AbortSignal,
): Promise<string> {
  const { binary, profile, systemRoot } = await verifiedWindowsCodexPaths(executable, directory)
  signal.throwIfAborted()
  // This is an app-owned keyring profile, not a general Codex configuration directory.
  for (const name of ['config.toml', '.codex', 'AGENTS.md', 'AGENTS.override.md', 'rules', 'skills', 'plugins', 'auth.json']) {
    try {
      await lstat(join(profile, name))
      throw new Error('Unexpected Codex profile override')
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
    }
  }
  const cwd = await mkdtemp(join(profile, 'text-review-'))
  let notify: JsonRpcClientOptions['onNotification']
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  if (signal.aborted) abort()
  const rpc = new JsonRpcStdioClient({
    command: binary,
    args: [...windowsCodexTextConfig, ...windowsCodexCredentialConfig]
      .flatMap(option => ['-c', option]).concat(['app-server', '--listen', 'stdio://']),
    cwd, env: windowsCodexAuthEnvironment(profile, systemRoot),
    defaultTimeoutMs: 12_000,
    onNotification: event => notify?.(event),
    onServerRequest: () => { abort(); throw new Error('No delegated operation is allowed') },
    onMalformedPayload: abort,
    onExit: abort,
  })
  try {
    controller.signal.throwIfAborted()
    await initializeWindowsCodex(rpc, 'ghost-bot-windows-text-review', true)
    return await runWindowsCodexText((method, params, options) => rpc.request(method, params, options), listener => {
      notify = listener
      return () => { notify = undefined }
    }, cwd, text, controller.signal)
  } finally {
    signal.removeEventListener('abort', abort)
    try { await rpc.close() }
    finally { await rm(cwd, { recursive: true, force: true }) }
  }
}
