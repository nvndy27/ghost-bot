import { RunIdParamsSchema, SteerRunBodySchema } from '@ghost-bot/shared-types/ipc'

/** The one place a daemon request body is encoded: callers pass plain objects, never strings. */
export function encodeDaemonBody(body: unknown): string | undefined {
  return body !== undefined ? JSON.stringify(body) : undefined
}

/** "Send into this reply": the daemon request for the renderer's { runId, text }. */
export function steerRequest(params: unknown) {
  const { runId, text } = (params ?? {}) as { runId?: unknown; text?: unknown }
  const id = RunIdParamsSchema.parse({ runId }).runId
  return { path: `/runs/${encodeURIComponent(id)}/steer`, options: { method: 'POST' as const, body: SteerRunBodySchema.parse({ text }) } }
}
