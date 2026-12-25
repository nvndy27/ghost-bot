import { z } from 'zod'

const id = z.string().min(1).max(256)
const date = z.iso.date()
const target = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('session'),agentId:id,sessionId:id}).strict(),
  z.object({kind:z.literal('discussion'),teamId:id,discussionId:id.nullable()}).strict(),
  z.object({kind:z.literal('groupRun'),teamId:id,teamRunId:id,agentId:id}).strict(),
  z.object({kind:z.literal('privateTask'),teamId:id,teamRunId:id,taskId:id,sessionId:id,agentId:id}).strict(),
])
const row = z.object({target,actor:z.string().max(200),title:z.string().max(200),status:z.string().max(64),
  files:z.array(z.string().max(512)).max(16),pendingApprovals:z.number().int().min(0)}).strict()
const summary = z.object({day:date,displayDay:date,rows:z.array(row).max(40),truncated:z.boolean()}).strict()
export const DailySummaryResponseSchema = z.object({summary:summary.nullable()}).strict()
export const DailySummaryDismissSchema = z.object({displayDay:date}).strict()
export const DailySummaryDismissedSchema = z.object({dismissed:z.boolean()}).strict()
export type DailySummary = z.infer<typeof summary>
export type DailySummaryRow = z.infer<typeof row>
