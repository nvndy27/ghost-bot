import { z } from 'zod'

export const Activity = z.enum(['idle', 'thinking', 'working', 'debugging', 'waiting-approval', 'completed',
  'unknown', 'disconnected', 'unavailable', 'degraded', 'stale', 'failed', 'cancelled', 'cancelling'])
export type Activity = z.infer<typeof Activity>

export const ActivityScenario = z.enum(['lifecycle', 'cancel', 'failure', 'disconnect', 'gap'])
export const ActivitySource = z.enum(['synthetic', 'codex', 'opencode', 'interactive'])
export const ActivityLane = z.strictObject({ source: ActivitySource, slot: z.number().int().min(0).max(8) })
export const ActivityAdvance = ActivityLane.extend({
  sessionId: z.uuid(), generation: z.number().int().positive(), sequence: z.number().int().nonnegative(),
})
export const ActivityReset = ActivityLane.extend({ scenario: ActivityScenario })
export const ActivityProjection = z.strictObject({
  sessionId: z.uuid(), generation: z.number().int().positive(), sequence: z.number().int().nonnegative(),
  runtime: z.enum(['codex', 'opencode']), activity: Activity,
  provenance: z.enum(['synthetic-demo', 'fixture-structured', 'fixture-interactive']),
  gap: z.boolean(), incomplete: z.boolean(), canAdvance: z.boolean(), expiresAt: z.number().int().nullable(),
})
export type ActivityProjection = z.infer<typeof ActivityProjection>
export interface ActivityDemoBridge {
  reset(input: z.infer<typeof ActivityReset>): Promise<ActivityProjection>
  read(input: z.infer<typeof ActivityLane>): Promise<ActivityProjection | null>
  next(input: z.infer<typeof ActivityAdvance>): Promise<ActivityProjection>
}
