// Canonical group/routine ownership predicate used by both session lifecycle and migration 0018.
// Keep this snapshot stable for databases upgrading from 0017. Uses the sessions table name.
export const TEAM_SESSION_SETTING_PREFIX = 'teams.child-session:'
export const personalSessionSql = "NOT EXISTS (SELECT 1 FROM settings WHERE key = 'teams.child-session:' || sessions.id)"
export const SESSION_RUNS = '(SELECT id FROM runs WHERE session_id = sessions.id)'
/** Work of a group or a routine, which still points at the conversation. The titles cover one that has not run yet. */
export const linkedSessionSql = `(
  NOT ${personalSessionSql}
  OR EXISTS (SELECT 1 FROM team_execution_links WHERE session_id = sessions.id OR daemon_run_id IN ${SESSION_RUNS})
  OR EXISTS (SELECT 1 FROM scheduler_execution_links WHERE session_id = sessions.id OR daemon_run_id IN ${SESSION_RUNS})
  OR EXISTS (SELECT 1 FROM scheduler_approval_links WHERE daemon_run_id IN ${SESSION_RUNS})
  OR EXISTS (SELECT 1 FROM scheduler_tasks WHERE daemon_run_id IN ${SESSION_RUNS})
  OR EXISTS (SELECT 1 FROM scheduler_routines WHERE sessions.title = 'routine:' || id || ':' || sessions.agent_id)
  OR EXISTS (SELECT 1 FROM team_runs WHERE sessions.title = 'team:' || id || ':' || sessions.agent_id)
  OR sessions.title = 'team:standalone:' || sessions.agent_id
)`
