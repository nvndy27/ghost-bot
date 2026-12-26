import type { DatabaseSync } from 'node:sqlite'
import { LOCAL_USER_ID } from '../memory/service.ts'

export interface GroupWriterKey {
  teamId: string; teamRunId: string; botId: string; sessionId: string; runId: string
  accountId: string; identity: string; revision: string
}

/** Group labels are an authority decision, not an inference from a child session's name.
 * Check immutable dispatch evidence AND its current membership, attempt, and session binding.
 * No label, run identifier or Stop is exposed if any part is unavailable. */
export function groupWriterIsCurrent(db: DatabaseSync, key: GroupWriterKey): boolean {
  try {
    return Boolean(db.prepare(`
      SELECT 1 FROM team_execution_links x
      JOIN team_tasks t ON t.id=x.team_task_id AND t.team_run_id=x.team_run_id
        AND t.attempt=x.attempt AND t.assigned_bot_id=x.agent_id AND t.status IN ('running','awaiting_approval')
      JOIN team_runs parent ON parent.id=x.team_run_id AND parent.team_id=t.team_id
        AND parent.owner_id=t.owner_id AND parent.status='running'
        AND parent.idempotency_key NOT LIKE 'private-task:%'
      JOIN teams g ON g.id=parent.team_id AND g.owner_id=parent.owner_id AND g.archived_at IS NULL
      JOIN agents a ON a.id=x.agent_id AND a.archived_at IS NULL
      JOIN sessions s ON s.id=x.session_id AND s.agent_id=a.id AND s.account_id=x.account_id
        AND s.runtime_id=x.runtime_id AND s.archived_at IS NULL
      JOIN runs r ON r.id=x.daemon_run_id AND r.session_id=s.id AND r.agent_id=a.id
        AND r.runtime_id=x.runtime_id AND r.permission_mode IN ('ask-approval','workspace')
        AND r.status IN ('running','awaiting_approval')
        AND (t.status='running' OR r.status='awaiting_approval')
      JOIN settings child ON child.key='teams.child-session:' || s.id AND child.value_json=?
      WHERE x.role='worker' AND x.runtime_id='codex' AND r.id=? AND s.id=? AND a.id=?
        AND g.id=? AND parent.id=? AND x.account_id=? AND g.owner_id=?
        AND EXISTS (SELECT 1 FROM json_each(g.member_bot_ids_json) WHERE type='text' AND value=a.id)
        AND NOT EXISTS (SELECT 1 FROM settings WHERE key='teams.private-task-meta:' || parent.id)
        AND NOT EXISTS (SELECT 1 FROM team_execution_links y WHERE y.daemon_run_id=r.id AND y.rowid<>x.rowid)
        AND json_extract(r.config_snapshot_json,'$.teamRouting.teamId')=g.id
        AND json_extract(r.config_snapshot_json,'$.teamRouting.teamRunId')=parent.id
        AND json_extract(r.config_snapshot_json,'$.teamRouting.botId')=a.id
        AND json_extract(r.config_snapshot_json,'$.teamRouting.accountId')=x.account_id
        AND json_extract(r.config_snapshot_json,'$.teamRouting.revision')=?
    `).get(JSON.stringify(key.identity),key.runId,key.sessionId,key.botId,key.teamId,key.teamRunId,key.accountId,LOCAL_USER_ID,key.revision))
  } catch { return false }
}

export function groupProjectIsCurrent(db:DatabaseSync, projectId:string, group:{teamId:string;teamRunId:string}) {
  try {
    return Boolean(db.prepare(`
      SELECT 1 FROM teams g JOIN team_runs p ON p.team_id=g.id AND p.owner_id=g.owner_id
      WHERE g.id=? AND g.project_id=? AND g.owner_id=? AND g.archived_at IS NULL AND p.id=?
        AND p.status='running' AND p.idempotency_key NOT LIKE 'private-task:%'
        AND NOT EXISTS (SELECT 1 FROM settings WHERE key='teams.private-task-meta:' || p.id)
    `).get(group.teamId,projectId,LOCAL_USER_ID,group.teamRunId))
  } catch { return false }
}
