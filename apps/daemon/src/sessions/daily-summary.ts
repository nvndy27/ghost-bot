// Local history only. In particular, do not instantiate a runtime, query the live
// worktree (which cannot tell us what changed yesterday), or publish task summaries.
import { createHash } from 'node:crypto'
import { posix, win32 } from 'node:path'
import type { DatabaseHandle } from '../db/client.ts'
import { redactSecrets } from '../errors.ts'
import { LINKED_SESSION } from './repository.ts'
import { LOCAL_USER_ID } from '../memory/service.ts'
import { readPrivateTaskExecution, readPrivateTaskMeta } from '../teams/private-task-identity.ts'

export type SummaryTarget =
  | { kind: 'session'; agentId: string; sessionId: string }
  | { kind: 'discussion'; teamId: string; discussionId: string | null }
  | { kind: 'groupRun'; teamId: string; teamRunId: string; agentId: string }
  | { kind: 'privateTask'; teamId: string; teamRunId: string; taskId: string; sessionId: string; agentId: string }

export interface DailySummaryRow {
  target: SummaryTarget
  actor: string
  title: string
  status: string
  files: string[]
  pendingApprovals: number
}

const ROW_LIMIT = 40
const CANDIDATE_LIMIT = 128
const FILE_LIMIT = 16
const EVENT_LIMIT = 256
const activeRun = "('queued','starting','running','awaiting_approval','cancelling')"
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

function dismissedDays(db: DatabaseHandle): string[] {
  const value = db.sqlite.prepare('SELECT value_json FROM settings WHERE key=? AND length(CAST(value_json AS BLOB))<=2048').get(dismissalKey)?.value_json
  if (typeof value !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(value)
    // Read the original single-day format too. Date-line travel can revisit
    // either local day without a restart, so remembering only one is insufficient.
    return (Array.isArray(parsed) ? parsed : [parsed]).filter((day): day is string =>
      typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)).slice(-32)
  } catch { return [] }
}

export function dismissDailySummary(db: DatabaseHandle, displayDay: string, now = new Date()): boolean {
  if (displayDay !== isoLocal(now)) return false // The app may have stayed open over midnight.
  db.transaction(()=>{
    const days = dismissedDays(db).filter(day=>day!==displayDay)
    db.sqlite.prepare('INSERT OR REPLACE INTO settings(key,value_json,updated_at) VALUES (?,?,?)')
      .run(dismissalKey, JSON.stringify([...days,displayDay].slice(-32)), now.toISOString())
  })
  return true
}

function displayText(value: string) {
  // Avoid controls/bidi overrides in untrusted historical titles and paths.
  return redactSecrets(value).replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,' ').trim().slice(0,200)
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

function runFiles(db: DatabaseHandle, runId: string, root: unknown, start: string, end: string) {
  // Bound the number/size of event payloads transferred into JS. The sequence
  // index walks backwards; never load tool output just to find a path.
  const recent = db.sqlite.prepare(`WITH recent AS MATERIALIZED (
      SELECT seq,type,timestamp,CASE WHEN type IN ('file.changed','tool.started','tool.completed')
       AND length(CAST(payload_json AS BLOB)) <= 65536 AND json_valid(payload_json) THEN payload_json END AS payload
      FROM run_events WHERE run_id=? AND timestamp<? ORDER BY seq DESC LIMIT ?
    )
    SELECT type,timestamp,CASE WHEN json_type(payload,'$.toolCallId')='text' AND length(json_extract(payload,'$.toolCallId'))<=200 THEN json_extract(payload,'$.toolCallId') END AS call,
      CASE WHEN json_type(payload,'$.toolName')='text' THEN substr(json_extract(payload,'$.toolName'),1,40) END AS tool,
      CASE WHEN json_type(payload,'$.summary')='text' THEN substr(json_extract(payload,'$.summary'),1,513) END AS summary,
      CASE WHEN json_type(payload,'$.path')='text' THEN substr(json_extract(payload,'$.path'),1,513) END AS path FROM recent ORDER BY seq DESC`).all(runId,end,EVENT_LIMIT+1)
  const writes = new Map<string,{tool: string; path: unknown}>()
  const files = new Set<string>()
  let truncated = recent.length > EVENT_LIMIT
  for (const e of recent.slice(0,EVENT_LIMIT).reverse()) {
    let path: unknown
    if (e.type === 'tool.started' && typeof e.call === 'string') {
      writes.delete(e.call)
      if (e.tool === 'Edit' || e.tool === 'Write' || e.tool === 'MultiEdit') writes.set(e.call,{tool:e.tool,path:e.summary})
    } else if (e.type === 'tool.completed' && typeof e.call === 'string') {
      const started = writes.get(e.call)
      writes.delete(e.call)
      if (started && started.tool === e.tool && e.summary === 'ok') path = started.path
    } else if (e.type === 'file.changed') path = e.path
    if (String(e.timestamp) >= start && path) {
      const label = fileLabel(path,root)
      if (label && !files.has(label)) {
        if (files.size === FILE_LIMIT) truncated = true
        else files.add(label)
      }
    }
  }
  return {files:[...files].sort(),truncated}
}

