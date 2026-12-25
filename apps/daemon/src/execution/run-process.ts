import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const windows = process.platform === 'win32'
/** How far the recorded start may be from what the system reports and still be the same process. */
const SAME_START_MS = 15_000

/** The provider CLI a run started, as the daemon saw it start. */
export interface RunProcess { pid: number; startedAtMs: number }

/** When the process started, null when there is none, undefined when the system could not tell. */
export async function processStartMs(pid: number): Promise<number | null | undefined> {
  if (!Number.isInteger(pid) || pid <= 0) return null
  try {
    process.kill(pid, 0)
  } catch (err) {
    // EPERM: it exists but belongs to someone else, so it cannot be ours to stop.
    return (err as NodeJS.ErrnoException).code === 'ESRCH' ? null : undefined
  }
  try {
    if (windows) {
      const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      const { stdout } = await exec(ps, ['-NoProfile', '-NonInteractive', '-Command',
        `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`], { timeout: 15_000, windowsHide: true })
      const ms = Date.parse(stdout.trim())
      return Number.isFinite(ms) ? ms : undefined
    }
    const { stdout } = await exec('ps', ['-o', 'etimes=', '-p', String(pid)], { timeout: 5_000 })
    const seconds = Number(stdout.trim())
    return stdout.trim() && Number.isFinite(seconds) ? Date.now() - seconds * 1000 : null
  } catch {
    return undefined
  }
}

/** Ends the process and what it started. */
export async function stopProcessTree(pid: number): Promise<void> {
  if (windows) {
    await exec(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
      .catch(() => undefined)
    return
  }
  // CLIs start in their own group (host-cli ownGroup), so the group goes with them.
  try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ } }
}

/**
 * After a crash: 'gone' when the run's CLI no longer runs (or its pid now belongs to another process), 'stopped' when
 * it still ran and was ended, 'unsure' when the system could not say. Only the first two may unlock the chat.
 */
export async function settleRunProcess(record: RunProcess): Promise<'gone' | 'stopped' | 'unsure'> {
  const started = await processStartMs(record.pid)
  if (started === null) return 'gone'
  if (started === undefined) return 'unsure'
  if (Math.abs(started - record.startedAtMs) > SAME_START_MS) return 'gone'
  await stopProcessTree(record.pid)
  for (let i = 0; i < 20; i++) {
    if (await processStartMs(record.pid) === null) return 'stopped'
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return 'unsure'
}
