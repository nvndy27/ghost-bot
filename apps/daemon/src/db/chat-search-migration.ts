import type { DatabaseSync } from 'node:sqlite'

// Index only fields displayed by a conversation, never the serialized provider metadata.
// Views are shared by the initial backfill and every subsequent source mutation.
export const personalSearchScope = `NOT EXISTS
  (SELECT 1 FROM settings WHERE key='teams.child-session:' || s.id)
  AND NOT EXISTS (SELECT 1 FROM team_execution_links WHERE session_id=s.id)`

const messageText = "CASE WHEN json_valid(m.content_json) THEN CASE WHEN json_type(m.content_json,'$.text')='text' THEN json_extract(m.content_json,'$.text') END END"
// The renderer omits attached terminal context from a chat bubble. Do not index that payload.
const marker = "char(10)||char(10)||'[Ghost Terminal · '"
const visibleMessage = `CASE WHEN instr(${messageText},${marker})>0 THEN substr(${messageText},1,instr(${messageText},${marker})-1) ELSE ${messageText} END`
const cleanReplies = "CASE WHEN json_valid(t.replies_json) THEN CASE WHEN json_type(t.replies_json)='array' THEN t.replies_json END END"
const views = `
  CREATE INDEX idx_chat_search_team_execution ON team_execution_links(session_id);
  CREATE VIEW chat_search_personal AS
    SELECT 'personal' kind, m.id message_id, m.session_id chat_id, -1 reply_index, ${visibleMessage} body
    FROM messages m JOIN sessions s ON s.id=m.session_id
    WHERE m.role IN ('user','assistant') AND ${personalSearchScope};
  CREATE VIEW chat_search_group AS
    SELECT 'group' kind, t.id message_id, t.team_id chat_id, -1 reply_index, t.prompt body
    FROM team_discussion_turns t JOIN teams g ON g.id=t.team_id WHERE g.owner_id='local-user'
    UNION ALL
    SELECT 'group', t.id, t.team_id, r.key,
      CASE WHEN r.type='object' THEN CASE WHEN json_type(r.value,'$.text')='text' THEN json_extract(r.value,'$.text') END END
    FROM team_discussion_turns t JOIN teams g ON g.id=t.team_id, json_each(${cleanReplies}) r
    WHERE g.owner_id='local-user';`

function syncSource(table: string, kind: 'personal' | 'group') {
  const fields = kind === 'personal' ? 'id,session_id,role,content_json' : 'id,team_id,prompt,replies_json'
  const copy = `INSERT INTO chat_search_docs(kind,message_id,chat_id,reply_index,body)
    SELECT kind,message_id,chat_id,reply_index,body FROM chat_search_${kind}
    WHERE message_id=NEW.id AND body IS NOT NULL AND body<>'';`
  const remove = `DELETE FROM chat_search_docs WHERE kind='${kind}' AND message_id=OLD.id;`
  return `CREATE TRIGGER chat_search_${kind}_add AFTER INSERT ON ${table} BEGIN ${copy} END;
    CREATE TRIGGER chat_search_${kind}_change AFTER UPDATE OF ${fields} ON ${table} BEGIN ${remove} ${copy} END;
    CREATE TRIGGER chat_search_${kind}_remove AFTER DELETE ON ${table} BEGIN ${remove} END;
    INSERT INTO chat_search_docs(kind,message_id,chat_id,reply_index,body)
      SELECT kind,message_id,chat_id,reply_index,body FROM chat_search_${kind} WHERE body IS NOT NULL AND body<>'';`
}

export const chatSearchSchema = `
  CREATE TABLE chat_search_docs (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, message_id TEXT NOT NULL,
    chat_id TEXT NOT NULL, reply_index INTEGER NOT NULL, body TEXT NOT NULL,
    UNIQUE(kind,message_id,reply_index)
  );
  ${views}
  ${syncSource('messages','personal')}
  ${syncSource('team_discussion_turns','group')}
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
