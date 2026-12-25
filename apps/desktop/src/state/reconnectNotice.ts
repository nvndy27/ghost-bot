/** What a running reply says while its provider reconnects: "Connection problem, trying again (2 of 10)". */
export function reconnectNotice(payload: Record<string, unknown>): string {
  const attempt = typeof payload.attempt === 'number' ? payload.attempt : 1
  const max = typeof payload.maxAttempts === 'number' ? payload.maxAttempts : null
  return `Connection problem, trying again (${max ? `${attempt} of ${max}` : attempt})`
}
