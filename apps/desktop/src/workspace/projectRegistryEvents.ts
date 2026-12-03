import type { ProjectRegistryBridge } from '@ghost-bot/shared-types/project-registry'

export const projectsChanged = 'ghost-workspace-projects-changed'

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
