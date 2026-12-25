import type { DailySummaryRow } from '@ghost-bot/shared-types/ipc'

export function groupSummaryRows(rows: DailySummaryRow[], expanded: boolean) {
  const groups = new Map<string,{key:string;actor:string;unfinished:boolean;rows:DailySummaryRow[]}>()
  for (const row of rows) {
    const key = row.target.kind === 'discussion' ? 'discussion:'+row.target.teamId+':'+row.actor : 'bot:'+row.target.agentId
    const group = groups.get(key) ?? {key,actor:row.actor,unfinished:false,rows:[]}
    group.rows.push(row)
    group.unfinished ||= unfinishedSummaryRow(row)
    groups.set(key,group)
  }
  const sorted=[...groups.values()].sort((a,b)=>Number(b.unfinished)-Number(a.unfinished))
  return sorted.length>6 && !expanded ? {groups:sorted.slice(0,5),hidden:sorted.length-5} : {groups:sorted,hidden:0}
}
export const unfinishedSummaryRow = (row:DailySummaryRow) => row.pendingApprovals>0 || !['discussion','completed'].includes(row.status)
export const continuationDraft = (row:DailySummaryRow) => 'Continue: '+row.title

/** Even when the date text stays unchanged, changing the OS zone moves yesterday's boundaries. */
export const summaryCalendarKey = (now = new Date(), timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) =>
  timeZone + ':' + new Intl.DateTimeFormat('en-CA', {timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
