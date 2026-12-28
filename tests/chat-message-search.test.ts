import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MIGRATIONS, runMigrations } from '../apps/daemon/src/db/migrations.ts'
import { searchChatMessages } from '../apps/daemon/src/sessions/chat-search.ts'

function previous(db = new DatabaseSync(':memory:')) {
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
      message(db, 'long', 'Rà lỗi ở trang đăng ký. '.repeat(40) + 'Sửa xong lỗi đăng nhập Google.')
      assert.match((await search(db, 'loi dang nhap google'))[0]!.excerpt, /lỗi đăng nhập Google/, 'the words together, not the first of them')
      assert.match((await search(db, 'google sua'))[0]!.excerpt, /Sửa xong|Google/)
      assert.match((await search(db, 'nhap google'))[0]!.excerpt, /^…(đăng |lỗi )?/, 'starts at a word')
      assert.doesNotMatch((await search(db, 'nhap google'))[0]!.excerpt, /^…?(ỗi|ng|ăng) /)
      db.exec("DELETE FROM messages WHERE id='long'")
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
    assert.equal(runMigrations(db), MIGRATIONS.filter((step) => step.version > 18).length)
    assert.ok(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='chat_search_fts_add'").get())
    assert.equal((await search(db, 'viet 499'))[0]?.messageId, 'm499')
  } finally { db.close() }
})

