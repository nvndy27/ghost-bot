import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { MIGRATIONS, runMigrations } from '../apps/daemon/src/db/migrations.ts'
import { searchChatMessages } from '../apps/daemon/src/sessions/chat-search.ts'

function previous() {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT)')
  for (const m of MIGRATIONS.filter((m) => m.version <= 17)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(m.version, m.name, 'now')
  }
  db.exec(`INSERT INTO agents (id,name,description,instructions,avatar_json,runtime_id,model_id,effort,workspace_path,permission_mode,created_at,updated_at)
    VALUES ('bot','Bot','','','{}','mock','mock','low','.','read-only','now','now');
    INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,archived_at) VALUES
    ('chat','bot','local','mock','archived chat','now','now'), ('private','bot','local','mock','hidden','now',NULL);
    INSERT INTO settings VALUES ('teams.child-session:private','"task"','now');
    INSERT INTO teams(id,name) VALUES ('local','Group');
    INSERT INTO teams(id,name,owner_id) VALUES ('other','Foreign','other');
    PRAGMA foreign_keys=ON;`)
  return db
}

function message(db: DatabaseSync, id: string, text: string, session = 'chat') {
  db.prepare('INSERT INTO messages(id,session_id,role,content_json,created_at,seq_order) VALUES (?,?,?, ?,?,?)')
    .run(id, session, 'user', JSON.stringify({ text, meta: { hidden: 'needlemetadata' } }), 'now', 12)
}
const search = (db: DatabaseSync, query: string) => searchChatMessages(db, { query, projectId: null })
for (const mode of ['fts', 'fallback']) {
  test(`#261 ${mode}: sources, scopes, edits/deletes and folded literals`, async () => {
    const db = previous()
    try {
      message(db, 'historical', 'Cách sửa lỗi ĐĂNG NHẬP.')
      message(db, 'secret', 'needleprivate', 'private')
      message(db, 'terminal', 'hi\n\n[Ghost Terminal · tty] needleterminal')
      db.exec("INSERT INTO messages (id,session_id,role,content_json,created_at) VALUES ('bad','chat','user','{bad','now')")
      db.exec(`INSERT INTO team_discussion_turns(id,team_id,operation_id,prompt,replies_json,created_at,discussion_id) VALUES
        ('turn','local','x','Câu hỏi','[{"text":"Đăng nhập nhóm","routing":{"token":"needlemetadata"}}]','now',NULL),
        ('foreign','other','y','needleforeign','[]','now',NULL)`)
      if (mode === 'fts') runMigrations(db)
      else db.exec(MIGRATIONS.find((m) => m.version === 18)!.sql) // actual indexless query path
      assert.equal((await search(db, 'sua loi'))[0]?.messageId, 'historical')
      assert.deepEqual((await search(db, 'dang nhap')).map((h) => h.messageId).sort(), ['historical','turn'])
      const group = (await search(db, 'nhom'))[0]!
      assert.equal(group.kind, 'group')
      assert.equal(group.discussionId, null)
      assert.equal(group.replyIndex, 0)
      for (const term of ['needleprivate','needlemetadata','needleterminal','needleforeign','"','*','-']) assert.deepEqual(await search(db, term), [])
      db.exec("INSERT INTO workspace_projects VALUES ('p','P','/p','1','1','1','1','1','1'); UPDATE teams SET project_id='p' WHERE id='local'")
      assert.deepEqual(await searchChatMessages(db, { query: 'nhom', projectId: null }), [])
      assert.equal((await searchChatMessages(db, { query: 'nhom' }))[0]?.messageId, 'turn')
      assert.equal((await searchChatMessages(db, { query: 'nhom', projectId: 'p' }))[0]?.messageId, 'turn')
      assert.deepEqual(await searchChatMessages(db, { query: 'sua', projectId: 'different' }), [])
      db.prepare('UPDATE messages SET content_json=? WHERE id=?').run('{"text":"thay đổi"}', 'historical')
      assert.equal((await search(db, 'sua loi')).length, 0)
      assert.equal((await search(db, 'thay doi')).length, 1)
      db.prepare("INSERT INTO settings VALUES ('teams.child-session:chat',?, 'now')").run('"reclassified"')
      assert.deepEqual(await search(db, 'thay doi'), [])
      db.exec("DELETE FROM settings WHERE key='teams.child-session:chat'")
      db.exec("DELETE FROM sessions WHERE id='chat'; DELETE FROM teams WHERE id='local'")
      assert.deepEqual(await search(db, 'thay doi'), [])
      assert.deepEqual(await search(db, 'nhom'), [])
    } finally { db.close() }
  })
}

test('#261 FTS: 50,000 historical messages remain searchable with bounded results', async (t) => {
  const db = previous()
  try {
    db.exec(`WITH RECURSIVE n(v) AS (VALUES(1) UNION ALL SELECT v+1 FROM n WHERE v<50000)
    INSERT INTO messages(id,session_id,role,content_json,created_at)
    SELECT 'm'||v,'chat','assistant',json_object('text','Viết tin số '||v),'now' FROM n`)
    runMigrations(db)
    const start = performance.now()
    for (const term of ['so','viet','49999','notpresent','tin']) {
      const hits = await search(db, term)
      assert.ok(hits.length <= 40)
      if (term === '49999') assert.equal(hits[0]?.messageId, 'm49999')
      if (term === 'notpresent') assert.equal(hits.length, 0)
    }
    t.diagnostic(`5 searches in ${Math.round(performance.now() - start)}ms (in-memory SQLite; 50k messages)`)
  } finally { db.close() }
})

test('#261 fallback can cancel between pages and rebuild from canonical text when FTS returns', async () => {
  const db = previous()
  try {
    const m = MIGRATIONS.find((step) => step.version === 18)!
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run(18, m.name, 'now')
    db.exec(`WITH RECURSIVE n(v) AS (VALUES(1) UNION ALL SELECT v+1 FROM n WHERE v<500)
      INSERT INTO messages(id,session_id,role,content_json,created_at)
      SELECT 'm'||v,'chat','user',json_object('text','Viết '||v),'now' FROM n`)
    const controller = new AbortController()
    const reading = searchChatMessages(db, { query: 'absent' }, controller.signal)
    controller.abort()
    await assert.rejects(reading, { name: 'AbortError' })
    assert.equal(runMigrations(db), 0)
    assert.ok(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='chat_search_fts_add'").get())
    assert.equal((await search(db, 'viet 499'))[0]?.messageId, 'm499')
  } finally { db.close() }
})
