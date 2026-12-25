import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { privateTaskSessionIdentity } from '../apps/daemon/src/teams/private-task-identity.ts'
import { getDailySummary, dismissDailySummary, localSummaryWindow } from '../apps/daemon/src/sessions/daily-summary.ts'

test('previous local calendar day spans spring/fall clock changes and crosses the international date line', () => {
  const saved = process.env.TZ
  try {
    process.env.TZ = 'America/New_York'
    assert.deepEqual(localSummaryWindow(new Date('2026-03-09T04:00:00Z')), {
      day: '2026-03-08', displayDay: '2026-03-09', start: '2026-03-08T05:00:00.000Z', end: '2026-03-09T04:00:00.000Z',
    })
    const fall = localSummaryWindow(new Date('2026-11-02T05:00:00Z'))
    assert.equal(Date.parse(fall.end) - Date.parse(fall.start), 25 * 3600_000)
    process.env.TZ = 'Asia/Ho_Chi_Minh'
    assert.equal(localSummaryWindow(new Date('2026-12-31T17:00:00Z')).day, '2026-12-31')
    process.env.TZ = 'America/Los_Angeles'
    assert.equal(localSummaryWindow(new Date('2026-12-31T17:00:00Z')).day, '2026-12-30')
  } finally { if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved }
})

