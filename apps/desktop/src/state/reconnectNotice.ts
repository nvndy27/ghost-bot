/** What a running reply says while its provider reconnects: "Connection problem, trying again (2 of 10)". */
export function reconnectNotice(payload: Record<string, unknown>): string {
  const attempt = typeof payload.attempt === 'number' ? payload.attempt : 1
  const max = typeof payload.maxAttempts === 'number' ? payload.maxAttempts : null
  return `Connection problem, trying again (${max ? `${attempt} of ${max}` : attempt})`
}

/** Shown on a running reply while Ghost Bot's own service does not answer; the run itself is not failed for it. */
export const DAEMON_SILENT = 'Ghost Bot is not answering, trying again'

/** Waits between tries to read a running reply after an error: 0.5 s doubling to 5 s. */
export const pollRetryDelay = (failures: number) => Math.min(5000, 250 * 2 ** failures)
