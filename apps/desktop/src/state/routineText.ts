/** What Run now did: the daemon queues a task, it does not run it on the spot. */
export function runNowMessage(name: string, result: unknown): string {
  const { task, created } = (result ?? {}) as { task?: { status?: unknown }; created?: unknown }
  const status = typeof task?.status === 'string' ? task.status : 'queued'
  if (created === false) return `"${name}" already has a run waiting (${status.replaceAll('_', ' ')}).`
  if (status === 'queued') return `Queued a run of "${name}". It starts when the scheduler picks it up; its status shows under Inspect.`
  if (status === 'running') return `"${name}" is running.`
  return `Run of "${name}": ${status.replaceAll('_', ' ')}.`
}

/** A stored ISO time as this computer's clock reads it. */
export function localTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone })
}
