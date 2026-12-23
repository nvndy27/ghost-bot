import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { locateWindowsGit } from '@ghost-bot/shared-types/windows-tools'

const run = promisify(execFile)

/** Git for the two things the app creates. Repository hooks never run, and inherited GIT_* settings are dropped. */
async function git(cwd: string, ...args: string[]) {
  // A clone downloads a whole repository; everything else is local.
  const limit = args[0] === 'clone' ? 10 * 60_000 : 60_000
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')))
  const { stdout } = await run((process.platform === 'win32' && locateWindowsGit()?.git) || 'git', ['-C', cwd, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args],
    { env: { ...env, GIT_TERMINAL_PROMPT: '0' }, timeout: limit, maxBuffer: 1024 * 1024, windowsHide: true })
  return stdout
}

export async function listBranches(repository: string) {
  const out = await git(repository, 'for-each-ref', '--format=%(refname:short)', '--sort=-committerdate', 'refs/heads', 'refs/remotes')
  return out.split('\n').filter(name => name && !name.endsWith('/HEAD') && name !== 'origin').slice(0, 200)
}

/** The folder a new worktree goes in: beside the project, named after both. */
export const worktreeFolder = (repository: string, branch: string) =>
  join(dirname(repository), `${basename(repository)}-${branch.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, '-')}`)

/** Checks a linked worktree can go, and returns the step that removes it. Never forced; the branch stays. */
export async function removableWorktree(folder: string) {
  const [own, common] = (await git(folder, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir')).trim().split('\n')
  if (!common || own === common) throw new Error('This is the main folder of the repository, not a worktree.')
  if ((await git(folder, 'status', '--porcelain')).trim()) throw new Error('This worktree has uncommitted changes. Commit or discard them first.')
  return () => git(common, 'worktree', 'remove', '--', folder)
}

export async function addWorktree(repository: string, branch: string, from?: string) {
  await git(repository, 'check-ref-format', '--branch', branch)
  const folder = worktreeFolder(repository, branch)
  const known = await listBranches(repository)
  if (from && !known.includes(from)) throw new Error('Unknown starting branch')
  // An existing local branch is checked out; otherwise it is created from the chosen start.
  await git(repository, 'worktree', 'add', ...known.includes(branch) ? ['--', folder, branch] : ['--no-track', '-b', branch, '--', folder, from ?? 'HEAD'])
  return folder
}

export async function createRepository(parent: string, name: string) {
  const folder = join(parent, name)
  await mkdir(folder) // fails if it already exists
  await git(folder, 'init', '-q', '-b', 'main')
  // Worktrees need a first commit; without a configured identity the folder is still a usable project.
  await git(folder, 'commit', '-q', '--allow-empty', '-m', 'Initial commit').catch(() => {})
  return folder
}

/** `https://github.com/owner/repo` or `owner/repo`; anything else is refused. */
export function githubRepository(address: string): { url: string; name: string } | null {
  const match = /^(?:https:\/\/github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/.exec(address.trim())
  const [, owner, name] = match ?? []
  return owner && name && !/^\.+$/.test(name) ? { url: `https://github.com/${owner}/${name}.git`, name } : null
}

/** Downloads a GitHub repository into `parent`. Git refuses a folder that already has files in it. */
export async function cloneRepository(parent: string, address: string) {
  const repository = githubRepository(address)
  if (!repository) throw new Error('Not a GitHub repository address')
  const folder = join(parent, repository.name)
  await git(parent, 'clone', '--quiet', '--', repository.url, folder)
  return folder
}

/** The GitHub account a checkout belongs to, from its origin address. */
export function githubOwner(remote: string): string | null {
  return /^(?:https:\/\/(?:[^@/]+@)?|git@|ssh:\/\/git@)github\.com[:/]([A-Za-z0-9-]{1,39})\//.exec(remote.trim())?.[1] ?? null
}

export async function repositoryOwner(repository: string) {
  return githubOwner(await git(repository, 'config', '--local', '--get', 'remote.origin.url').catch(() => ''))
}
