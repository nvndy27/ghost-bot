// Local history only. In particular, do not instantiate a runtime, query the live
// worktree (which cannot tell us what changed yesterday), or publish task summaries.
import { posix, win32 } from 'node:path'
import type { DatabaseHandle } from '../db/client.ts'
import { redactSecrets } from '../errors.ts'
import { LOCAL_USER_ID } from '../memory/service.ts'
import { readPrivateTaskExecution, readPrivateTaskMeta } from '../teams/private-task-identity.ts'

export type SummaryTarget =
  | { kind: 'session'; agentId: string; sessionId: string }
  | { kind: 'discussion'; teamId: string; discussionId: string | null }
  | { kind: 'privateTask'; teamId: string; teamRunId: string; taskId: string; sessionId: string; agentId: string }

export interface DailySummaryRow {
  target: SummaryTarget
  actor: string
  title: string
  status: string
  files: string[]
  pendingApprovals: number
}

const dismissalKey = 'daily-summary.dismissed-day'
const isoLocal = (date: Date) => [String(date.getFullYear()).padStart(4,'0'), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-')

export function localSummaryWindow(now: Date) {
  const today = new Date(now)
  today.setHours(0,0,0,0)
  const previous = new Date(today)
  previous.setDate(previous.getDate()-1)
  previous.setHours(0,0,0,0)
  return { day: isoLocal(previous), displayDay: isoLocal(today), start: previous.toISOString(), end: today.toISOString() }
}

export function dismissDailySummary(db: DatabaseHandle, displayDay: string, now = new Date()): boolean {
  if (displayDay !== isoLocal(now)) return false // The app may have stayed open over midnight.
  db.sqlite.prepare('INSERT OR REPLACE INTO settings(key,value_json,updated_at) VALUES (?,?,?)')
    .run(dismissalKey, JSON.stringify(displayDay), now.toISOString())
  return true
}

function displayText(value: string) {
  // Avoid controls/bidi overrides in untrusted historical titles and paths.
  return redactSecrets(value).replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,' ').trim().slice(0,200)
}

function jsonObject(value: string): Record<string,unknown> {
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}

function fileLabel(raw: unknown, root: unknown) {
  if (typeof raw !== 'string' || raw.length > 512 || !raw || raw.trim() !== raw || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(raw)) return null
  // Use the recorded run workspace, not the bot's current workspace or cwd.
  const path = /^(?:[A-Za-z]:|\\\\)/.test(raw) || (typeof root === 'string' && win32.isAbsolute(root) && !posix.isAbsolute(root)) ? win32 : posix
  let relative = raw
  if (path.isAbsolute(raw)) {
    if (typeof root !== 'string' || !path.isAbsolute(root)) return null
    relative = path.relative(root,raw)
  }
  relative = relative.replaceAll('\\','/')
  if (!relative || relative === '.' || relative.startsWith('/') || /[:]/.test(relative) || relative.split('/').includes('..') || relative.startsWith('~')) return null
  return displayText(posix.normalize(relative))
}

function runFiles(db: DatabaseHandle, runId: string, root: unknown, start: string, end: string): string[] {
  // Claude's persisted Edit/Write pairs contain a path only on tool.started.
  // Read, failed, anonymous, unpaired and speculative operations never count.
  const events = db.sqlite.prepare(`SELECT type,payload_json,timestamp FROM run_events
    WHERE run_id=? AND timestamp<? AND type IN ('file.changed','tool.started','tool.completed') ORDER BY seq`).iterate(runId,end)
  const writes = new Map<string,{tool: string; path: unknown}>()
  const files = new Set<string>()
  for (const event of events) {
    const data = jsonObject(String(event.payload_json))
    let path: unknown
    if (event.type === 'tool.started' && typeof data.toolCallId === 'string') {
      writes.delete(data.toolCallId)
      if (data.toolName === 'Edit' || data.toolName === 'Write' || data.toolName === 'MultiEdit') {
        writes.set(data.toolCallId,{tool:data.toolName,path:data.summary})
      }
    } else if (event.type === 'tool.completed' && typeof data.toolCallId === 'string') {
      const started = writes.get(data.toolCallId)
      writes.delete(data.toolCallId)
      if (started && started.tool === data.toolName && data.summary === 'ok') path = started.path
    } else if (event.type === 'file.changed') path = data.path
    if (typeof event.timestamp === 'string' && event.timestamp >= start && path) {
      const label = fileLabel(path,root)
      if (label) files.add(label)
    }
  }
  return [...files].sort()
}