test('offline summary uses exact chat scope, successful dated writes and live approvals; old dismissals cannot hide today', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-daily-'))
  const db = await openGhostBotDatabase(dir)
  const originalFetch = globalThis.fetch
  let networkCalls = 0
  globalThis.fetch = () => { networkCalls++; throw new Error('summary must not call a model or network') }
  try {
    seedInitialBotsIfNeeded(db)
    const now = new Date(2026, 5, 17, 12), { start, end, displayDay } = localSummaryWindow(now)
    const old = new Date(Date.parse(start) - 1).toISOString(), live = new Date(now.valueOf() + 60000).toISOString()
    assert.equal(getDailySummary(db, now), null)
    const sql = db.sqlite
    const addSession = (id: string) => sql.prepare(`INSERT INTO sessions
      (id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES (?,'developer','local','mock-offline',?,?,?)`).run(id, id, old, old)
    const addRun = (id: string, ts: string) => sql.prepare(`INSERT INTO runs
      (id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,started_at,created_at)
      VALUES (?,?,'developer',?,'mock-offline','mock','low','read-only','{"workspacePath":"/work/project"}','running',?,?)`).run(id, id, id, ts, ts)
    for (const [id, ts] of [['personal',old],['child',start],['today',end],['lost-child-marker',start],['scheduled',start],['opaque-routine',start],['unfinished-group',start],['corrupt',start]]) { addSession(id); addRun(id,ts) }
    sql.prepare("INSERT INTO settings VALUES ('teams.child-session:child','{}',?)").run(old)
    sql.prepare(`UPDATE runs SET config_snapshot_json='{"teamRouting":{"teamId":"foreign"}}' WHERE id='lost-child-marker'`).run()
    sql.prepare(`INSERT INTO messages(id,session_id,role,content_json,seq_order,status,created_at,updated_at,run_id)
       VALUES ('ask','personal','user','{"text":"Fix module tests"}',1,'complete',?,?,'personal')`).run(old,old)
    sql.prepare("UPDATE runs SET config_snapshot_json='invalid' WHERE id='corrupt'").run()
    sql.prepare("UPDATE sessions SET title='team:standalone:developer' WHERE id='unfinished-group'").run()
    sql.prepare(`INSERT INTO scheduler_routines(id,name,description,owner_id,bot_id,trigger_json,timezone,task_json,
      enabled,missed_run_policy,max_catch_up_runs,concurrency_policy,max_concurrent_runs,retry_policy_json,created_at,updated_at)
      VALUES ('morning','Morning','','local-user','developer','{}','UTC','{}',0,'skip',1,'skip',1,'{}',?,?)`).run(start,start)
    sql.prepare("UPDATE sessions SET title='routine:morning:developer' WHERE id='scheduled'").run()
    sql.prepare(`INSERT INTO scheduler_tasks(id,routine_id,owner_id,bot_id,occurrence_key,scheduled_for,status,attempt,
      max_attempts,task_snapshot_json,payload_hash,created_at,updated_at,daemon_run_id)
      VALUES ('work','morning','local-user','developer','due',?,'running',1,1,'{}','h',?,?,'opaque-routine')`).run(start,start,start)
    const event = (seq: number,type: string,data: unknown,ts: string) => sql.prepare(`INSERT INTO run_events
      VALUES (?, 'personal', ?, ?, ?, ?, ?)`).run('event'+seq,seq,String(seq),type,JSON.stringify(data),ts)
    event(1,'tool.started',{toolCallId:'write',toolName:'Edit',summary:'/work/project/src/foo.ts'},old)
    event(2,'tool.completed',{toolCallId:'write',toolName:'Edit',summary:'ok'},start)
    event(3,'tool.started',{toolCallId:'read',toolName:'Read',summary:'secret-file'},start)
    event(4,'tool.completed',{toolCallId:'read',toolName:'Read',summary:'ok'},start)
    event(5,'tool.started',{toolCallId:'fail',toolName:'Write',summary:'nope'},start)
    event(6,'tool.completed',{toolCallId:'fail',toolName:'Write',summary:'failed'},start)
    event(7,'file.changed',{path:'/work/other/hidden'},start)
    event(8,'file.changed',{path:'tomorrow'},end)
    const approval = sql.prepare(`INSERT INTO approvals
      (id,run_id,session_id,agent_id,runtime_generation,account_id,action_type,action_summary,args_json,args_hash,permission_mode,status,created_at,expires_at)
      VALUES (?,'personal','personal','developer',1,'local','tool','Review','{}','hash','ask-approval',?,?,?)`)
    approval.run('a','pending',start,live); approval.run('b','approved',start,live); approval.run('c','pending',start,end)
    sql.prepare("INSERT INTO teams(id,name) VALUES ('group','Group'),('foreign','Foreign')").run()
    sql.prepare("UPDATE teams SET owner_id='other' WHERE id='foreign'").run()
    const turn = sql.prepare(`INSERT INTO team_discussion_turns
      (id,team_id,operation_id,prompt,replies_json,created_at,discussion_id) VALUES (?,?,?,?,?,?,?)`)
    for (const team of ['group','foreign']) turn.run(team,team,'op','Review docs',JSON.stringify([{botId:'developer'}]),start,'discussion-1')
    const summary = getDailySummary(db,now)!
    assert.equal(summary.rows.length,2)
    const personal = summary.rows.find(r=>r.target.kind==='session')!
    assert.deepEqual(personal.target,{kind:'session',sessionId:'personal',agentId:'developer'})
    assert.equal(personal.title,'Fix module tests')
    assert.deepEqual(personal.files,['src/foo.ts'])
    assert.equal(personal.pendingApprovals,1)
    assert.deepEqual(summary.rows.find(r=>r.target.kind==='discussion')!.target,{kind:'discussion',teamId:'group',discussionId:'discussion-1'})
    // Scalar-looking valid JSON is still not a text prompt or a filesystem path.
    for (const value of [{hidden:'not a title'},[17],12]) {
      sql.prepare("UPDATE messages SET content_json=? WHERE id='ask'").run(JSON.stringify({text:value}))
      event(20,'file.changed',{path:value},start)
      event(21,'tool.started',{toolCallId:'bad',toolName:'Edit',summary:value},start)
      event(22,'tool.completed',{toolCallId:'bad',toolName:'Edit',summary:'ok'},start)
      const row = getDailySummary(db,now)!.rows.find(r=>r.target.kind==='session')!
      assert.equal(row.title,'personal')
      assert.deepEqual(row.files,['src/foo.ts'])
      sql.prepare("DELETE FROM run_events WHERE seq BETWEEN 20 AND 22").run()
    }
    // Hidden/archived runs must not consume the personal source budget.
    sql.prepare("UPDATE approvals SET status='approved' WHERE id='a'").run()
    db.transaction(()=>{
      for (let i=0;i<270;i++) {
        const id='invisible-'+i, at=new Date(Date.parse(start)+i+1).toISOString()
        addSession(id); addRun(id,at)
        if (i%2) sql.prepare("UPDATE sessions SET archived_at=? WHERE id=?").run(start,id)
        else sql.prepare("UPDATE sessions SET title='team:standalone:developer' WHERE id=?").run(id)
      }
    })
    const visible = getDailySummary(db,now)!
    assert.equal(visible.rows.length,2)
    assert.equal(visible.truncated,false)
    sql.prepare("UPDATE approvals SET status='pending' WHERE id='a'").run()
    assert.equal(dismissDailySummary(db,summary.day,now),false)
    assert.ok(getDailySummary(db,now))
    assert.equal(dismissDailySummary(db,displayDay,now),true)
    assert.equal(getDailySummary(db,now),null)
    const tomorrow = new Date(2026,5,18,12)
    assert.ok(getDailySummary(db,tomorrow))
    assert.equal(networkCalls,0)
    // An earlier real approval outranks arbitrarily many later completed runs.
    db.transaction(()=>{
      // Fifty thousand out-of-window legacy events must not pollute the card.
      sql.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<50000)
        INSERT INTO run_events(id,run_id,seq,event_key,type,payload_json,timestamp)
        SELECT 'historic-'||i,'personal',-i,'historic-'||i,'message.delta','{}',? FROM n`).run(old)
      for (let i=0;i<400;i++) {
        const id='bulk-'+i, at=new Date(Date.parse(start)+i+1).toISOString()
        addSession(id); addRun(id,at)
        sql.prepare("UPDATE runs SET status='completed' WHERE id=?").run(id)
      }
      for (let i=0;i<600;i++) event(100+i,'file.changed',{path:'src/'+i+'.ts'},start)
    })
    sql.prepare("DELETE FROM settings WHERE key LIKE 'daily-summary.%'").run()
    const bulk = getDailySummary(db,now)!
    assert.equal(bulk.truncated,true)
    assert.ok(bulk.rows.length<=40)
    assert.equal(bulk.rows[0].pendingApprovals,1)
    assert.ok(bulk.rows[0].files.length<=16)
    assert.deepEqual(getDailySummary(db,now),bulk)

  } finally { globalThis.fetch=originalFetch; db.close(); await rm(dir,{recursive:true,force:true}) }
})

test('a validated unfinished private task opens only its private chat; corrupted binding and archived groups fail closed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-daily-private-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const now = new Date(2026,6,18,8)
    const {start} = localSummaryWindow(now)
    const sql = db.sqlite
    const meta = { teamId:'alpha',teamRunId:'run-1',taskId:'task-1',teamName:'Group',assignedBotId:'developer',objective:'Review a module',
      sessionId:'private',routing:{runtimeId:'mock-offline',accountId:'local',modelId:'mock',effort:'low'},revision:'revision-1',createdAt:start }
    sql.prepare("INSERT INTO teams(id,name) VALUES ('alpha','Group')").run()
    sql.prepare(`INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at)
      VALUES ('private','developer','local','mock-offline','Private',?,?)`).run(start,start)
    sql.prepare(`INSERT INTO team_runs(id,team_id,owner_id,lead_bot_id,root_task_id,conversation_id,idempotency_key,goal,
      goal_hash,status,bounds_json,created_at,updated_at) VALUES ('run-1','alpha','local-user','chief','task-1','chat',
      'private-task:op',?,'hash','running','{}',?,?)`).run(meta.objective,start,start)
    sql.prepare(`INSERT INTO team_tasks(id,team_id,team_run_id,plan_key,owner_id,root_task_id,depth,assigned_bot_id,
      idempotency_key,prompt,prompt_hash,status,attempt,max_attempts,token_budget,duration_budget_ms,created_at,updated_at)
      VALUES ('task-1','alpha','run-1','delegated_task','local-user','task-1',1,'developer','t',?,'hash','queued',1,1,10,20,?,?)`).run(meta.objective,start,start)
    const setting = sql.prepare('INSERT OR REPLACE INTO settings VALUES (?,?,?)')
    setting.run('teams.child-session:private',JSON.stringify(privateTaskSessionIdentity(meta)),start)
    setting.run('teams.private-task-meta:run-1',JSON.stringify(meta),start)
    // Invalid, newer delegations should not consume the valid task limit.
    for (let i=0;i<145;i++) {
      const rid='broken-run-'+i, tid='broken-task-'+i
      const at=new Date(Date.parse(start)+i+1).toISOString()
      sql.prepare(`INSERT INTO team_runs(id,team_id,owner_id,lead_bot_id,root_task_id,conversation_id,idempotency_key,goal,
        goal_hash,status,bounds_json,created_at,updated_at) SELECT ?,team_id,owner_id,lead_bot_id,?,conversation_id,?,goal,
        goal_hash,status,bounds_json,?,? FROM team_runs WHERE id='run-1'`).run(rid,tid,'private-task:'+rid,at,at)
      sql.prepare(`INSERT INTO team_tasks(id,team_id,team_run_id,plan_key,owner_id,root_task_id,depth,assigned_bot_id,
        idempotency_key,prompt,prompt_hash,status,attempt,max_attempts,token_budget,duration_budget_ms,created_at,updated_at)
        SELECT ?,team_id,?,plan_key,owner_id,?,depth,assigned_bot_id,?,prompt,prompt_hash,status,attempt,max_attempts,
        token_budget,duration_budget_ms,?,? FROM team_tasks WHERE id='task-1'`).run(tid,rid,tid,tid,at,at)
      setting.run('teams.private-task-meta:'+rid,JSON.stringify({...meta,teamRunId:rid,taskId:tid}),at)
    }
    const rows = getDailySummary(db,now)!.rows
    assert.equal(rows.length,1)
    assert.equal(rows[0].status,'queued')
    assert.deepEqual(rows[0].target,{kind:'privateTask',teamId:'alpha',teamRunId:'run-1',taskId:'task-1',sessionId:'private',agentId:'developer'})
    sql.prepare(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,
      created_at,started_at) VALUES ('corrupted','private','developer','op','mock-offline','mock','low','read-only','{bad','running',?,?)`).run(start,start)
    sql.prepare(`INSERT INTO team_execution_links(id,team_run_id,team_task_id,agent_id,session_id,daemon_run_id,runtime_id,account_id,attempt,role,created_at)
      VALUES ('link','run-1','task-1','developer','private','corrupted','mock-offline','local',1,'worker',?)`).run(start)
    assert.doesNotThrow(()=>getDailySummary(db,now))
    assert.ok(getDailySummary(db,now)!.rows.every(r=>r.target.kind==='privateTask' && !r.files.length))
    setting.run('teams.child-session:private','"wrong"',start)
    assert.equal(getDailySummary(db,now),null)
    setting.run('teams.child-session:private',JSON.stringify(privateTaskSessionIdentity(meta)),start)
    sql.prepare("UPDATE teams SET archived_at=? WHERE id='alpha'").run(start)
    assert.equal(getDailySummary(db,now),null)
    sql.prepare("UPDATE teams SET archived_at=NULL WHERE id='alpha'").run()
    // Task UI status lags a daemon run waiting for approval. Its earlier real
    // approval must outrank more than the private source budget of newer work.
    sql.prepare("UPDATE team_tasks SET status='running'").run()
    sql.prepare("UPDATE runs SET config_snapshot_json=? WHERE id='corrupted'").run(JSON.stringify({teamRouting:{
      teamId:'alpha',teamRunId:'run-1',botId:'developer',accountId:'local',revision:'revision-1'}}))
    sql.prepare(`INSERT INTO approvals(id,run_id,session_id,agent_id,runtime_generation,account_id,action_type,action_summary,args_json,
      args_hash,permission_mode,status,created_at,expires_at) VALUES ('review','corrupted','private','developer',1,'local','tool',
      'Review','{}','hash','ask-approval','pending',?,?)`).run(start,new Date(now.valueOf()+60000).toISOString())
    for (let i=0;i<145;i++) {
      const m={...meta,taskId:'broken-task-'+i,teamRunId:'broken-run-'+i,sessionId:'valid-session-'+i}
      sql.prepare(`INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at)
        VALUES (?,'developer','local','mock-offline','Private',?,?)`).run(m.sessionId,start,start)
      setting.run('teams.child-session:'+m.sessionId,JSON.stringify(privateTaskSessionIdentity(m)),start)
      setting.run('teams.private-task-meta:'+m.teamRunId,JSON.stringify(m),start)
    }
    const crowded=getDailySummary(db,now)!
    assert.equal(crowded.truncated,true)
    assert.deepEqual(crowded.rows[0].target,rows[0].target)
    assert.equal(crowded.rows[0].pendingApprovals,1)

  } finally { db.close(); await rm(dir,{recursive:true,force:true}) }
})

