import { searchVisibilitySchema, searchVisibilityTriggers } from './chat-search-visibility.ts'
import type { DatabaseSync } from 'node:sqlite'

// Index only fields displayed by a conversation, never the serialized provider metadata.
// Views are shared by the initial backfill and every subsequent source mutation.
const messageText = "CASE WHEN json_valid(m.content_json) THEN CASE WHEN json_type(m.content_json,'$.text')='text' THEN json_extract(m.content_json,'$.text') END END"
// The renderer omits attached terminal context from a chat bubble. Do not index that payload.
const marker = "char(10)||char(10)||'[Ghost Terminal · '"
const visibleMessage = `CASE WHEN instr(${messageText},${marker})>0 THEN substr(${messageText},1,instr(${messageText},${marker})-1) ELSE ${messageText} END`
const cleanReplies = "CASE WHEN json_valid(t.replies_json) THEN CASE WHEN json_type(t.replies_json)='array' THEN t.replies_json END END"
// Existing timestamps are UTC ISO strings; unparseable legacy dates rank oldest, not "now".
const time = (col:string) => `CASE WHEN ${col} GLOB '[0-9][0-9][0-9][0-9]-*' THEN COALESCE(unixepoch(${col},'subsec'),0) ELSE 0 END`
const views = `
  ${searchVisibilitySchema}
  CREATE VIEW chat_search_personal AS
    SELECT 'personal' kind, m.id message_id, m.session_id chat_id, -1 reply_index, ${visibleMessage} body, ${time('m.created_at')} sort_time
    FROM messages m JOIN chat_search_visible v ON v.session_id=m.session_id
    WHERE m.role IN ('user','assistant');
  CREATE VIEW chat_search_group AS
    SELECT 'group' kind, t.id message_id, t.team_id chat_id, -1 reply_index, t.prompt body, ${time('t.created_at')} sort_time
    FROM team_discussion_turns t JOIN teams g ON g.id=t.team_id WHERE g.owner_id='local-user'
    UNION ALL
    SELECT 'group', t.id, t.team_id, r.key,
      CASE WHEN r.type='object' THEN CASE WHEN json_type(r.value,'$.text')='text' THEN json_extract(r.value,'$.text') END END, ${time('t.created_at')}
    FROM team_discussion_turns t JOIN teams g ON g.id=t.team_id, json_each(${cleanReplies}) r
    WHERE g.owner_id='local-user';
  CREATE VIEW chat_search_run AS
    SELECT 'run' kind, m.id message_id,m.team_id chat_id,-1 reply_index,m.content body, ${time('m.created_at')} sort_time
    FROM team_messages m
    JOIN teams g ON g.id=m.team_id AND g.owner_id=m.owner_id
    JOIN team_runs r ON r.id=m.team_run_id AND r.team_id=g.id AND r.owner_id=g.owner_id
    JOIN team_tasks k ON k.id=m.originating_task_id AND k.team_run_id=r.id AND k.team_id=r.team_id AND k.owner_id=r.owner_id
    WHERE g.owner_id='local-user' AND r.idempotency_key NOT GLOB 'private-task:*' AND COALESCE(k.plan_key,'')<>'delegated_task' AND m.visibility IN ('team','user_and_cos');`

function syncSource(table: string, kind: 'personal' | 'group' | 'run') {
  const fields = kind === 'personal' ? 'id,session_id,role,content_json,created_at' : kind === 'group' ? 'id,team_id,prompt,replies_json,created_at'
    : 'id,team_id,team_run_id,owner_id,originating_task_id,visibility,content,created_at'
  const copy = `INSERT INTO chat_search_docs(kind,message_id,chat_id,reply_index,body,sort_time)
    SELECT kind,message_id,chat_id,reply_index,body,sort_time FROM chat_search_${kind}
    WHERE message_id=NEW.id AND body IS NOT NULL AND body<>'';`
  const remove = `DELETE FROM chat_search_docs WHERE kind='${kind}' AND message_id=OLD.id;`
  return `CREATE TRIGGER chat_search_${kind}_add AFTER INSERT ON ${table} BEGIN ${copy} END;
    CREATE TRIGGER chat_search_${kind}_change AFTER UPDATE OF ${fields} ON ${table} BEGIN ${remove} ${copy} END;
    CREATE TRIGGER chat_search_${kind}_remove AFTER DELETE ON ${table} BEGIN ${remove} END;
    INSERT INTO chat_search_docs(kind,message_id,chat_id,reply_index,body,sort_time)
      SELECT kind,message_id,chat_id,reply_index,body,sort_time FROM chat_search_${kind} WHERE body IS NOT NULL AND body<>'';`
}

