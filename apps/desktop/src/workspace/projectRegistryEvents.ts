import type { ProjectRegistryBridge } from '@ghost-bot/shared-types/project-registry'

export const projectsChanged = 'ghost-workspace-projects-changed'

/** Chat explicitly requested a different terminal checkout; ordinary refreshes do not change it. */
export class TerminalProjectSelectedEvent extends Event {
  readonly projectId: string
  /** The terminal to put the cursor in. */
  readonly terminalId: string | undefined
  constructor(projectId: string, terminalId?: string) { super(projectsChanged); this.projectId = projectId; this.terminalId = terminalId }
}

const refreshes = new WeakMap<Event, ReturnType<ProjectRegistryBridge['listProjects']>>()

/** Share one project listing per renderer notification across Chat, Terminal and Settings. */
export function refreshProjects(bridge: ProjectRegistryBridge, event?: Event) {
  // The daemon refuses the list while two other inspections run, so wait for a slot instead of failing.
  const list = () => retryInspection(() => bridge.listProjects(), new AbortController().signal)
  if (!event) return list()
  const pending = refreshes.get(event)
  if (pending) return pending
  const refresh = list()
  refreshes.set(event, refresh)
  return refresh
}

export async function retryInspection<T>(operation: () => Promise<T>, signal: AbortSignal, waits: readonly number[] = [150, 400, 900]): Promise<T> {
  const delays = [...waits]
  for (;;) {
    signal.throwIfAborted()
    try {
      return await operation()
    } catch (error) {
      const delay = delays.shift()
      if (signal.aborted || delay === undefined || !(error instanceof Error) ||
        !error.message.includes('Project inspection is busy')) throw error
      await new Promise<void>(resolve => {
        const done = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', done)
          resolve()
        }
        const timer = setTimeout(done, delay)
        signal.addEventListener('abort', done, { once: true })
      })
    }
  }
}

/** The worktree list of the project shown. It waits up to half a minute for its turn: at a start with several agent terminals
 *  each of them looks into the project first, and nothing reads this list again after it has failed. */
export const readWorktrees = <T>(read: () => Promise<T>, signal: AbortSignal): Promise<T> =>
  retryInspection(read, signal, [150, 400, 900, ...Array.from({ length: 20 }, () => 1500)])

/** Reads something that may change under the read, a few times before giving up. */
export async function readAgain<T>(read: () => Promise<T>, wanted: () => boolean, delays: readonly number[] = [300, 900]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await read() } catch (error) {
      const delay = delays[attempt]
      if (delay === undefined || !wanted()) throw error
      await new Promise(resolve => setTimeout(resolve, delay))
      if (!wanted()) throw error
    }
  }
}

/**
 * Reads the worktree list again while the window shows, so a branch switched in an embedded terminal shows up
 * without a focus change. One read at a time, a failed or busy read is skipped, and only a change is reported.
 */
export function watchWorktrees<T>(read: () => Promise<T>, current: T, onChange: (value: T) => void,
  every = 10_000, visible = () => document.visibilityState === 'visible') {
  let last = JSON.stringify(current)
  let reading = false
  let stopped = false
  const timer = setInterval(() => {
    if (stopped || reading || !visible()) return
    reading = true
    read().then(value => {
      const text = JSON.stringify(value)
      // A read that ends after the watch stopped belongs to a project or window that is gone.
      if (!stopped && text !== last) { last = text; onChange(value) }
    }, () => undefined).finally(() => { reading = false })
  }, every)
  return () => { stopped = true; clearInterval(timer) }
}
