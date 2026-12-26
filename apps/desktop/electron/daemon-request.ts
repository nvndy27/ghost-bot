import { RunIdParamsSchema, SteerRunBodySchema } from '@ghost-bot/shared-types/ipc'

/** The one place a daemon request body is encoded: callers pass plain objects, never strings. */
export function encodeDaemonBody(body: unknown): string | undefined {
  return body !== undefined ? JSON.stringify(body) : undefined
}

/** "Send into this reply": the daemon request for the renderer's { runId, text }. */
export function steerRequest(params: unknown) {
  const { runId, text } = (params ?? {}) as { runId?: unknown; text?: unknown }
  const id = RunIdParamsSchema.parse({ runId }).runId
  return { path: `/runs/${encodeURIComponent(id)}/steer`, options: { method: 'POST' as const, body: SteerRunBodySchema.parse({ text }), timeoutMs: RUN_REQUEST_MS } }
}

/** Connecting Antigravity opens agy twice and lists its models; each step may take 45 s on a slow first start. */
export const ANTIGRAVITY_CONNECT_MS = 240_000

export const DAEMON_TIMEOUT = 'Daemon request timed out'
/** Starting, retrying and steering a run can wait on the provider's checks: well past the 5 s of other calls. */
export const RUN_REQUEST_MS = 60_000

/** A start or retry that timed out is asked again with the same idempotencyKey; the daemon answers with the run it made. */
export async function askAgainOnTimeout<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask()
  } catch (err) {
    if (!(err instanceof Error) || err.message !== DAEMON_TIMEOUT) throw err
    return ask()
  }
}