test('crossing the date line twice cannot resurrect a dismissed local day; old single-day settings still work', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-daily-zone-'))
  const db = await openGhostBotDatabase(dir), saved = process.env.TZ
  try {
    seedInitialBotsIfNeeded(db)
    const sql = db.sqlite
    const now = new Date('2026-01-01T16:00:00Z'), yesterday = '2026-01-01T08:00:00.000Z'
    sql.prepare("INSERT INTO teams(id,name) VALUES ('travel','Group')").run()
    sql.prepare(`INSERT INTO team_discussion_turns(id,team_id,operation_id,prompt,replies_json,created_at)
      VALUES ('t','travel','op','Review','[]',?)`).run(yesterday)
    process.env.TZ='Pacific/Kiritimati'
    const east = getDailySummary(db,now)!
    assert.equal(east.displayDay,'2026-01-02')
    sql.prepare("INSERT INTO settings VALUES ('daily-summary.dismissed-day',?,?)").run(JSON.stringify(east.displayDay),now.toISOString())
    assert.equal(getDailySummary(db,now),null)
    process.env.TZ='Pacific/Honolulu'
    const west = getDailySummary(db,now)!
    assert.equal(west.displayDay,'2026-01-01')
    assert.equal(dismissDailySummary(db,west.displayDay,now),true)
    assert.equal(getDailySummary(db,now),null)
    process.env.TZ='Pacific/Kiritimati'
    assert.equal(getDailySummary(db,now),null)
  } finally {
    if (saved===undefined) delete process.env.TZ; else process.env.TZ=saved
    db.close(); await rm(dir,{recursive:true,force:true})
  }
})

