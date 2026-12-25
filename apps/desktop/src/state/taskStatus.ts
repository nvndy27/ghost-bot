/** Task states in plain words. A private task cancelled with its run is stored as "stopped_by_parent"; it reads Cancelled. */
const STATUS: Record<string, string> = {
  pending: 'Queued', queued: 'Queued', running: 'Working', awaiting_approval: 'Waiting for approval', cancelling: 'Stopping',
  completed: 'Done', failed: 'Failed', cancelled: 'Cancelled', stopped_by_parent: 'Cancelled', interrupted: 'Interrupted',
  blocked: 'Blocked', denied: 'Denied', uncertain: 'Unclear result', budget_exhausted: 'Out of budget', partial_failure: 'Partly failed',
}
export const taskStatusLabel = (status: string) => STATUS[status] ?? status.replaceAll('_', ' ')

/** A step of a group run by what it is: the goal, a private task, or its own name. */
export const stepLabel = (planKey: string) =>
  planKey === '__root__' ? 'goal' : planKey === 'delegated_task' ? 'private task' : planKey === 'lead_synthesis' ? 'summary' : planKey === 'lead_task' ? 'whole goal' : planKey.replace(/^\[|\]$/g, '').replaceAll('_', ' ')

/** A run's own notes in plain words: they name steps by their inner key, "Assigned [part_2]: …". */
export function plainRunNote(text: string, name: (planKey: string) => string = stepLabel, target?: string): string {
  return text
    .replace(/^Assigned \[([^\]\s]+)\]: /, (_, key: string) => `${target ? `For ${target}, ` : ''}${name(key)}: `)
    .replace(/^(Completed|Task) \[([^\]\s]+)\]/, (_, word: string, key: string) => word === 'Task' ? name(key) : `Done: ${name(key)}`)
    .replace(/ ended with (\w+): /, (_, status: string) => `: ${taskStatusLabel(status).toLowerCase()}. `)
    .replace(/^Task completed: /, '')
    // Runs from before 0.2.52 stored these inner words; a bare code says nothing more than the state before it.
    .replace(/(?<=: \w+\. )Child run cancelled$/, 'It was stopped before it finished.')
    .replace(/(?<=: \w+\.) [A-Z]+(?:_[A-Z]+)+$/, '')
    .replace(/^Task (stopped_by_parent|cancelled) by user or parent cancellation\.$/, 'Task cancelled.')
    .replace(/^Task (\w+)(?= — |: |\.)/, (whole, status: string) => STATUS[status] ? `Task ${STATUS[status].toLowerCase()}` : whole)
    .replace(/^./, first => first.toUpperCase())
}

const ACTIVE = new Set(['pending', 'queued', 'running', 'awaiting_approval', 'cancelling'])
/** A task that will not change again: done, failed, cancelled and the like. */
export const isTaskFinished = (status: string) => !ACTIVE.has(status)

/** Private tasks cleared from the sidebar; their chats stay reachable from the group. */
const CLEARED_KEY = 'ghost-private-tasks-cleared'
export function readClearedTasks(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CLEARED_KEY) ?? '[]')
    return new Set(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
  } catch { return new Set() }
}
export function writeClearedTasks(ids: Set<string>): void {
  // shortcut: kept to the latest 500, enough for a sidebar that shows 8.
  try { localStorage.setItem(CLEARED_KEY, JSON.stringify([...ids].slice(-500))) } catch { /* the list just shows them again */ }
}
