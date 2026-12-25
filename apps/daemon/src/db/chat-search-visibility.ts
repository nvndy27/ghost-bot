import { linkedSessionSql } from './session-visibility-v1.ts'

const boundId = (col: string, path: string) => `CASE WHEN json_valid(${col}) THEN json_extract(${col},'${path}') END`

/** Only IDs are cached here. Text is removed transactionally when the source becomes private. */
export const searchVisibilitySchema = `
  CREATE INDEX idx_chat_search_team_execution ON team_execution_links(session_id);
  CREATE INDEX idx_chat_search_team_run_link ON team_execution_links(daemon_run_id);
  CREATE INDEX idx_chat_search_scheduler_execution ON scheduler_execution_links(session_id);
  CREATE INDEX idx_chat_search_scheduler_run_link ON scheduler_execution_links(daemon_run_id);
  CREATE INDEX idx_chat_search_scheduler_task_link ON scheduler_tasks(daemon_run_id);
  CREATE INDEX idx_chat_search_binding ON settings(${boundId('value_json','$')}) WHERE key GLOB 'teams.session-binding:*';
  CREATE INDEX idx_chat_search_task_meta ON settings(${boundId('value_json','$.sessionId')}) WHERE key GLOB 'teams.private-task-meta:*';
  CREATE VIEW chat_search_route_source AS
    SELECT key, substr(key,length('teams.child-session:')+1) session_id FROM settings WHERE key GLOB 'teams.child-session:*'
    UNION ALL SELECT key,${boundId('value_json','$')} FROM settings WHERE key GLOB 'teams.session-binding:*'
    UNION ALL SELECT key,${boundId('value_json','$.sessionId')} FROM settings WHERE key GLOB 'teams.private-task-meta:*';
  CREATE TABLE chat_search_routes(key TEXT PRIMARY KEY, session_id TEXT NOT NULL);
  INSERT INTO chat_search_routes SELECT key,session_id FROM chat_search_route_source WHERE typeof(session_id)='text';
  CREATE VIEW chat_search_allowed AS SELECT sessions.id FROM sessions JOIN agents ON agents.id=sessions.agent_id
    WHERE agents.archived_at IS NULL AND NOT ${linkedSessionSql} AND NOT EXISTS
      (SELECT 1 FROM runs WHERE session_id=sessions.id AND CASE WHEN json_valid(config_snapshot_json)
        THEN json_type(config_snapshot_json)<>'object' OR json_type(config_snapshot_json,'$.teamRouting') IS NOT NULL
        ELSE 1 END) AND NOT EXISTS
      (SELECT 1 FROM settings WHERE key GLOB 'teams.session-binding:*' AND ${boundId('value_json','$')}=sessions.id) AND NOT EXISTS
      (SELECT 1 FROM settings WHERE key GLOB 'teams.private-task-meta:*' AND ${boundId('value_json','$.sessionId')}=sessions.id);
  CREATE TABLE chat_search_visible(session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE);
  INSERT INTO chat_search_visible SELECT id FROM chat_search_allowed;
`

const changed = (arr: string[]) => arr.map(col => `OLD.${col} IS NOT NEW.${col}`).join(' OR ')
const select = (expr: string) => `SELECT ${expr}`

function membership(ids: string) {
  return `DELETE FROM chat_search_visible WHERE session_id IN (${ids})
      AND NOT EXISTS(SELECT 1 FROM chat_search_allowed v WHERE v.id=session_id);
    INSERT INTO chat_search_visible SELECT id FROM chat_search_allowed
      WHERE id IN (${ids}) AND NOT EXISTS(SELECT 1 FROM chat_search_visible WHERE session_id=id);`
}