function runFixture(db: DatabaseSync) {
  db.exec(`INSERT INTO team_runs(id,team_id,owner_id,lead_bot_id,root_task_id,conversation_id,idempotency_key,goal,goal_hash,status,bounds_json,created_at,updated_at)
    VALUES ('r','local','local-user','bot','t','c','visible','goal','h','completed','{}','now','now');
    INSERT INTO team_tasks(id,team_id,team_run_id,owner_id,root_task_id,depth,assigned_bot_id,idempotency_key,prompt,prompt_hash,status,attempt,max_attempts,token_budget,duration_budget_ms,created_at,updated_at)
    VALUES ('t','local','r','local-user','t',0,'bot','task','prompt','h','completed',1,1,20,100,'now','now');
    INSERT INTO team_messages(id,team_id,team_run_id,owner_id,author_bot_id,originating_task_id,seq,content,created_at)
    VALUES ('runmsg','local','r','local-user','bot','t',1,'groupnotice','now');`)
}
test('#261 visibility transitions scrub indexed text and restore current sources, not stale copies', async () => {
  const db = previous()
  try {
    runFixture(db)
    message(db, 'm', 'oldneedle')
    db.exec("INSERT INTO team_discussion_turns(id,team_id,operation_id,prompt,replies_json,created_at) VALUES ('g','other','g','groupquestion','[]','now')")
    runMigrations(db)
    const indexed = (word: string) => db.prepare('SELECT COUNT(*) n FROM chat_search_fts WHERE chat_search_fts MATCH ?').get(word)?.n
    const docs = (id: string) => db.prepare('SELECT body FROM chat_search_docs WHERE message_id=?').all(id).map(x => x.body)
    db.exec("INSERT INTO settings VALUES ('teams.child-session:chat','null','now')")
    assert.deepEqual(docs('m'), [])
    assert.equal(indexed('oldneedle'), 0)
    db.exec(`UPDATE messages SET content_json='{"text":"newneedle"}' WHERE id='m'; DELETE FROM settings WHERE key='teams.child-session:chat'`)
    assert.deepEqual(docs('m'), ['newneedle'])
    assert.equal(indexed('newneedle'), 1)
    db.exec(`INSERT INTO settings VALUES ('teams.session-binding:hash','  "chat"','now')`)
    assert.deepEqual(docs('m'), [])
    db.exec("DELETE FROM settings WHERE key='teams.session-binding:hash'; UPDATE sessions SET title='team:r:bot' WHERE id='chat'")
    assert.equal(indexed('newneedle'), 0)
    db.exec("UPDATE sessions SET title='restored' WHERE id='chat'")
    assert.equal(indexed('newneedle'), 1)
    // Direct and indirect run links both hide a chat, even if its child-session setting is missing.
    db.exec(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,started_at,created_at)
      VALUES ('dr','chat','bot','dr','mock','mock','low','read-only','{}','completed','now','now');
      INSERT INTO team_execution_links(id,team_run_id,team_task_id,agent_id,session_id,daemon_run_id,runtime_id,account_id,attempt,role,created_at)
      VALUES ('link','r','t','bot','private','dr','mock','local',1,'worker','now')`)
    assert.equal(indexed('newneedle'), 0)
    db.exec("UPDATE runs SET session_id='private' WHERE id='dr'")
    assert.equal(indexed('newneedle'), 1)
    db.exec("UPDATE team_execution_links SET session_id='chat' WHERE id='link'")
    assert.equal(indexed('newneedle'), 0)
    db.exec("DELETE FROM team_execution_links WHERE id='link'")
    assert.equal(indexed('newneedle'), 1)
    db.exec("UPDATE agents SET archived_at='now' WHERE id='bot'")
    assert.deepEqual(docs('m'), [])
    db.exec("UPDATE agents SET archived_at=NULL WHERE id='bot'")
    assert.deepEqual(docs('m'), ['newneedle'])
    db.exec("UPDATE teams SET owner_id='local-user' WHERE id='other'")
    assert.equal(indexed('groupquestion'), 1)
    db.exec("UPDATE teams SET owner_id='other' WHERE id='other'")
    assert.equal(indexed('groupquestion'), 0)
    db.exec(`INSERT INTO settings VALUES ('teams.private-task-meta:r','{"sessionId":"chat"}','now')`)
    assert.equal(indexed('newneedle'), 0)
    db.exec("DELETE FROM settings WHERE key='teams.private-task-meta:r'")
    assert.equal(indexed('newneedle'), 1)
    const [hit] = await search(db, 'groupnotice')
    assert.equal(hit?.kind, 'group-run')
    assert.equal(hit?.teamRunId, 'r')
    db.exec("UPDATE team_runs SET idempotency_key='private-task:op' WHERE id='r'")
    assert.equal(indexed('groupnotice'), 0)
    db.exec("UPDATE team_messages SET content='latestnotice' WHERE id='runmsg'; UPDATE team_runs SET idempotency_key='visible' WHERE id='r'")
    assert.equal(indexed('latestnotice'), 1)
    db.exec("UPDATE team_tasks SET plan_key='delegated_task' WHERE id='t'")
    assert.equal(indexed('latestnotice'), 0)
    db.exec("UPDATE team_tasks SET plan_key=NULL WHERE id='t'")
    assert.equal(indexed('latestnotice'), 1)
    db.exec("UPDATE team_messages SET visibility='direct' WHERE id='runmsg'")
    assert.equal(indexed('latestnotice'), 0)
  } finally { db.close() }
})

test('#261 no fallback hit survives a reclassification, edit or deletion while yielding', async () => {
  for (const mutation of ["INSERT INTO settings VALUES('teams.child-session:chat','null','now')",
    "UPDATE messages SET content_json='{}' WHERE id='target'", "DELETE FROM messages WHERE id='target'"]) {
    const db = previous()
    try {
      db.exec(MIGRATIONS.find((m) => m.version === 18)!.sql)
      for (let i=0; i<150; i++) message(db, 'pad'+i, 'irrelevant')
      message(db,'target','racehit')
      const pending = search(db, 'racehit') // first page read; scanning for more hits now yields
      db.exec(mutation)
      assert.deepEqual(await pending, [])
    } finally { db.close() }
  }
})

test('#261 fallback uses indexed chronological keyset seeks, not per-page sorts, on sparse history', async (t) => {
  let query = ''
  const db = previous(new class extends DatabaseSync {
    override prepare(sql: string) {
      if (sql.includes('/*chat-search-page*/')) query = sql
      return super.prepare(sql)
    }
  }(':memory:'))
  try {
    db.exec(MIGRATIONS.find((step) => step.version === 18)!.sql)
    db.exec(`WITH RECURSIVE n(v) AS (VALUES(1) UNION ALL SELECT v+1 FROM n WHERE v<50000)
      INSERT INTO messages(id,session_id,role,content_json,created_at)
      SELECT printf('m%05d',v),'chat','user',json_object('text',CASE v WHEN 44445 THEN 'rareword' ELSE 'other' END),'now' FROM n`)
    const start = performance.now()
    assert.equal((await searchChatMessages(db, { query: 'rareword', limit: 1 }))[0]?.messageId, 'm44445')
    t.diagnostic(`fallback: rare hit 5,556 rows deep in ${Math.round(performance.now()-start)}ms on 50k in-memory rows`)
    const plan = db.prepare('EXPLAIN QUERY PLAN ' + query).all(Number.MAX_SAFE_INTEGER,'','',0).map(row => String(row.detail)).join('\n')
    assert.match(plan, /SEARCH d USING INDEX idx_chat_search_recent/)
    assert.doesNotMatch(plan, /USE TEMP B-TREE FOR ORDER BY/)
  } finally { db.close() }
})

test('#261 snapshots and replacing a route scrub both affected sessions without recursive triggers', async () => {
  const db = previous()
  try {
    db.exec("PRAGMA recursive_triggers=OFF; DELETE FROM settings WHERE key='teams.child-session:private'")
    message(db,'left','leftword')
    message(db,'right','rightword','private')
    runMigrations(db)
    const count = (word: string) => db.prepare("SELECT COUNT(*) n FROM chat_search_fts WHERE chat_search_fts MATCH ?").get(word)?.n
    db.exec(`INSERT INTO settings VALUES ('teams.session-binding:k','"chat"','now');
      INSERT OR REPLACE INTO settings VALUES ('teams.session-binding:k','"private"','later')`)
    assert.equal(count('leftword'),1)
    assert.equal(count('rightword'),0)
    db.exec(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,started_at,created_at)
      VALUES ('orphan','chat','bot','orphan','mock','mock','low','read-only','{"teamRouting":{"teamId":"local"}}','completed','now','now')`)
    for (const snapshot of ['{"teamRouting":{}}','{"teamRouting":null}','{"teamRouting":"malformed"}','[]','{invalid']) {
      db.prepare('UPDATE runs SET config_snapshot_json=? WHERE id=?').run(snapshot,'orphan')
      assert.equal(count('leftword'),0)
      assert.deepEqual(await search(db,'leftword'),[])
    }
    db.exec("UPDATE runs SET config_snapshot_json='{}' WHERE id='orphan'")
    assert.equal(count('leftword'),1)
    db.exec("DELETE FROM runs WHERE id='orphan'; DELETE FROM sessions WHERE id='chat'")
    assert.equal(count('leftword'),0)
    assert.equal(db.prepare("SELECT COUNT(*) n FROM chat_search_visible WHERE session_id='chat'").get()?.n,0)
    assert.equal(db.prepare("SELECT COUNT(*) n FROM chat_search_docs WHERE chat_id='chat'").get()?.n,0)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  } finally { db.close() }
})

