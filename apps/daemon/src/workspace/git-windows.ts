import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { locateWindowsGit } from '@ghost-bot/shared-types/windows-tools'

const run = promisify(execFile)
const system = () => ({ SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP })

let lineEndings: Promise<string> | undefined
/** The person's own core.autocrlf. Without it every CRLF file would look modified. */
function autocrlf(git: string) {
  const home = process.env.GHOST_BOT_HOST_HOME
  lineEndings ??= run(git, ['config', '--get', 'core.autocrlf'], {
    cwd: process.env.SystemRoot, env: { ...system(), HOME: home, USERPROFILE: home }, timeout: 5000, windowsHide: true,
  }).then(({ stdout }) => /^(?:true|input)$/.exec(stdout.trim())?.[0] ?? 'false', () => 'false')
  return lineEndings
}

/**
 * Git on the private snapshot copy, with the same closed configuration as on Linux.
 * shortcut: Windows has no Bubblewrap, so Git keeps the user's file and network rights here. Hooks, helpers, filters
 * and repository configuration stay off; use an AppContainer if Git itself must be confined.
 */
export async function windowsGit(snapshot: string, args: readonly string[], author?: Record<string, string>) {
  const found = locateWindowsGit()
  if (!found) return null
  return {
    command: found.git,
    args: ['--no-pager', '--no-optional-locks', '--literal-pathspecs',
      '-c', 'core.hooksPath=/no-hooks', '-c', 'core.fsmonitor=false', '-c', 'core.attributesFile=/dev/null',
      '-c', 'protocol.allow=never', '-c', 'commit.gpgSign=false', '-c', 'gc.auto=0', '-c', 'core.longpaths=true',
      '-c', 'safe.directory=*', '-c', 'core.autocrlf=' + await autocrlf(found.git), '-c', 'core.safecrlf=false',
      ...args.map(arg => arg.startsWith('/workspace/') ? join(snapshot, arg.slice('/workspace/'.length)) : arg)],
    options: { cwd: snapshot, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'], env: {
      ...system(), PATH: dirname(found.git), HOME: join(snapshot, '.git'), LC_ALL: 'C.UTF-8',
      GIT_DIR: join(snapshot, '.git'), GIT_WORK_TREE: snapshot, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_OPTIONAL_LOCKS: '0', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ATTR_NOSYSTEM: '1',
      GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: '', GIT_EXEC_PATH: '/no-helpers', ...author,
    } },
  }
}