export function getDailySummary(db: DatabaseHandle, now = new Date()): {day: string; displayDay: string; rows: DailySummaryRow[]} | null {
  const { day, displayDay, start, end } = localSummaryWindow(now)
  if (db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(dismissalKey)?.value_json === JSON.stringify(displayDay)) return null
  const entries: { time: string; row: DailySummaryRow }[] = []
  const runHistory = db.sqlite.prepare(`
    WITH activity(run_id, at) AS (
      SELECT id,created_at FROM runs WHERE created_at>=?1 AND created_at<?2 UNION ALL
      SELECT run_id,MAX(timestamp) FROM run_events WHERE timestamp>=?1 AND timestamp<?2 GROUP BY run_id UNION ALL
      SELECT id,ended_at FROM runs WHERE ended_at>=?1 AND ended_at<?2 UNION ALL
      SELECT run_id,created_at FROM approvals WHERE created_at>=?1 AND created_at<?2
    )
    SELECT r.id,r.status,s.id AS session,s.title,s.agent_id,a.name, MAX(activity.at) AS at,
      CASE WHEN json_valid(r.config_snapshot_json) THEN json_extract(r.config_snapshot_json,'$.workspacePath') END AS workspace,
      (EXISTS (SELECT 1 FROM settings WHERE key='teams.child-session:' || s.id)
       OR EXISTS (SELECT 1 FROM team_execution_links x WHERE x.daemon_run_id=r.id)
       OR CASE WHEN json_valid(r.config_snapshot_json) THEN json_type(r.config_snapshot_json,'$.teamRouting') IS NOT NULL ELSE 0 END) AS child,
      (SELECT CASE WHEN json_valid(m.content_json) AND json_type(m.content_json,'$.text')='text'
              THEN substr(json_extract(m.content_json,'$.text'),1,1000) END
       FROM messages m WHERE m.session_id=s.id AND m.run_id=r.id AND m.role='user'
       ORDER BY m.seq_order LIMIT 1) AS prompt,
      (SELECT COUNT(*) FROM approvals p WHERE p.run_id=r.id AND p.session_id=s.id AND p.agent_id=s.agent_id
        AND p.status='pending' AND p.resolved_at IS NULL AND p.expires_at>?3) AS approvals
    FROM activity JOIN runs r ON r.id=activity.run_id
    JOIN sessions s ON s.id=r.session_id AND s.agent_id=r.agent_id JOIN agents a ON a.id=s.agent_id
    WHERE s.archived_at IS NULL AND a.archived_at IS NULL GROUP BY r.id
  `).all({'1':start,'2':end,'3':now.toISOString()})
  const makeRow = (r: typeof runHistory[number], target: SummaryTarget, title: string): DailySummaryRow => ({
    target, actor:displayText(String(r.name)), title:displayText(title), status:String(r.status),
    files:runFiles(db,String(r.id),r.workspace,start,end), pendingApprovals:Number(r.approvals),
  })
  const childRuns = new Map<string,typeof runHistory[number]>()
  for (const r of runHistory) {
    if (r.child) { childRuns.set(String(r.id),r); continue }
    entries.push({time:String(r.at),row:makeRow(r,{kind:'session',sessionId:String(r.session),agentId:String(r.agent_id)},String(r.prompt || r.title))})
  }

  // Never project generic child sessions as personal chats. Unvalidated private
  // bindings (including renamed, forged and foreign-owner metadata) fail closed.
  const tasks = db.sqlite.prepare(`SELECT tr.id,t.status,t.created_at,t.updated_at,a.name
    FROM team_runs tr JOIN teams g ON g.id=tr.team_id AND g.owner_id=tr.owner_id
    JOIN team_tasks t ON t.team_run_id=tr.id AND t.team_id=g.id AND t.owner_id=g.owner_id AND t.plan_key='delegated_task'
    JOIN agents a ON a.id=t.assigned_bot_id AND a.archived_at IS NULL
    WHERE tr.owner_id=? AND g.archived_at IS NULL AND tr.idempotency_key LIKE 'private-task:%'
      AND (t.created_at<? AND t.updated_at>=? OR EXISTS (SELECT 1 FROM team_execution_links x WHERE x.team_task_id=t.id))`).all(LOCAL_USER_ID,end,start)
  for (const task of tasks) {
    const meta = readPrivateTaskMeta(db,String(task.id))
    if (!meta) continue
    const link = readPrivateTaskExecution(db,meta)
    const r = link && childRuns.get(link.daemon_run_id)
    const time = [String(task.created_at),String(task.updated_at),...(r ? [String(r.at)] : [])]
      .filter(ts=>ts>=start && ts<end).sort().at(-1)
    if (!time) continue
    const target: SummaryTarget = {kind:'privateTask',teamId:meta.teamId,teamRunId:meta.teamRunId,taskId:meta.taskId,sessionId:meta.sessionId,agentId:meta.assignedBotId}
    const row = r ? makeRow(r,target,meta.objective) : {target,actor:displayText(String(task.name)),title:displayText(meta.objective),status:String(task.status),files:[],pendingApprovals:0}
    row.status = link?.status === 'awaiting_approval' && task.status === 'running' ? link.status : String(task.status)
    entries.push({time,row})
  }

  // Discussion prompts belong only to their original group/thread. Replies
  // themselves can contain private text; read only the participating bot IDs.
  const discussions = db.sqlite.prepare(`SELECT d.team_id,d.discussion_id,d.prompt,d.created_at,g.name,
      (SELECT group_concat(name, ', ') FROM (SELECT DISTINCT a.name FROM json_each(CASE WHEN json_valid(d.replies_json)
        THEN d.replies_json ELSE '[]' END) reply JOIN agents a ON a.id=CASE WHEN reply.type='object'
        THEN json_extract(reply.value,'$.botId') END ORDER BY a.name)) AS actors
    FROM team_discussion_turns d JOIN teams g ON g.id=d.team_id
    WHERE g.owner_id=? AND g.archived_at IS NULL AND d.created_at>=? AND d.created_at<?`).all(LOCAL_USER_ID,start,end)
  for (const turn of discussions) entries.push({time:String(turn.created_at),row:{
    target:{kind:'discussion',teamId:String(turn.team_id),discussionId:turn.discussion_id === null ? null : String(turn.discussion_id)},
    actor:displayText(String(turn.actors ?? turn.name)),title:displayText(String(turn.prompt)),status:'discussion',files:[],pendingApprovals:0,
  }})
  entries.sort((a,b)=>b.time.localeCompare(a.time))
  return entries.length ? {day,displayDay,rows:entries.map(e=>e.row)} : null
}
