/** What Run now did: the daemon queues a task, it does not run it on the spot. */
export function runNowMessage(name: string, result: unknown): string {
  const { task, created } = (result ?? {}) as { task?: { status?: unknown }; created?: unknown }
  const status = typeof task?.status === 'string' ? task.status : 'queued'
  if (created === false) return `"${name}" already has a run waiting (${status.replaceAll('_', ' ')}).`
  if (status === 'queued') return `Queued a run of "${name}". It starts when the scheduler picks it up; its status shows under History.`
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

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** When a routine runs, in words. The time is the routine's own, in its time zone. */
export function scheduleText(trigger: Record<string, unknown>): string {
  const at = `${String(trigger.hour ?? 0).padStart(2, '0')}:${String(trigger.minute ?? 0).padStart(2, '0')}`
  if (trigger.kind === 'daily') return `Every day at ${at}`
  if (trigger.kind === 'weekly') return `${(Array.isArray(trigger.daysOfWeek) ? trigger.daysOfWeek : []).map(day => DAYS[Number(day)] ?? day).join(', ')} at ${at}`
  if (trigger.kind === 'one-time') return 'Once'
  if (trigger.kind === 'interval') {
    const minutes = Math.round(Number(trigger.intervalMs) / 60_000)
    return minutes % 60 === 0 ? `Every ${minutes === 60 ? 'hour' : `${minutes / 60} hours`}` : `Every ${minutes === 1 ? 'minute' : `${minutes} minutes`}`
  }
  return typeof trigger.expression === 'string' ? `Cron ${trigger.expression}` : String(trigger.kind)
}
