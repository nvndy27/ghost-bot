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

/** Lets go of the output: a command the CLI started can outlive it and hold the pipe open, and the turn would never end. */
const release = (child: ChildProcess) => { child.stdout?.destroy(); child.stderr?.destroy() }

/** Ends a CLI and the commands it started. Elsewhere than Windows that takes `detached: ownGroup` when it is started. */
export const ownGroup = !windows
export function stopCli(child: ChildProcess): void {
  if (!child.pid) return
  if (child.exitCode !== null || child.signalCode !== null) { release(child); return }
  child.once('exit', () => release(child))
  if (!windows) {
    const pid = child.pid
    const signal = (name: NodeJS.Signals) => { try { process.kill(-pid, name) } catch { child.kill(name) } }
    signal('SIGTERM')
    setTimeout(() => signal('SIGKILL'), 2000).unref()
    return
  }
  execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
    { windowsHide: true }, error => { if (error && child.exitCode === null) child.kill() })
}

/** How long a reply may stay silent before it is stopped; tests shorten these. */
export const silenceMs = { reading: 300_000, antigravityReading: 115_000, acting: 30 * 60_000 }

/**
 * Stops a reply that stays silent for `ms`: text, a step, a reconnect or any line from the CLI starts the count again,
 * and a pause (waiting for the person's approval) does not count.
 */
export function silenceLimit(ms: number, onSilent: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let fired = false
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { fired = true; onSilent() }, ms)
    timer.unref?.()
  }
  touch()
  return { touch, pause: () => clearTimeout(timer), clear: () => clearTimeout(timer), fired: () => fired }
}

/** What a CLI wrote on stderr, made a sentence: "It said: …." */
export const quoteSaid = (said: string) => {
  const text = said.trim().split(/\r?\n/).slice(-3).join(' ').slice(-300)
  return text ? ` It said: ${text}${/[.!?]$/.test(text) ? '' : '.'}` : ''
}

/** Why a silent reply was stopped. */
export const silentFor = (who: string, ms: number) =>
  `${who} sent nothing for ${ms >= 60_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} seconds`}, so the reply was stopped. Retry to ask again.`

/** Ends the CLI when the signal fires. */
export function stopOnAbort(child: ChildProcess, signal: AbortSignal): void {
  const stop = () => stopCli(child)
  if (signal.aborted) stop()
  else signal.addEventListener('abort', stop, { once: true })
}
