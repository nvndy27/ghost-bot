/** Extra sign-ins: each runs the official CLI's own login with a folder of its own. Ghost Bot reads no credential. */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import {
  accountEnv, accountHome, MAX_ADDED_ACCOUNTS, readAccounts, writeAccounts, type AccountProvider, type AccountsState,
} from '@ghost-bot/shared-types/accounts'
import { locateAgentCli } from './agent-cli.js'

const cli = {
  claude: { agent: 'claude', login: ['auth', 'login', '--claudeai'], status: ['auth', 'status', '--json'] },
  codex: { agent: 'codex', login: ['login'], status: ['login', 'status'] },
  antigravity: { agent: 'antigravity', login: ['login'], status: ['login', '--status'] },
} as const
const LOGIN_MS = 5 * 60_000

/** The email the CLI itself reports, to name the account; codex reports none. */
export function accountEmail(provider: AccountProvider, output: string): string | null {
  if (provider === 'claude') {
    try {
      const data = JSON.parse(output) as { email?: unknown }
      return typeof data.email === 'string' ? data.email.slice(0, 80) : null
    } catch { return null }
  }
  return provider === 'antigravity' ? /Signed in as (\S+@\S+)/.exec(output)?.[1]?.slice(0, 80) ?? null : null
}

let running: ChildProcess | null = null
export const cancelSignIn = () => { running?.kill() }

/** Opens the CLI's browser sign-in for one account folder and checks that it worked. Returns the status text. */
async function signIn(provider: AccountProvider, home: string): Promise<string> {
  const program = locateAgentCli(cli[provider].agent)
  if (!program) throw new Error('Install the official CLI first, then try again.')
  if (running) throw new Error('Another sign-in is still open. Finish or cancel it first.')
  await mkdir(home, { recursive: true, mode: 0o700 })
  const env = { ...process.env, ...accountEnv(provider, home) }
  const child = spawn(program, [...cli[provider].login], { env, windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
  running = child
  const timer = setTimeout(() => child.kill(), LOGIN_MS)
  try {
    await new Promise<void>((resolve, reject) => { child.once('error', reject); child.once('close', () => resolve()) })
  } finally {
    clearTimeout(timer)
    running = null
  }
  return new Promise<string>((resolve, reject) => {
    execFile(program, [...cli[provider].status], { env, timeout: 30_000, maxBuffer: 64 * 1024, windowsHide: true },
      (error, stdout) => error || (provider === 'claude' && !/"loggedIn":\s*true/.test(stdout))
        ? reject(new Error('Sign-in was not finished.')) : resolve(stdout)).stdin?.end()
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