// A source changing owner/run is a visibility change even when the message text was untouched.
function refresh(kind: 'group' | 'run', which: string) {
  return `DELETE FROM chat_search_docs WHERE kind='${kind}' AND ${which};
    INSERT INTO chat_search_docs(kind,message_id,chat_id,reply_index,body,sort_time)
      SELECT * FROM chat_search_${kind} WHERE ${which} AND body IS NOT NULL AND body<>'';`
}
const inRun = (ref: string) => `message_id IN (SELECT id FROM team_messages WHERE team_run_id=${ref}.id)`
const ofTask = 'message_id IN (SELECT id FROM team_messages WHERE originating_task_id=NEW.id)'
const groupVisibility = `
  CREATE TRIGGER chat_group_owner AFTER UPDATE OF owner_id ON teams WHEN OLD.owner_id IS NOT NEW.owner_id
    BEGIN ${refresh('group','chat_id=NEW.id')} ${refresh('run','chat_id=NEW.id')} END;
  CREATE TRIGGER chat_run_added AFTER INSERT ON team_runs BEGIN ${refresh('run',inRun('NEW'))} END;
  CREATE TRIGGER chat_run_removed AFTER DELETE ON team_runs BEGIN ${refresh('run',inRun('OLD'))} END;
  CREATE TRIGGER chat_run_visibility AFTER UPDATE OF team_id,owner_id,idempotency_key ON team_runs
    WHEN OLD.team_id IS NOT NEW.team_id OR OLD.owner_id IS NOT NEW.owner_id OR OLD.idempotency_key IS NOT NEW.idempotency_key
    BEGIN ${refresh('run',inRun('NEW'))} END;
  CREATE TRIGGER chat_task_visibility AFTER UPDATE OF owner_id,team_id,team_run_id,plan_key ON team_tasks
    WHEN OLD.owner_id IS NOT NEW.owner_id OR OLD.team_id IS NOT NEW.team_id OR OLD.team_run_id IS NOT NEW.team_run_id OR OLD.plan_key IS NOT NEW.plan_key
    BEGIN ${refresh('run',ofTask)} END;`

export const chatSearchSchema = `
  CREATE TABLE chat_search_docs (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, message_id TEXT NOT NULL,
    chat_id TEXT NOT NULL, reply_index INTEGER NOT NULL, body TEXT NOT NULL, sort_time REAL NOT NULL,
    UNIQUE(kind,message_id,reply_index)
  );
  CREATE INDEX idx_chat_search_recent ON chat_search_docs(sort_time DESC,kind DESC,message_id DESC,reply_index DESC);
  ${views}
  ${syncSource('messages','personal')}
  ${syncSource('team_discussion_turns','group')}
  ${syncSource('team_messages','run')}
  ${searchVisibilityTriggers}
  ${groupVisibility}
`

const d = (col: string) => `replace(replace(${col},'đ','d'),'Đ','D')`

/** Only missing FTS5 is recoverable. Disk errors or incomplete trigger installs must roll back. */
export function installChatSearchFts(sqlite: DatabaseSync): void {
  try {
    sqlite.exec(`CREATE VIRTUAL TABLE chat_search_fts USING fts5(
      body, content='chat_search_docs', content_rowid='id', tokenize='unicode61 remove_diacritics 2', prefix='2 3 4')`)
  } catch (e) {
    if (e instanceof Error && /no such module: fts5/i.test(e.message)) return
    throw e
  }
  // External content avoids another full copy; deletes use exactly the same tokenization as inserts.
  sqlite.exec(`CREATE TRIGGER chat_search_fts_add AFTER INSERT ON chat_search_docs BEGIN
      INSERT INTO chat_search_fts(rowid,body) VALUES(NEW.id,${d('NEW.body')}); END;
    CREATE TRIGGER chat_search_fts_remove AFTER DELETE ON chat_search_docs BEGIN
      INSERT INTO chat_search_fts(chat_search_fts,rowid,body) VALUES('delete',OLD.id,${d('OLD.body')}); END;
    INSERT INTO chat_search_fts(rowid,body) SELECT id,${d('body')} FROM chat_search_docs;`)
}

/** A profile may travel between SQLite builds. A missing module must not make ordinary chat writes fail. */
export function reconcileChatSearchFts(sqlite: DatabaseSync): void {
  const exists = sqlite.prepare("SELECT 1 FROM sqlite_schema WHERE name='chat_search_fts' AND type='table'").get()
  const synced = sqlite.prepare("SELECT 1 FROM sqlite_schema WHERE name='chat_search_fts_add' AND type='trigger'").get()
  if (exists) {
    try {
      sqlite.prepare('SELECT rowid FROM chat_search_fts LIMIT 0').get()
      if (synced) return
    } catch (e) {
      if (!(e instanceof Error) || !/no such module: fts5/i.test(e.message)) throw e
      if (synced) sqlite.exec('BEGIN IMMEDIATE; DROP TRIGGER chat_search_fts_add; DROP TRIGGER chat_search_fts_remove; COMMIT;')
      return
    }
  }
  sqlite.exec('BEGIN IMMEDIATE')
  try {
    // Source rows may have changed while FTS was unavailable. Recreate only the derived index.
    if (exists) sqlite.exec('DROP TABLE chat_search_fts')
    installChatSearchFts(sqlite)
    sqlite.exec('COMMIT')
  } catch (e) {
    sqlite.exec('ROLLBACK')
    throw e
  }
}