function track(table: string, fields: string[], affected: (ref: string) => string) {
  return `CREATE TRIGGER chat_visibility_${table}_add AFTER INSERT ON ${table}
      BEGIN ${membership(affected('NEW'))} END;
    CREATE TRIGGER chat_visibility_${table}_del AFTER DELETE ON ${table}
      BEGIN ${membership(affected('OLD'))} END;
    CREATE TRIGGER chat_visibility_${table}_edit AFTER UPDATE OF ${fields.join(',')} ON ${table}
      WHEN ${changed(fields)}
      BEGIN ${membership(`${affected('OLD')} UNION ${affected('NEW')}`)} END;`
}

const runSession = (r: string) => `SELECT session_id FROM runs WHERE id=${r}.daemon_run_id`
const both = (r: string) => `${select(`${r}.session_id`)} UNION ${runSession(r)}`
const routing = (r: string) => `${r}.key GLOB 'teams.child-session:*' OR ${r}.key GLOB 'teams.session-binding:*' OR ${r}.key GLOB 'teams.private-task-meta:*'`
// REPLACE can delete the previous binding without firing a DELETE trigger when recursive
// triggers are off. Remember just the old key/ID, not its serialized routing or metadata.
function syncRoutes(keys: string) {
  return `${membership(`SELECT session_id FROM chat_search_routes WHERE key IN (${keys})
      UNION SELECT session_id FROM chat_search_route_source WHERE key IN (${keys})`)}
    DELETE FROM chat_search_routes WHERE key IN (${keys});
    INSERT INTO chat_search_routes SELECT key,session_id FROM chat_search_route_source
      WHERE key IN (${keys}) AND typeof(session_id)='text';`
}

export const searchVisibilityTriggers = `
  CREATE INDEX idx_chat_search_docs_chat ON chat_search_docs(kind,chat_id);
  CREATE TRIGGER chat_visible_gained AFTER INSERT ON chat_search_visible BEGIN
    INSERT INTO chat_search_docs(kind,message_id,chat_id,reply_index,body,sort_time)
      SELECT * FROM chat_search_personal WHERE chat_id=NEW.session_id AND body IS NOT NULL AND body<>''; END;
  CREATE TRIGGER chat_visible_lost AFTER DELETE ON chat_search_visible BEGIN
    DELETE FROM chat_search_docs WHERE kind='personal' AND chat_id=OLD.session_id; END;
  ${track('sessions',['id','title','agent_id'],r => select(`${r}.id`))}
  CREATE TRIGGER chat_visibility_settings_add AFTER INSERT ON settings WHEN ${routing('NEW')}
    BEGIN ${syncRoutes('NEW.key')} END;
  CREATE TRIGGER chat_visibility_settings_del AFTER DELETE ON settings WHEN ${routing('OLD')}
    BEGIN ${syncRoutes('OLD.key')} END;
  CREATE TRIGGER chat_visibility_settings_edit AFTER UPDATE OF key,value_json ON settings
    WHEN (${routing('OLD')} OR ${routing('NEW')}) AND (OLD.key IS NOT NEW.key OR OLD.value_json IS NOT NEW.value_json)
    BEGIN ${syncRoutes('OLD.key,NEW.key')} END;
  ${track('team_execution_links',['session_id','daemon_run_id'],both)}
  ${track('scheduler_execution_links',['session_id','daemon_run_id'],both)}
  ${track('scheduler_approval_links',['daemon_run_id'],runSession)}
  ${track('scheduler_tasks',['daemon_run_id'],runSession)}
  ${track('runs',['session_id','config_snapshot_json'],r => select(`${r}.session_id`))}
  ${track('team_runs',['id'],r => `SELECT id FROM sessions WHERE title='team:'||${r}.id||':'||agent_id`)}
  ${track('scheduler_routines',['id'],r => `SELECT id FROM sessions WHERE title='routine:'||${r}.id||':'||agent_id`)}
  CREATE TRIGGER chat_visibility_agent_edit AFTER UPDATE OF archived_at ON agents WHEN OLD.archived_at IS NOT NEW.archived_at
    BEGIN ${membership('SELECT id FROM sessions WHERE agent_id=NEW.id')} END;`
