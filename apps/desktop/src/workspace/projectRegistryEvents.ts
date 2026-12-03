import type { ProjectRegistryBridge } from '@ghost-bot/shared-types/project-registry'

export const projectsChanged = 'ghost-workspace-projects-changed'

/** Chat explicitly requested a different terminal checkout; ordinary refreshes do not change it. */
export class TerminalProjectSelectedEvent extends Event {
  constructor(readonly projectId: string) { super(projectsChanged) }
}

const refreshes = new WeakMap<Event, ReturnType<ProjectRegistryBridge['listProjects']>>()

/** Share one project listing per renderer notification across Chat, Terminal and Settings. */
export function refreshProjects(bridge: ProjectRegistryBridge, event?: Event) {
  if (!event) return bridge.listProjects()
  const pending = refreshes.get(event)
  if (pending) return pending
  const refresh = bridge.listProjects()
  refreshes.set(event, refresh)
  return refresh
}

export async function retryInspection<T>(operation: () => Promise<T>, signal: AbortSignal): Promise<T> {
  const delays = [150, 400, 900]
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
