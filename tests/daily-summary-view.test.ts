import assert from 'node:assert/strict'
import test from 'node:test'
import { DailySummaryResponseSchema, DailySummaryDismissSchema } from '../packages/shared-types/daily-summary.ts'
import { groupSummaryRows, continuationDraft } from '../apps/desktop/src/state/dailySummary.ts'

test('daily summary IPC fails closed for stale/malformed fields and oversized projections',()=>{
  assert.ok(DailySummaryResponseSchema.safeParse({summary:null}).success)
  assert.ok(!DailySummaryDismissSchema.safeParse({displayDay:'2026-02-30',now:'2026-02-30'}).success)
  assert.ok(!DailySummaryResponseSchema.safeParse({summary:{rows:Array(41).fill({}),day:'today'}}).success)
})

test('group visible bot activity, split done/unfinished, preserve all remaining bots after expanding',()=>{
  const source=Array.from({length:7},(_,i)=>({actor:'Bot '+i,title:'Task '+i,status:i===6?'awaiting_approval':'completed',
    files:[],pendingApprovals:i===6?1:0,target:{kind:'session' as const,sessionId:'s'+i,agentId:'b'+i}}))
  const compact=groupSummaryRows(source,false), full=groupSummaryRows(source,true)
  assert.equal(compact.groups.length,5)
  assert.equal(compact.hidden,2)
  assert.equal(full.groups.length,7)
  assert.ok(full.groups[0]!.unfinished)
  assert.equal(continuationDraft(source[6]!), 'Continue: Task 6')
})

test('same displayed date in two time zones still invalidates the previous-day window', async()=>{
  const {summaryCalendarKey} = await import('../apps/desktop/src/state/dailySummary.ts')
  const instant = new Date('2026-06-12T14:00:00Z')
  assert.notEqual(summaryCalendarKey(instant,'Europe/Paris'),summaryCalendarKey(instant,'America/New_York'))
  assert.notEqual(summaryCalendarKey(instant,'Pacific/Auckland'),summaryCalendarKey(new Date('2026-06-11T14:00:00Z'),'Pacific/Auckland'))
})