test('#261 indexless last page and early limit check for external WAL commits before returning', async () => {
  for (const limit of [1, 20]) {
    const dir = mkdtempSync(join(tmpdir(), 'ghost-search-wal-'))
    const file = join(dir, 'fixture.sqlite')
    let writer: DatabaseSync | undefined
    const db = new class extends DatabaseSync {
      override prepare(sql: string) {
        const statement = super.prepare(sql)
        if (sql.includes('/*chat-search-page*/')) {
          const iterate = statement.iterate.bind(statement)
          Object.defineProperty(statement, 'iterate', { value: function* (...args: SQLInputValue[]) {
            for (const row of iterate(...args)) {
              // SQLite has yielded a stale row in the reader snapshot. Commit a real second writer.
              writer!.exec("DELETE FROM messages WHERE id='target'")
              yield row
            }
          } })
        }
        return statement
      }
    }(file)
    try {
      db.exec('PRAGMA journal_mode=WAL')
      previous(db)
      db.exec(MIGRATIONS.find((step) => step.version === 18)!.sql)
      message(db,'target','racehit')
      writer = new DatabaseSync(file)
      assert.deepEqual(await searchChatMessages(db,{query:'racehit',limit}),[])
    } finally { writer?.close(); db.close(); rmSync(dir, { recursive: true, force: true }) }
  }
})

test('#261 newest results across source kinds precede the limit (not backfill order); ties are stable', async () => {
  for (const index of ['fts','plain']) {
    const db = previous()
    try {
      for (let i=0;i<300;i++) message(db,'legacy'+i,'history')
      message(db,'new','history')
      db.exec(`UPDATE messages SET created_at='2025-01-01T00:00:00.000Z'; UPDATE messages SET created_at='2026-01-01T00:00:00.000Z' WHERE id='new';
        INSERT INTO team_discussion_turns(id,team_id,operation_id,prompt,replies_json,created_at) VALUES ('old','local','old','history','[]','corrupt')`)
      if (index==='fts') runMigrations(db)
      else db.exec(MIGRATIONS.find(m=>m.version===18)!.sql)
      const ask = async () => (await searchChatMessages(db,{query:'history',limit:3})).map(h=>h.messageId)
      const first = await ask()
      assert.equal(first[0],'new')
      db.exec(`UPDATE messages SET content_json='{"text":"history edited"}' WHERE id='legacy1'`)
      assert.deepEqual(await ask(),first)
    } finally { db.close() }
  }
})