test('ordinary group worker history uses an exact validated group-run target, not a personal/private session', async()=>{
  const {createHash}=await import('node:crypto')
  const dir=await mkdtemp(join(tmpdir(),'daily-ordinary-group-'))
  const db=await openGhostBotDatabase(dir)
  try{
    seedInitialBotsIfNeeded(db)
    const now=new Date(2026,6,18,8),{start,end}=localSummaryWindow(now),sql=db.sqlite
    sql.prepare("INSERT INTO teams(id,name,member_bot_ids_json) VALUES ('ordinary','Group fixture','[\"developer\"]')").run()
    const routing={runtimeId:'mock-offline',accountId:'local',modelId:'mock',effort:'low'}
    const revision='fixture-revision',identity=createHash('sha256').update(JSON.stringify(['ordinary','ordinary-run','developer',routing,revision])).digest('hex')
    sql.prepare(`INSERT INTO team_runs(id,team_id,owner_id,lead_bot_id,root_task_id,conversation_id,idempotency_key,goal,goal_hash,status,bounds_json,created_at,updated_at)
      VALUES ('ordinary-run','ordinary','local-user','chief','ordinary-task','chat','ordinary-op','Review group code','hash','running','{}',?,?)`).run(start,start)
    sql.prepare(`INSERT INTO team_tasks(id,team_id,team_run_id,plan_key,owner_id,root_task_id,depth,assigned_bot_id,idempotency_key,prompt,prompt_hash,status,attempt,max_attempts,token_budget,duration_budget_ms,created_at,updated_at)
      VALUES ('ordinary-task','ordinary','ordinary-run','review','local-user','ordinary-task',1,'developer','task-op','Review settings','hash','running',1,1,20,200,?,?)`).run(start,start)
    sql.prepare(`INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at)
      VALUES ('ordinary-session','developer','local','mock-offline','Group worker conversation',?,?)`).run(start,start)
    const settings=sql.prepare('INSERT INTO settings VALUES (?,?,?)')
    settings.run('teams.child-session:ordinary-session',JSON.stringify(identity),start)
    settings.run('teams.session-binding:'+identity,JSON.stringify('ordinary-session'),start)
    const config={workspacePath:'/work/repo',teamRouting:{teamId:'ordinary',teamRunId:'ordinary-run',botId:'developer',accountId:'local',revision}}
    sql.prepare(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,created_at,started_at)
      VALUES ('ordinary-daemon','ordinary-session','developer','team:ordinary-task:attempt:1','mock-offline','mock','low','read-only',?,'awaiting_approval',?,?)`).run(JSON.stringify(config),start,start)
    sql.prepare(`INSERT INTO team_execution_links(id,team_run_id,team_task_id,agent_id,session_id,daemon_run_id,runtime_id,account_id,attempt,role,created_at)
      VALUES ('ordinary-link','ordinary-run','ordinary-task','developer','ordinary-session','ordinary-daemon','mock-offline','local',1,'worker',?)`).run(start)
    sql.prepare("INSERT INTO run_events VALUES ('group-file','ordinary-daemon',1,'file-1','file.changed',?,?)").run(JSON.stringify({path:'/work/repo/src/group.ts'}),start)
    sql.prepare(`INSERT INTO approvals(id,run_id,session_id,agent_id,runtime_generation,account_id,action_type,action_summary,args_json,args_hash,permission_mode,status,created_at,expires_at)
      VALUES ('group-approval','ordinary-daemon','ordinary-session','developer',1,'local','tool','Review','{}','hash','ask-approval','pending',?,?)`).run(start,new Date(Date.parse(end)+86400000).toISOString())
    const row=getDailySummary(db,now)!.rows[0]!
    assert.deepEqual(row.target,{kind:'groupRun',teamId:'ordinary',teamRunId:'ordinary-run',agentId:'developer'})
    assert.deepEqual(row.files,['src/group.ts']);assert.equal(row.pendingApprovals,1);assert.equal(row.status,'awaiting_approval')
    const rejected=()=>assert.equal(getDailySummary(db,now),null)
    sql.prepare("UPDATE team_tasks SET plan_key='delegated_task' WHERE id='ordinary-task'").run();rejected()
    sql.prepare("UPDATE team_tasks SET plan_key='review' WHERE id='ordinary-task'").run()
    sql.prepare("UPDATE team_execution_links SET account_id='foreign' WHERE id='ordinary-link'").run();rejected()
    sql.prepare("UPDATE team_execution_links SET account_id='local' WHERE id='ordinary-link'").run()
    sql.prepare("UPDATE settings SET value_json='\"wrong\"' WHERE key='teams.child-session:ordinary-session'").run();rejected()
    sql.prepare("UPDATE settings SET value_json=? WHERE key='teams.child-session:ordinary-session'").run(JSON.stringify(identity))
    sql.prepare("UPDATE teams SET owner_id='foreign' WHERE id='ordinary'").run();rejected()
    sql.prepare("UPDATE teams SET owner_id='local-user' WHERE id='ordinary'").run()
    settings.run('teams.private-task-meta:ordinary-run','{}',start);rejected()
    sql.prepare("DELETE FROM settings WHERE key='teams.private-task-meta:ordinary-run'").run()
    sql.prepare("UPDATE teams SET member_bot_ids_json='[]' WHERE id='ordinary'").run();rejected()
    sql.prepare("UPDATE teams SET member_bot_ids_json=? WHERE id='ordinary'").run(JSON.stringify({bad:'developer'}));rejected()
    sql.prepare("UPDATE teams SET member_bot_ids_json=? WHERE id='ordinary'").run(JSON.stringify(['developer']))
    sql.prepare("UPDATE runs SET config_snapshot_json='{bad' WHERE id='ordinary-daemon'").run();rejected()
  }finally{db.close();await rm(dir,{recursive:true,force:true})}
})
