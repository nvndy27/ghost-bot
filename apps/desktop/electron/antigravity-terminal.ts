import { spawn } from 'node:child_process'
import { access, constants, mkdtemp, lstat, rmdir, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const TERMINAL = '/usr/bin/ptyxis'
const ENV_KEYS = [
  'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'DISPLAY',
  'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR',
  'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME',
  'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE',
] as const

export function antigravityTerminalEnv(source: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const key of ENV_KEYS) {
    if (source[key]) env[key] = source[key]
  }
  env.HOME = home
  env.PATH = `${home}/.local/bin:/usr/local/bin:/usr/bin:/bin`
  return env
}

export function antigravityTerminalArgs(cwd: string, cli: string): string[] {
  return ['--standalone', '--new-window', '--working-directory', cwd,
    '--title', 'Google Antigravity (personal account)', '--', cli, '--sandbox', '--mode', 'plan']
}

export async function locateAntigravityCli(): Promise<string> {
  if (process.platform !== 'linux') throw new Error('Automatic handoff is currently available on Linux with Ptyxis.')
  try {
    await access(TERMINAL, constants.X_OK)
  } catch {
    throw new Error('Ptyxis was not found. Copy the command below and run it in your own terminal.')
  }
  const cli = join(homedir(), '.local', 'bin', 'agy')
  try {
    const entry = await lstat(cli)
    const resolved = await stat(cli)
    if ((!entry.isFile() && !entry.isSymbolicLink()) || !resolved.isFile()) throw new Error()
    await access(cli, constants.X_OK)
  } catch {
    throw new Error('Official agy CLI was not found in ~/.local/bin. Install it or run your existing installation manually.')
  }
  return cli
}

export async function openAntigravityTerminal(cli: string): Promise<void> {
  const cwd = await mkdtemp(join(tmpdir(), 'ghost-antigravity-'))
  const cleanEmptyDirectory = () => { void rmdir(cwd).catch(() => {}) }
  await new Promise<void>((resolve, reject) => {
    const proc = spawn(TERMINAL, antigravityTerminalArgs(cwd, cli), {
      cwd, env: antigravityTerminalEnv(process.env, homedir()), shell: false,
      detached: true, stdio: 'ignore',
    })
    proc.once('error', () => {
      cleanEmptyDirectory()
      reject(new Error('Could not start Ptyxis. Run Antigravity from your own terminal instead.'))
    })
    proc.once('close', cleanEmptyDirectory)
    proc.once('spawn', () => {
      proc.unref()
      resolve()
    })
  })
}
