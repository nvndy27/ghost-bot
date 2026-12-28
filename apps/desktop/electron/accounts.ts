/** Extra sign-ins: each runs the official CLI's own login with a folder of its own. Ghost Bot reads no credential. */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import {
  accountEmail, accountEnv, accountHome, describeIdentity, MAX_ADDED_ACCOUNTS, readAccounts, writeAccounts, type AccountProvider, type AccountsState,
} from '@ghost-bot/shared-types/accounts'
import { locateAgentCli } from './agent-cli.js'

const cli = {
  claude: { agent: 'claude', login: ['auth', 'login', '--claudeai'], status: ['auth', 'status', '--json'] },
  codex: { agent: 'codex', login: ['login'], status: ['login', 'status'] },
  antigravity: { agent: 'antigravity', login: ['login'], status: ['login', '--status'] },
} as const
const LOGIN_MS = 5 * 60_000

/** Codex prints no email, so ask its app-server, the same way its own editor extensions do. */
function codexAccount(program: string, env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise(resolve => {
    const child = spawn(program, ['app-server'], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    let output = ''
    const done = (result: string) => { clearTimeout(timer); child.kill(); resolve(result) }
    const timer = setTimeout(() => done(''), 15_000)
    const send = (message: unknown) => child.stdin.write(JSON.stringify(message) + '\n')
    child.on('error', () => done(''))
    child.on('close', () => done(''))
    child.stdin.on('error', () => {})
    child.stdout.on('data', (data: Buffer) => {
      const lines = (output + data.toString()).split('\n')
      output = lines.pop() ?? ''
      for (const line of lines) {
        let message: { id?: unknown; result?: unknown }
        try { message = JSON.parse(line) as typeof message } catch { continue }
        if (message.id === 1) {
          send({ method: 'initialized' })
          send({ id: 2, method: 'account/read', params: { refreshToken: false } })
        } else if (message.id === 2) done(JSON.stringify(message.result ?? {}))
      }
    })
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'ghost-bot', version: '0.2.0' } } })
  })
}

async function identity(provider: AccountProvider, program: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  const output = provider === 'codex' ? await codexAccount(program, env) : await new Promise<string>(resolve => {
    execFile(program, [...cli[provider].status], { env, timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true },
      (_error, stdout) => resolve(stdout)).stdin?.end()
  })
  return describeIdentity(provider, output)
}

export async function readIdentities(root: string, provider: AccountProvider,
  usual: { chat: string; terminal: string } | null): Promise<Record<string, string>> {
  const program = locateAgentCli(cli[provider].agent)
  if (!program) return {}
  const of = (home: string) => identity(provider, program, { ...process.env, ...accountEnv(provider, home) })
  const usualOne = async () => {
    if (!usual) return identity(provider, program, process.env)
    const [chat, terminal] = await Promise.all([of(usual.chat), usual.terminal === usual.chat ? null : of(usual.terminal)])
    return chat && terminal && chat !== terminal ? `Chat: ${chat} · Terminal: ${terminal}`.slice(0, 160) : chat ?? terminal
  }
  const found = await Promise.all([
    usualOne().then(text => ['usual', text] as const),
    ...readAccounts(root)[provider].added.map(async ({ id }) => [id, await of(accountHome(root, provider, id))] as const),
  ])
  return Object.fromEntries(found.filter((entry): entry is readonly [string, string] => Boolean(entry[1])))
}

let running: ChildProcess | null = null
let cancelled = false
export const cancelSignIn = () => { cancelled = Boolean(running); running?.kill() }
/** The person stopped the sign-in themselves: the window shows nothing for it. */
export const SIGN_IN_CANCELLED = 'Sign-in cancelled.'

/** Opens the CLI's browser sign-in, for one account folder or for this computer's usual one (null), and checks that it worked.
 *  Returns the status text. */
