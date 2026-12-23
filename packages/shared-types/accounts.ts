// Extra sign-ins per provider. Each added account is a folder that the official CLI uses as its own home; Ghost Bot
// keeps only the list and which one is in use. The usual sign-in on this computer stays as it is and has no folder.
// Node only. Written by the desktop app, read by it and by the daemon at every start of a CLI.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const ACCOUNT_PROVIDERS = ['codex', 'claude', 'antigravity'] as const
export type AccountProvider = typeof ACCOUNT_PROVIDERS[number]
/** Added accounts per provider, next to the usual sign-in. */
export const MAX_ADDED_ACCOUNTS = 4
export interface ProviderAccounts { active: string | null; added: { id: string; label: string }[] }
export type AccountsState = Record<AccountProvider, ProviderAccounts>

const ID = /^[0-9a-f]{8}$/
const FILE = 'accounts.json'

export const accountHome = (root: string, provider: AccountProvider, id: string) => {
  if (!ID.test(id)) throw new Error('Unknown account.')
  return join(root, provider, id)
}

/** A missing or damaged file means only the usual sign-ins. */
export function readAccounts(root: string): AccountsState {
  let data: Record<string, Partial<ProviderAccounts> | undefined> = {}
  try { data = JSON.parse(readFileSync(join(root, FILE), 'utf8')) as typeof data } catch { /* none added yet */ }
  return Object.fromEntries(ACCOUNT_PROVIDERS.map(provider => {
    const list = data?.[provider]?.added
    const added = (Array.isArray(list) ? list : [])
      .filter(item => typeof item?.id === 'string' && ID.test(item.id) && typeof item.label === 'string')
      .slice(0, MAX_ADDED_ACCOUNTS)
    const active = data?.[provider]?.active
    return [provider, { added, active: added.some(item => item.id === active) ? active as string : null }]
  })) as AccountsState
}

export function writeAccounts(root: string, state: AccountsState): void {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const next = join(root, FILE + '.next')
  writeFileSync(next, JSON.stringify(state, null, 2), { mode: 0o600 })
  renameSync(next, join(root, FILE))
}

/** The account in use, or null for the usual sign-in. Without a root (tests, mock mode) there are no accounts. */
export function activeAccount(provider: AccountProvider, root = process.env.GHOST_BOT_ACCOUNTS_DIR): { id: string; home: string } | null {
  if (!root) return null
  const id = readAccounts(root)[provider].active
  return id ? { id, home: accountHome(root, provider, id) } : null
}

/** What to add to a CLI's environment so it uses the account kept in `home`. */
export function accountEnv(provider: AccountProvider, home: string | null | undefined): Record<string, string> {
  if (!home) return {}
  if (provider === 'claude') return { CLAUDE_CONFIG_DIR: home }
  if (provider === 'codex') return { CODEX_HOME: home }
  // agy keeps one sign-in per computer user in the system keyring; only a file in its own home stays separate.
  return { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: 'true' }
}

export const activeAccountEnv = (provider: AccountProvider, root?: string) =>
  accountEnv(provider, activeAccount(provider, root)?.home)

const PROGRAMS: Record<string, AccountProvider> = { claude: 'claude', codex: 'codex', agy: 'antigravity' }
/** The environment for an official CLI opened in a terminal, told apart by its file name. A plain shell gets none. */
export function programAccountEnv(program: string | undefined): Record<string, string> {
  const provider = PROGRAMS[program?.split(/[\\/]/).at(-1)?.replace(/\.exe$/i, '').toLowerCase() ?? '']
  return provider ? activeAccountEnv(provider) : {}
}