test('#261 opening a title hit rechecks search visibility after the result was listed', async () => {
  const {openGhostBotDatabase}=await import('../apps/daemon/src/db/client.ts')
  const {seedInitialBotsIfNeeded}=await import('../apps/daemon/src/db/seed.ts')
  const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
  const {searchChatTitles}=await import('../apps/daemon/src/sessions/chat-search.ts')
  const root=mkdtempSync(join(tmpdir(),'ghost-search-title-open-'))
  const db=await openGhostBotDatabase(root)
  try {
    seedInitialBotsIfNeeded(db)
    const repo=new SessionRepository(db), chat=repo.createSession({agentId:'developer',title:'Visible search fixture'})
    assert.ok(searchChatTitles(db.sqlite,{query:'visible search'}).some(hit=>hit.sessionId===chat.id))
    assert.equal(repo.getSessionMessages(chat.id,{searchVisibleOnly:true}).session.id,chat.id)
    db.sqlite.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES (?,?,?)').run('teams.child-session:'+chat.id,'"private"','now')
    assert.throws(()=>repo.getSessionMessages(chat.id,{searchVisibleOnly:true}),/no longer available/)
  } finally {db.close();rmSync(root,{recursive:true,force:true})}
})

test('#261 group run search context revalidates exact anchor and filters private neighbors before limit',async()=>{
  const {TeamRepository,createBorrowedTeamDatabaseHandle}=await import('../packages/teams/src/repository/team-repository.ts')
  const db=previous()
  try{
    runFixture(db)
    db.exec(`UPDATE team_messages SET seq=100 WHERE id='runmsg';
      INSERT INTO team_tasks(id,team_id,team_run_id,owner_id,root_task_id,depth,assigned_bot_id,idempotency_key,prompt,prompt_hash,status,attempt,max_attempts,token_budget,duration_budget_ms,created_at,updated_at,plan_key)
      VALUES ('delegated','local','r','local-user','t',1,'bot','delegated-key','prompt','h','completed',1,1,20,100,'now','now','delegated_task');
      INSERT INTO team_messages(id,team_id,team_run_id,owner_id,author_bot_id,originating_task_id,seq,content,created_at,visibility)
      VALUES ('public-before','local','r','local-user','bot','t',80,'Before','now','team'),
      ('direct-before','local','r','local-user','bot','t',90,'Hidden direct','now','direct'),
      ('delegated-before','local','r','local-user','bot','delegated',99,'Hidden task','now','team'),
      ('direct-after','local','r','local-user','bot','t',101,'Hidden direct','now','direct'),
      ('public-after','local','r','local-user','bot','t',120,'After','now','user_and_cos');`)
    runMigrations(db)
    const repo=new TeamRepository(createBorrowedTeamDatabaseHandle(db,fn=>{db.exec('BEGIN IMMEDIATE');try{const x=fn();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}}))
    const found=await search(db,'groupnotice')
    assert.equal(found[0]?.messageId,'runmsg')
    const options={teamRunId:'r',searchAnchorMessageId:'runmsg',limit:3}
    assert.deepEqual(repo.listMessages('local','local-user',options).map(m=>m.id),['public-before','runmsg','public-after'])
    for(const id of ['direct-before','delegated-before','not-present'])assert.throws(()=>repo.listMessages('local','local-user',{...options,searchAnchorMessageId:id}),/no longer available/)
    assert.throws(()=>repo.listMessages('other','local-user',options))
    db.exec("UPDATE team_messages SET visibility='direct' WHERE id='runmsg'")
    assert.throws(()=>repo.listMessages('local','local-user',options),/no longer available/)
    db.exec("UPDATE team_messages SET visibility='team' WHERE id='runmsg'; UPDATE team_tasks SET plan_key='delegated_task' WHERE id='t'")
    assert.throws(()=>repo.listMessages('local','local-user',options),/no longer available/)
  }finally{db.close()}
})
