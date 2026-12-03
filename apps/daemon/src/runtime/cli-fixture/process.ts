import type { ChildProcessWithoutNullStreams } from 'node:child_process'

export function offlineEnvironment(home: string): NodeJS.ProcessEnv {
  return { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', TZ: 'UTC', HOME: home, TMPDIR: home,
    XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, XDG_STATE_HOME: home, XDG_CACHE_HOME: home, CODEX_HOME: home,
    ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}) }
}

export function stopGroup(child: ChildProcessWithoutNullStreams, signal: NodeJS.Signals = 'SIGKILL') {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  try { process.kill(-child.pid, signal) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw Error('process termination unavailable')
  }
}

export async function exitedWithin(exit: Promise<void>, ms: number) {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([exit.then(() => true), new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), ms)
    })])
  } finally { clearTimeout(timer) }
}
