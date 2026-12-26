import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { groupProjectIsCurrent, groupWriterIsCurrent } from '../apps/daemon/src/projects/group-writer.ts'
import { FileConflictLedger } from '../apps/daemon/src/projects/file-conflicts.ts'
import { publicConflictView, verifiedStop } from '../packages/shared-types/file-conflict-view.ts'

const key = { teamId:'group', teamRunId:'parent', botId:'a', sessionId:'s', runId:'r', accountId:'acct', revision:'rev', identity:'child' }
function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE teams(id,owner_id,archived_at,member_bot_ids_json,project_id);
    CREATE TABLE agents(id,archived_at);
    CREATE TABLE team_runs(id,team_id,owner_id,idempotency_key,status);
    CREATE TABLE team_tasks(id,team_id,team_run_id,owner_id,assigned_bot_id,attempt,status);
    CREATE TABLE team_execution_links(team_run_id,team_task_id,agent_id,session_id,daemon_run_id,runtime_id,account_id,attempt,role);
    CREATE TABLE runs(id,session_id,agent_id,runtime_id,permission_mode,config_snapshot_json,status);
    CREATE TABLE sessions(id,agent_id,runtime_id,account_id,archived_at);
    CREATE TABLE settings(key,value_json);
    INSERT INTO teams VALUES('group','local-user',NULL,'["a"]','project');
    INSERT INTO agents VALUES('a',NULL);
    INSERT INTO team_runs VALUES('parent','group','local-user','ordinary','running');
    INSERT INTO team_tasks VALUES('task','group','parent','local-user','a',1,'running');
    INSERT INTO team_execution_links VALUES('parent','task','a','s','r','codex','acct',1,'worker');
    INSERT INTO runs VALUES('r','s','a','codex','ask-approval','{"teamRouting":{"teamId":"group","teamRunId":"parent","botId":"a","accountId":"acct","revision":"rev"}}','running');
    INSERT INTO sessions VALUES('s','a','codex','acct',NULL);
    INSERT INTO settings VALUES('teams.child-session:s','"child"');
  `)
  return db
}

test('only current ordinary group worker bindings survive inspection, not private or replaced attempts', () => {
 const db = fixture()
 try {
   assert.equal(groupWriterIsCurrent(db,key),true)
   db.exec("SAVEPOINT waiting; UPDATE team_tasks SET status='awaiting_approval'; UPDATE runs SET status='awaiting_approval'")
   assert.equal(groupWriterIsCurrent(db,key),true,'a matched active approval remains attributable')
   db.exec("ROLLBACK TO waiting; RELEASE waiting")
   for(const sql of [
     "UPDATE team_runs SET idempotency_key='private-task:1'", "UPDATE team_runs SET owner_id='other'",
     "UPDATE teams SET member_bot_ids_json='[]'","UPDATE teams SET archived_at='now'",
     "UPDATE team_tasks SET attempt=2","UPDATE team_execution_links SET role='planner'",
     "UPDATE team_execution_links SET account_id='other'","UPDATE sessions SET runtime_id='mock-offline'",
     "UPDATE sessions SET archived_at='now'","UPDATE settings SET value_json='null'",
     "UPDATE agents SET archived_at='now'","UPDATE runs SET status='completed'",
     "UPDATE runs SET permission_mode='read-only'","UPDATE runs SET config_snapshot_json='{}'",
     "UPDATE team_runs SET status='cancelling'","DELETE FROM team_execution_links",
   ]) {
     db.exec('SAVEPOINT altered'); db.exec(sql)
     assert.equal(groupWriterIsCurrent(db,key),false,sql); db.exec('ROLLBACK TO altered; RELEASE altered')
   }
 } finally { db.close() }
})

test('group conflict reveals only current participants in that exact group run; revocation removes attribution', async () => {
 const ledger = new FileConflictLedger()
 const tree={projectId:'project',repositoryId:'repo',worktreeId:'wt',workspace:'root',dirty:['á.txt','other.txt']}
 let active=true
 const record=(botId:string, teamId?:string, teamRunId='parent')=>ledger.record({
   botId,sessionId:'s-'+botId,runId:'r-'+botId,workspace:'root',
   ...(teamId ? { group:{teamId,teamRunId,current:()=>botId!=='a'||active} } : {}),
 },['á.txt'])
 record('a','group');record('b','group');record('secret','other');record('private');record('other-parent','group','another')
 const read=()=>publicConflictView(ledger.inspect([tree]),{kind:'group',teamId:'group',teamRunId:'parent'})
 const view=read(), file=view.conflicts[0]!
 assert.deepEqual(file.writers.map(w=>w.botId).sort(),['a','b'])
 for(const id of ['r-secret','r-private','r-other-parent']) assert.equal(JSON.stringify(view).includes(id),false)
 assert.deepEqual(publicConflictView(ledger.inspect([tree]),{kind:'chat',botId:'private',sessionId:'s-private'}).conflicts,[])
 const calls:string[]=[]
 await verifiedStop(file,file.writers[0]!,async()=>read(),async id=>({id,agentId:'a',sessionId:'s-a',status:'running'}),async id=>calls.push(id))
 assert.deepEqual(calls,['r-a'])
 active=false
 assert.deepEqual(read().conflicts,[])
 await assert.rejects(verifiedStop(file,file.writers[0]!,async()=>read(),async id=>({id,agentId:'a',sessionId:'s-a',status:'running'}),async id=>calls.push(id)))
 assert.deepEqual(calls,['r-a'])
})

test('atomic group Stop never operates on a stale result or outside its group', () => {
 const ledger=new FileConflictLedger(), scope={teamId:'g',teamRunId:'p'}
 let active=true
 for (const id of ['a','b']) ledger.record({botId:id,runId:id,sessionId:id,workspace:'w',
   group:{...scope,current:()=>id!=='b'||active}},['x'])
 const file=ledger.inspect([{projectId:'project',repositoryId:'repo',worktreeId:'wt',workspace:'w',dirty:['x']}]).conflicts[0]!
 const calls:string[]=[]
 assert.equal(ledger.stopGroupWriter(file,scope,'a',id=>{calls.push(id);return true}),true)
 active=false
 assert.equal(ledger.stopGroupWriter(file,scope,'a',id=>{calls.push(id);return true}),false)
 assert.equal(ledger.stopGroupWriter(file,{...scope,teamRunId:'other'},'b',id=>{calls.push(id);return true}),false)
 assert.deepEqual(calls,['a'])
})

test('private chat excludes unrelated dirty paths including entirely anonymous writes', () => {
 const ledger=new FileConflictLedger(), scope='root'
 ledger.record({botId:'a',runId:'r-a',sessionId:'s-a',workspace:scope},['mine.txt'])
 const snap=ledger.inspect([{workspace:scope,projectId:'p',worktreeId:'w',repositoryId:'repo',dirty:['mine.txt','private-other.txt']}])
 const view=publicConflictView(snap,{kind:'chat',botId:'a',sessionId:'s-a'})
 assert.equal(JSON.stringify(view).includes('private-other.txt'),false)
 assert.equal(view.inUse[0]?.path,'mine.txt')
})

test('the group view and Stop require the registered project and an ordinary active parent', () => {
 const db=fixture()
 try {
   assert.equal(groupProjectIsCurrent(db,'project',key),true)
   assert.equal(groupProjectIsCurrent(db,'other',key),false)
   assert.equal(groupProjectIsCurrent(db,'project',{...key,teamRunId:'other'}),false)
   db.exec("UPDATE teams SET project_id='moved'")
   assert.equal(groupProjectIsCurrent(db,'project',key),false)
   db.exec("UPDATE team_runs SET idempotency_key='private-task:1'")
   assert.equal(groupProjectIsCurrent(db,'moved',key),false)
 } finally {db.close()}
})