async function signIn(provider: AccountProvider, home: string | null): Promise<string> {
  const program = locateAgentCli(cli[provider].agent)
  if (!program) throw new Error('Install the official CLI first, then try again.')
  if (running) throw new Error('Another sign-in is still open. Finish or cancel it first.')
  if (home) await mkdir(home, { recursive: true, mode: 0o700 })
  const env = { ...process.env, ...accountEnv(provider, home) }
  const child = spawn(program, [...cli[provider].login], { env, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
  running = child
  cancelled = false
  const timer = setTimeout(() => child.kill(), LOGIN_MS)
  try {
    await new Promise<void>((resolve, reject) => { child.once('error', reject); child.once('close', () => resolve()) })
  } finally {
    clearTimeout(timer)
    running = null
  }
  if (cancelled) throw new Error(SIGN_IN_CANCELLED)
  return new Promise<string>((resolve, reject) => {
    execFile(program, [...cli[provider].status], { env, timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true },
      (error, stdout) => error || (provider === 'claude' && !/"loggedIn":\s*true/.test(stdout))
        ? reject(new Error('Sign-in was not finished.')) : resolve(stdout)).stdin?.end()
  })
}

/** The usual sign-in, the one `claude`, `codex` and `agy` have in a terminal. */
export const signInUsual = async (provider: AccountProvider) => { await signIn(provider, null) }
export async function usualSignedIn(provider: AccountProvider): Promise<boolean | null> {
  const program = locateAgentCli(cli[provider].agent)
  if (!program) return null
  return new Promise(resolve => {
    execFile(program, [...cli[provider].status], { timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true }, (error, stdout) => {
      if (provider === 'claude' && /"loggedIn":\s*(true|false)/.test(stdout)) return resolve(/"loggedIn":\s*true/.test(stdout))
      // Stopped by the time limit, or could not start: that says nothing about the sign-in.
      resolve(error ? typeof error.code === 'number' ? false : null : true)
    }).stdin?.end()
  })
}

export async function addAccount(root: string, provider: AccountProvider): Promise<AccountsState> {
  if (readAccounts(root)[provider].added.length >= MAX_ADDED_ACCOUNTS) throw new Error('This provider already has the most accounts Ghost Bot keeps.')
  const id = randomBytes(4).toString('hex')
  const home = accountHome(root, provider, id)
  try {
    const output = await signIn(provider, home)
    // Read again: another change may have been saved while the browser was open.
    const state = readAccounts(root)
    const list = state[provider]
    list.added.push({ id, label: accountEmail(provider, output) ?? `Account ${list.added.length + 2}` })
    list.active = id
    writeAccounts(root, state)
    return state
  } catch (error) {
    await rm(home, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

function update(root: string, provider: AccountProvider, id: string | null, change: (list: AccountsState[AccountProvider]) => void): AccountsState {
  const state = readAccounts(root)
  if (id && !state[provider].added.some(item => item.id === id)) throw new Error('Unknown account.')
  change(state[provider])
  writeAccounts(root, state)
  return state
}

export const signInAgain = async (root: string, provider: AccountProvider, id: string) => {
  const state = update(root, provider, id, () => {})
  await signIn(provider, accountHome(root, provider, id))
  return state
}
export const selectAccount = (root: string, provider: AccountProvider, id: string | null) =>
  update(root, provider, id, list => { list.active = id })
export const renameAccount = (root: string, provider: AccountProvider, id: string, label: string) =>
  update(root, provider, id, list => { list.added.find(item => item.id === id)!.label = label })

/** Deletes only this account's folder. No CLI logout runs, so no other sign-in can be affected. */
export async function removeAccount(root: string, provider: AccountProvider, id: string): Promise<AccountsState> {
  const state = update(root, provider, id, list => {
    list.added = list.added.filter(item => item.id !== id)
    if (list.active === id) list.active = null
  })
  await rm(accountHome(root, provider, id), { recursive: true, force: true })
  return state
}
