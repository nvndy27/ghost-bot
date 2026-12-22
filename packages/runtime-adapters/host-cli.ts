import { execFile, type ChildProcess } from 'node:child_process'
import { delimiter, dirname, join, parse } from 'node:path'
import { windowsHostEnv } from '@ghost-bot/shared-types/windows-tools'

const windows = process.platform === 'win32'
/** Environment for an official CLI that runs as the user, with `home` as its home folder. */
export function hostCliEnv(command: string, home: string): NodeJS.ProcessEnv {
  if (!windows) return { HOME: home, PATH: `${dirname(command)}:/usr/local/bin:/usr/bin:/bin`, LANG: 'C.UTF-8', TERM: 'dumb' }
  const { root } = parse(home)
  return { ...windowsHostEnv(), HOME: home, USERPROFILE: home,
    HOMEDRIVE: root.slice(0, 2), HOMEPATH: home.slice(2), PATH: [dirname(command), process.env.PATH].join(delimiter), TERM: 'dumb' }
}

/** Ends a CLI. Windows has no signal that reaches the commands it started, so there the whole tree is ended. */
export function stopCli(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return
  if (!windows) { child.kill('SIGTERM'); return }
  execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
    { windowsHide: true }, error => { if (error && child.exitCode === null) child.kill() })
}

/** Ends the CLI when the signal fires. */
export function stopOnAbort(child: ChildProcess, signal: AbortSignal): void {
  const stop = () => stopCli(child)
  if (signal.aborted) stop()
  else signal.addEventListener('abort', stop, { once: true })
}