export function getDailySummary(db: DatabaseHandle, now = new Date()): {day: string; displayDay: string; rows: DailySummaryRow[]; truncated: boolean} | null {
  const { day, displayDay, start, end } = localSummaryWindow(now)
  if (dismissedDays(db).includes(displayDay)) return null
  const entries: { time: string; row: DailySummaryRow; files?: {id: string; workspace: unknown} }[] = []
  const priority = (r: DailySummaryRow) => r.pendingApprovals || r.status==='awaiting_approval' ? 2 :
    ['pending','queued','starting','running','cancelling'].includes(r.status) ? 1 : 0
  const orderEntries = (a: typeof entries[number], b: typeof entries[number]) =>priority(b.row)-priority(a.row) || b.time.localeCompare(a.time)
    || JSON.stringify(a.row.target).localeCompare(JSON.stringify(b.row.target))
  const privateEntries: typeof entries = []
  const limit = CANDIDATE_LIMIT + 1
  // First select small scalar candidates, then inspect JSON/targets. Existing
  // schema has no global timestamp index: SQLite may scan historical time keys,
  // but payloads, JS allocations and the returned card are bounded.
  const workspace = `CASE WHEN length(CAST(r.config_snapshot_json AS BLOB))<=262144 AND json_valid(r.config_snapshot_json)
    THEN CASE WHEN json_type(r.config_snapshot_json,'$.workspacePath')='text'
      THEN substr(json_extract(r.config_snapshot_json,'$.workspacePath'),1,4096) END END`
  const approvals = `(SELECT COUNT(*) FROM approvals p WHERE p.run_id=r.id AND p.session_id=r.session_id AND p.agent_id=r.agent_id
    AND p.status='pending' AND p.resolved_at IS NULL AND p.expires_at>?3)`
  const runHistory = db.sqlite.prepare(`
    WITH activity(run_id, at) AS (
      SELECT id,created_at FROM runs WHERE created_at>=?1 AND created_at<?2 UNION ALL
      SELECT run_id,MAX(timestamp) FROM run_events WHERE timestamp>=?1 AND timestamp<?2 GROUP BY run_id UNION ALL
      SELECT id,ended_at FROM runs WHERE ended_at>=?1 AND ended_at<?2 UNION ALL
      SELECT run_id,created_at FROM approvals WHERE created_at>=?1 AND created_at<?2
    ), candidate AS MATERIALIZED (
      SELECT r.id,MAX(activity.at) AS at,${approvals} AS approvals,r.status IN ${activeRun} AS unfinished
      FROM activity JOIN runs r ON r.id=activity.run_id
      JOIN sessions ON sessions.id=r.session_id AND sessions.agent_id=r.agent_id
      JOIN agents a ON a.id=sessions.agent_id
      WHERE sessions.archived_at IS NULL AND a.archived_at IS NULL AND NOT ${LINKED_SESSION}
        AND CASE WHEN length(CAST(r.config_snapshot_json AS BLOB))<=262144 AND json_valid(r.config_snapshot_json)
          THEN json_type(r.config_snapshot_json)='object' AND json_type(r.config_snapshot_json,'$.teamRouting') IS NULL ELSE 0 END
      GROUP BY r.id ORDER BY (approvals>0) DESC,unfinished DESC,at DESC,r.id LIMIT ${limit}
    )
    SELECT r.id,r.status,sessions.id AS session,substr(sessions.title,1,1000) AS title,sessions.agent_id,a.name,c.at,c.approvals,
      ${workspace} AS workspace,
      (SELECT CASE WHEN length(CAST(m.content_json AS BLOB))<=65536 AND json_valid(m.content_json)
        THEN CASE WHEN json_type(m.content_json,'$.text')='text' THEN substr(json_extract(m.content_json,'$.text'),1,1000) END END
       FROM messages m WHERE m.session_id=sessions.id AND m.run_id=r.id AND m.role='user'
       ORDER BY m.seq_order LIMIT 1) AS prompt
    FROM candidate c JOIN runs r ON r.id=c.id
    JOIN sessions ON sessions.id=r.session_id JOIN agents a ON a.id=sessions.agent_id
    ORDER BY (c.approvals>0) DESC,c.unfinished DESC,c.at DESC,r.id
  `).all({'1':start,'2':end,'3':now.toISOString()})
  let truncated = runHistory.length >= limit
  for (const r of runHistory.slice(0,CANDIDATE_LIMIT)) {
    entries.push({time:String(r.at),files:{id:String(r.id),workspace:r.workspace},row:{
      target:{kind:'session',sessionId:String(r.session),agentId:String(r.agent_id)}, actor:displayText(String(r.name)),
      title:displayText(String(r.prompt || r.title)), status:String(r.status), files:[], pendingApprovals:Number(r.approvals),
    }})
  }

  // The private pool is independent of personal activity. Pre-filter dates
  // and owner/identity relationships before spending the *valid entry* budget.
  const privateActivity = `(SELECT max(at) FROM (
    SELECT r.created_at AS at WHERE r.created_at>=?1 AND r.created_at<?2
    UNION ALL SELECT r.ended_at WHERE r.ended_at>=?1 AND r.ended_at<?2
    UNION ALL SELECT MAX(timestamp) FROM run_events WHERE run_id=r.id AND timestamp>=?1 AND timestamp<?2
    UNION ALL SELECT MAX(created_at) FROM approvals WHERE run_id=r.id AND created_at>=?1 AND created_at<?2
  ))`
  const privateRun = db.sqlite.prepare(`SELECT ${privateActivity} AS at,${workspace} AS workspace,${approvals} AS approvals
    FROM runs r WHERE r.id=?4`)
  // Broken legacy bindings are never returned. Keep a *separate* ceiling
  // for inspecting them, so a corrupt database cannot monopolize the daemon.
  const validationBudget = 1024
  const tasks = db.sqlite.prepare(`SELECT tr.id,t.status,t.created_at,t.updated_at,a.name
    FROM team_runs tr JOIN teams g ON g.id=tr.team_id AND g.owner_id=tr.owner_id
    JOIN team_tasks t ON t.team_run_id=tr.id AND t.team_id=g.id AND t.owner_id=g.owner_id AND t.plan_key='delegated_task'
    JOIN agents a ON a.id=t.assigned_bot_id AND a.archived_at IS NULL
    JOIN settings m ON m.key='teams.private-task-meta:'||tr.id
    JOIN sessions s ON s.agent_id=t.assigned_bot_id AND s.archived_at IS NULL AND s.id=CASE
      WHEN length(CAST(m.value_json AS BLOB))<=65536 AND json_valid(m.value_json) THEN json_extract(m.value_json,'$.sessionId') END
    JOIN settings marker ON marker.key='teams.child-session:'||s.id
    WHERE tr.owner_id=?3 AND g.archived_at IS NULL AND tr.idempotency_key LIKE 'private-task:%'
      AND (t.created_at>=?1 AND t.created_at<?2 OR t.updated_at>=?1 AND t.updated_at<?2 OR
        EXISTS (SELECT 1 FROM team_execution_links x JOIN runs r ON r.id=x.daemon_run_id
          WHERE x.team_task_id=t.id AND x.team_run_id=tr.id AND ${privateActivity} IS NOT NULL))
    ORDER BY (t.status='awaiting_approval' OR EXISTS (
      SELECT 1 FROM team_execution_links x JOIN runs r ON r.id=x.daemon_run_id AND r.agent_id=x.agent_id AND r.session_id=x.session_id
      WHERE x.team_task_id=t.id AND x.team_run_id=tr.id AND x.attempt=t.attempt AND x.role='worker'
        AND (r.status='awaiting_approval' OR EXISTS (SELECT 1 FROM approvals p WHERE p.run_id=r.id AND p.session_id=r.session_id
          AND p.agent_id=r.agent_id AND p.status='pending' AND p.resolved_at IS NULL AND p.expires_at>?4))
    )) DESC,(t.status IN ('pending','queued','running','cancelling')) DESC,t.updated_at DESC,t.id
    LIMIT ${validationBudget+1}`).iterate({'1':start,'2':end,'3':LOCAL_USER_ID,'4':now.toISOString()})
  let scanned = 0
  for (const task of tasks) {
    if (++scanned > validationBudget) { truncated = true; break }
    const meta = readPrivateTaskMeta(db,String(task.id))
    if (!meta) continue
    const link = readPrivateTaskExecution(db,meta)
    const r = link && privateRun.get({'1':start,'2':end,'3':now.toISOString(),'4':link.daemon_run_id})
    const time = [String(task.created_at),String(task.updated_at),...(r?.at ? [String(r.at)] : [])]
      .filter(ts=>ts>=start && ts<end).sort().at(-1)
    if (!time) continue
    const target: SummaryTarget = {kind:'privateTask',teamId:meta.teamId,teamRunId:meta.teamRunId,taskId:meta.taskId,sessionId:meta.sessionId,agentId:meta.assignedBotId}
    privateEntries.push({time,files:link && r?.at ? {id:link.daemon_run_id,workspace:r.workspace} : undefined,row:{
      target,actor:displayText(String(task.name)),title:displayText(meta.objective),files:[],pendingApprovals:Number(r?.approvals ?? 0),
      status:link?.status==='awaiting_approval' && task.status==='running' ? link.status : String(task.status),
    }})
  }

  // A possible approval above is only a scan-order hint. Rank/count it only
  // after the exact worker binding was independently validated, then cap.
  truncated ||= privateEntries.length > CANDIDATE_LIMIT
  privateEntries.sort(orderEntries)
  entries.push(...privateEntries.slice(0,CANDIDATE_LIMIT))

  // Ordinary group worker history is independently bounded and validated. A
  // routed child does not become a personal chat just because its title looks
  // ordinary. Match the authoritative worker dispatch, team and exact binding.
  const ordinary = db.sqlite.prepare(`SELECT parent.id teamRunId,g.id teamId,a.id agentId,a.name,
      substr(t.prompt,1,1000) title,r.id runId,r.status,${privateActivity} AS at,${workspace} AS workspace,${approvals} AS approvals,
      x.runtime_id runtimeId,x.account_id accountId,r.model_id modelId,r.effort,
      json_extract(r.config_snapshot_json,'$.teamRouting.revision') revision,child.value_json identity
    FROM team_execution_links x
    JOIN team_tasks t ON t.id=x.team_task_id AND t.team_run_id=x.team_run_id AND t.attempt=x.attempt AND t.assigned_bot_id=x.agent_id
    JOIN team_runs parent ON parent.id=x.team_run_id AND parent.team_id=t.team_id AND parent.owner_id=t.owner_id
    JOIN teams g ON g.id=parent.team_id AND g.owner_id=parent.owner_id AND g.archived_at IS NULL
    JOIN agents a ON a.id=x.agent_id AND a.archived_at IS NULL
    JOIN sessions s ON s.id=x.session_id AND s.agent_id=x.agent_id AND s.runtime_id=x.runtime_id AND s.account_id=x.account_id AND s.archived_at IS NULL
    JOIN runs r ON r.id=x.daemon_run_id AND r.session_id=s.id AND r.agent_id=a.id AND r.runtime_id=x.runtime_id
      AND r.idempotency_key='team:'||t.id||':attempt:'||x.attempt
    JOIN settings child ON child.key='teams.child-session:'||s.id AND length(CAST(child.value_json AS BLOB))<=128
    WHERE x.role='worker' AND g.owner_id=?4 AND parent.idempotency_key NOT LIKE 'private-task:%' AND t.plan_key<>'delegated_task'
      AND EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(g.member_bot_ids_json) THEN CASE WHEN json_type(g.member_bot_ids_json)='array' THEN g.member_bot_ids_json ELSE '[]' END ELSE '[]' END) WHERE type='text' AND value=a.id)
      AND NOT EXISTS(SELECT 1 FROM settings WHERE key='teams.private-task-meta:'||parent.id)
      AND NOT EXISTS(SELECT 1 FROM team_execution_links y WHERE y.daemon_run_id=r.id AND y.rowid<>x.rowid)
      AND NOT EXISTS(SELECT 1 FROM scheduler_execution_links z WHERE z.session_id=s.id OR z.daemon_run_id=r.id)
      AND NOT EXISTS(SELECT 1 FROM scheduler_tasks z WHERE z.daemon_run_id=r.id)
      AND NOT EXISTS(SELECT 1 FROM scheduler_approval_links z WHERE z.daemon_run_id=r.id)
      AND CASE WHEN length(CAST(r.config_snapshot_json AS BLOB))<=262144 AND json_valid(r.config_snapshot_json) THEN
        json_extract(r.config_snapshot_json,'$.teamRouting.teamId')=g.id AND
        json_extract(r.config_snapshot_json,'$.teamRouting.teamRunId')=parent.id AND
        json_extract(r.config_snapshot_json,'$.teamRouting.botId')=a.id AND
        json_extract(r.config_snapshot_json,'$.teamRouting.accountId')=x.account_id AND
        json_type(r.config_snapshot_json,'$.teamRouting.revision')='text'
      ELSE 0 END
      AND ${privateActivity} IS NOT NULL
    ORDER BY (approvals>0) DESC,(r.status IN ${activeRun}) DESC,at DESC,r.id LIMIT ${validationBudget+1}`)
    .iterate({'1':start,'2':end,'3':now.toISOString(),'4':LOCAL_USER_ID})
  const binding = db.sqlite.prepare('SELECT 1 FROM settings WHERE key=? AND value_json=?')
  const groupEntries: typeof entries = []
  let groupScanned=0
  for(const row of ordinary) {
    if(++groupScanned>validationBudget){truncated=true;break}
    // Match the actual coordinator's immutable identity tuple (not a display title).
    const {teamId,teamRunId,agentId,runtimeId,accountId,modelId,effort,revision}=row
    if(![teamId,teamRunId,agentId,runtimeId,accountId,modelId,effort,revision].every(v=>typeof v==='string'&&v.length>0&&v.length<=4096))continue
    const identity=createHash('sha256').update(JSON.stringify([teamId,teamRunId,agentId,{runtimeId,accountId,modelId,effort},revision])).digest('hex')
    if(row.identity!==JSON.stringify(identity))continue
    const session=db.sqlite.prepare('SELECT session_id FROM runs WHERE id=?').get(row.runId)?.session_id
    if(typeof session!=='string'||!binding.get('teams.session-binding:'+identity,JSON.stringify(session)))continue
    groupEntries.push({time:String(row.at),files:{id:String(row.runId),workspace:row.workspace},row:{
      target:{kind:'groupRun',teamId:String(teamId),teamRunId:String(teamRunId),agentId:String(agentId)},
      actor:displayText(String(row.name)),title:displayText(String(row.title)),status:String(row.status),files:[],pendingApprovals:Number(row.approvals),
    }})
  }
  truncated ||= groupEntries.length>CANDIDATE_LIMIT
  groupEntries.sort(orderEntries)
  entries.push(...groupEntries.slice(0,CANDIDATE_LIMIT))

  // Discussion prompts belong only to their original group/thread. Replies
  // themselves can contain private text; read only the participating bot IDs.
  const discussions = db.sqlite.prepare(`WITH d AS MATERIALIZED (SELECT dt.team_id,dt.discussion_id,substr(dt.prompt,1,1000) AS prompt,dt.created_at,
      CASE WHEN length(CAST(dt.replies_json AS BLOB))<=262144 THEN dt.replies_json END AS replies_json,g.name
      FROM team_discussion_turns dt JOIN teams g ON g.id=dt.team_id
      WHERE g.owner_id=? AND g.archived_at IS NULL AND dt.created_at>=? AND dt.created_at<?
      ORDER BY dt.created_at DESC,dt.seq DESC LIMIT ${limit})
    SELECT d.team_id,d.discussion_id,d.prompt,d.created_at,d.name,
      (SELECT group_concat(name, ', ') FROM (SELECT DISTINCT a.name FROM json_each(CASE WHEN json_valid(d.replies_json)
        THEN d.replies_json ELSE '[]' END) reply JOIN agents a ON a.id=CASE WHEN reply.type='object'
        THEN json_extract(reply.value,'$.botId') END ORDER BY a.name)) AS actors
    FROM d`).all(LOCAL_USER_ID,start,end)
  truncated ||= discussions.length >= limit
  for (const turn of discussions.slice(0,CANDIDATE_LIMIT)) entries.push({time:String(turn.created_at),row:{
    target:{kind:'discussion',teamId:String(turn.team_id),discussionId:turn.discussion_id === null ? null : String(turn.discussion_id)},
    actor:displayText(String(turn.actors ?? turn.name)),title:displayText(String(turn.prompt)),status:'discussion',files:[],pendingApprovals:0,
  }})
  entries.sort(orderEntries)
  truncated ||= entries.length > ROW_LIMIT
  const rows = entries.slice(0,ROW_LIMIT).map(entry=>{
    if (entry.files) {
      const history = runFiles(db,entry.files.id,entry.files.workspace,start,end)
      entry.row.files = history.files
      truncated ||= history.truncated
    }
    return entry.row
  })
  return rows.length || truncated ? {day,displayDay,rows,truncated} : null
}
