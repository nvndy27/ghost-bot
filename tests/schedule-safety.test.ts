import test from 'node:test'
import assert from 'node:assert/strict'
import {openGhostBotDatabase} from '../apps/daemon/src/db/client.ts'
import {seedInitialBotsIfNeeded} from '../apps/daemon/src/db/seed.ts'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {ScheduleSafety} from '../apps/daemon/src/scheduler/schedule-safety.ts'
import {createBorrowedSchedulerDatabaseHandle} from '../packages/scheduler/src/repository/sqlite-store.ts'
import {RoutineRepository} from '../packages/scheduler/src/repository/routine-repository.ts'
import {ExecutionQueue} from '../packages/scheduler/src/queue/execution-queue.ts'
test('B4 durable cap, manual and scheduled claims, restart, scoped consent and stop epoch',async t=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-b4-')),db=await openGhostBotDatabase(root)
  t.after(async()=>{db.close();await rm(root,{recursive:true,force:true})})
  seedInitialBotsIfNeeded(db)
  const handle=createBorrowedSchedulerDatabaseHandle(db.sqlite,db.transaction,db.dbPath)
  const repo=new RoutineRepository(handle)
  const now=Date.parse('2026-12-26T08:00:00Z'),ownerId='local-user',botId='developer'
  const scope={ownerId,botId}
  let routine=repo.create({name:'Night mock',ownerId,botId,trigger:{kind:'daily',hour:8,minute:0},timezone:'UTC',task:{prompt:'Fixture',idempotent:false},enabled:false,missedRunPolicy:'run-once'},now)
  const safety=new ScheduleSafety(db,()=>true)
  assert.throws(()=>safety.arm({...scope,ownerId:'other',routineId:routine.id,dailyCap:1,globalCap:2,confirmed:true},now))
  safety.arm({...scope,routineId:routine.id,dailyCap:1,globalCap:2,confirmed:true},now)
  routine=repo.getById(routine.id,scope)
  const queue=new ExecutionQueue(handle,{claimGuard:(task,time)=>safety.reserveClaim(task,time)})
  const one=queue.enqueueOccurrence(routine,new Date(now).toISOString(),now,{triggerSource:'manual',occurrenceKeyOverride:'manual-one'}).task
  const two=queue.enqueueOccurrence(routine,new Date(now+1000).toISOString(),now+1000,{triggerSource:'manual',occurrenceKeyOverride:'manual-two'}).task
  assert.equal(queue.claimNext('worker',1000,now)?.id,one.id)
  assert.equal(queue.claimNext('other-worker',1000,now+1),null)
  queue.markRunning(one.id,'worker',now)
  queue.completeTask(one.id,'worker',now)
  assert.equal(queue.claimNext('worker',1000,now+1000),null)
  assert.equal(queue.getTask(two.id).errorCode,'DAILY_LIMIT')
  const restarted=new ScheduleSafety(db,()=>true)
  const next=queue.enqueueOccurrence(routine,new Date(now+86400000).toISOString(),now+86400000,{triggerSource:'manual',occurrenceKeyOverride:'manual-three'}).task
  assert.equal(queue.claimNext('worker',1000,now+86400000)?.id,next.id)
  assert.equal(restarted.canDispatch(queue.getTask(next.id),now+86400000),true)
  queue.markRunning(next.id,'worker',now+86400000)
  queue.markAwaitingApproval(next.id,'worker',now+86400000)
  assert.equal(restarted.canDispatch(queue.getTask(next.id),now+86400000,true),false,'approval cannot continue before native admission')
  restarted.stopAll(ownerId,now+86400000)
  assert.equal(restarted.canDispatch(queue.getTask(next.id),now+86400000,true),false)
  assert.equal(repo.getById(routine.id,scope).enabled,false)
})
test('B4 mock gate, global cap across routines, latest-only catchup and durable epoch across second connection',async t=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-b4-global-')),db=await openGhostBotDatabase(root)
  const other=await openGhostBotDatabase(root)
  t.after(async()=>{other.close();db.close();await rm(root,{recursive:true,force:true})})
  seedInitialBotsIfNeeded(db)
  const now=Date.parse('2026-12-26T08:00:00Z'),scope={ownerId:'local-user',botId:'developer'}
  const create=(d:typeof db)=>{
    const handle=createBorrowedSchedulerDatabaseHandle(d.sqlite,d.transaction,d.dbPath),repo=new RoutineRepository(handle)
    const safety=new ScheduleSafety(d,()=>true),queue=new ExecutionQueue(handle,{claimGuard:(task,time)=>safety.reserveClaim(task,time)})
    return {repo,safety,queue}
  }
  const a=create(db),b=create(other)
  const make=(name:string)=>a.repo.create({name,...scope,trigger:{kind:'daily',hour:8,minute:0},timezone:'UTC',task:{prompt:'Fixture',idempotent:false},enabled:false,missedRunPolicy:'run-once'},now)
  let first=make('One'),second=make('Two')
  assert.throws(()=>new ScheduleSafety(db,()=>false).arm({...scope,routineId:first.id,dailyCap:1,globalCap:1,confirmed:true},now))
  for(const r of [first,second])a.safety.arm({...scope,routineId:r.id,dailyCap:1,globalCap:1,confirmed:true},now)
  first=a.repo.getById(first.id,scope);second=a.repo.getById(second.id,scope)
  const old=a.queue.enqueueOccurrence(first,new Date(now-3600000).toISOString(),now).task
  const latest=a.queue.enqueueOccurrence(first,new Date(now).toISOString(),now).task
  const manual=a.queue.enqueueOccurrence(second,new Date(now+1).toISOString(),now,{triggerSource:'manual',occurrenceKeyOverride:'other-manual'}).task
  assert.equal(a.queue.claimNext('one',1000,now)?.id,latest.id)
  assert.equal(a.queue.getTask(old.id).errorCode,'SUPERSEDED')
  assert.equal(b.queue.claimNext('two',1000,now),null)
  a.queue.markRunning(latest.id,'one',now);a.queue.completeTask(latest.id,'one',now)
  assert.equal(b.queue.claimNext('two',1000,now),null)
  assert.equal(b.queue.getTask(manual.id).errorCode,'DAILY_LIMIT')
  const newer=a.queue.enqueueOccurrence(second,new Date(now+86400000).toISOString(),now+86400000,{triggerSource:'manual',occurrenceKeyOverride:'next-day'}).task
  assert.equal(b.queue.claimNext('two',1000,now+86400000)?.id,newer.id)
  assert.equal(b.safety.canDispatch(b.queue.getTask(newer.id),now+86400000),true)
  assert.equal(a.safety.stopAll('local-user',now+86400000).some(r=>r.id===newer.id),true)
  assert.equal(b.safety.canDispatch(b.queue.getTask(newer.id),now+86400000),false)
})
test('B4 crash/expired claim retains global quarantine, target changes deny dispatch, clock rollback cannot refund',async t=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-b4-crash-')),db=await openGhostBotDatabase(root)
  t.after(async()=>{db.close();await rm(root,{recursive:true,force:true})})
  seedInitialBotsIfNeeded(db)
  const scope={ownerId:'local-user',botId:'developer'},now=Date.parse('2026-12-26T23:59:00Z')
  const handle=createBorrowedSchedulerDatabaseHandle(db.sqlite,db.transaction,db.dbPath),repo=new RoutineRepository(handle)
  const safety=new ScheduleSafety(db,()=>true),queue=new ExecutionQueue(handle,{claimGuard:(task,time)=>safety.reserveClaim(task,time)})
  let routine=repo.create({name:'Crash test',...scope,trigger:{kind:'daily',hour:23,minute:59},timezone:'UTC',task:{prompt:'Fixture',idempotent:false},enabled:false,missedRunPolicy:'run-once'},now)
  safety.arm({...scope,routineId:routine.id,dailyCap:2,globalCap:2,confirmed:true},now)
  routine=repo.getById(routine.id,scope)
  const first=queue.enqueueOccurrence(routine,new Date(now).toISOString(),now).task
  assert.equal(queue.claimNext('one',1000,now)?.id,first.id)
  assert.equal(safety.canDispatch(queue.getTask(first.id),now),true)
  const original=String(db.sqlite.prepare('SELECT instructions FROM agents WHERE id=?').get(scope.botId)?.instructions)
  db.sqlite.prepare("UPDATE agents SET instructions='different' WHERE id=?").run(scope.botId)
  assert.equal(safety.canDispatch(queue.getTask(first.id),now),false)
  db.sqlite.prepare("UPDATE agents SET instructions=? WHERE id=?").run(original,scope.botId)
  // A claim that may have dispatched is not refunded or retried by automatic recovery.
  assert.equal(queue.expireStaleClaims(now+2000),1)
  assert.equal(queue.getTask(first.id).uncertainExecution,true)
  const next=queue.enqueueOccurrence(routine,new Date(now+86400000).toISOString(),now+86400000,{triggerSource:'manual',occurrenceKeyOverride:'crash-next'}).task
  assert.equal(queue.claimNext('other',1000,now+86400000),null)
  assert.equal(queue.getTask(next.id).status,'queued')
  assert.equal(db.sqlite.prepare('SELECT count(*) n FROM scheduler_safety_reservations WHERE owner_id=?').get(scope.ownerId)?.n,1)
})
test('B4 concurrent SQLite worker claims cannot double-reserve',async t=>{
  const {Worker}=await import('node:worker_threads')
  const root=await mkdtemp(join(tmpdir(),'ghost-b4-workers-')),db=await openGhostBotDatabase(root)
  t.after(async()=>{db.close();await rm(root,{recursive:true,force:true})})
  seedInitialBotsIfNeeded(db)
  const scope={ownerId:'local-user',botId:'developer'},now=Date.parse('2026-12-26T12:00:00Z')
  const handle=createBorrowedSchedulerDatabaseHandle(db.sqlite,db.transaction,db.dbPath),repo=new RoutineRepository(handle)
  const safety=new ScheduleSafety(db,()=>true),queue=new ExecutionQueue(handle,{claimGuard:(task,time)=>safety.reserveClaim(task,time)})
  const make=(name:string)=>{
    const routine=repo.create({name,...scope,trigger:{kind:'daily',hour:12,minute:0},timezone:'UTC',task:{prompt:'Fixture',idempotent:false},enabled:false,missedRunPolicy:'run-once'},now)
    safety.arm({...scope,routineId:routine.id,dailyCap:1,globalCap:1,confirmed:true},now)
    return queue.enqueueOccurrence(repo.getById(routine.id,scope),new Date(now).toISOString(),now,{triggerSource:'manual',occurrenceKeyOverride:name}).task
  }
  make('worker-one');make('worker-two')
  const start=new SharedArrayBuffer(4),flag=new Int32Array(start)
  const urls=['../apps/daemon/src/db/client.ts','../apps/daemon/src/scheduler/schedule-safety.ts','../packages/scheduler/src/repository/sqlite-store.ts','../packages/scheduler/src/queue/execution-queue.ts'].map(p=>new URL(p,import.meta.url).href)
  const body=`
    const {parentPort,workerData}=require('node:worker_threads');
    (async()=>{
      const [{openGhostBotDatabase},{ScheduleSafety},{createBorrowedSchedulerDatabaseHandle},{ExecutionQueue}]=await Promise.all(workerData.urls.map(u=>import(u)));
      const db=await openGhostBotDatabase(workerData.root);
      try{
        const safety=new ScheduleSafety(db,()=>true),queue=new ExecutionQueue(createBorrowedSchedulerDatabaseHandle(db.sqlite,db.transaction,db.dbPath),{claimGuard:(task,time)=>safety.reserveClaim(task,time)});
        parentPort.postMessage({ready:true});
        Atomics.wait(new Int32Array(workerData.start),0,0,10000);
        parentPort.postMessage({id:queue.claimNext(workerData.name,1000,workerData.now)?.id??null});
      }finally{db.close()}
    })().catch(e=>{throw e});
  `
  const workers=['a','b'].map(name=>new Worker(body,{eval:true,workerData:{urls,root,start,now,name}}))
  t.after(()=>Promise.all(workers.map(w=>w.terminate())))
  const wait=(w:InstanceType<typeof Worker>)=>new Promise<{ready?:boolean;id?:string|null}>((resolve,reject)=>{w.once('message',resolve);w.once('error',reject)})
  await Promise.all(workers.map(wait))
  const results=Promise.all(workers.map(wait))
  Atomics.store(flag,0,1);Atomics.notify(flag,0,2)
  const ids=(await results).map(r=>r.id).filter(Boolean)
  assert.equal(ids.length,1)
  assert.equal(db.sqlite.prepare('SELECT count(*) n FROM scheduler_safety_reservations').get()?.n,1)
})
for(const priorVersion of [17,18])test('B4 migration '+priorVersion+'→19 preserves old chats, FTS, settings, legacy enabled routines and no opt-in policies',async t=>{
  const {DatabaseSync}=await import('node:sqlite')
  const {MIGRATIONS}=await import('../apps/daemon/src/db/migrations.ts')
  const {installChatSearchFts}=await import('../apps/daemon/src/db/chat-search-migration.ts')
  const {searchChatMessages}=await import('../apps/daemon/src/sessions/chat-search.ts')
  const root=await mkdtemp(join(tmpdir(),'ghost-b4-migrate-'))
  t.after(async()=>rm(root,{recursive:true,force:true}))
  const raw=new DatabaseSync(join(root,'ghost-bot.sqlite'))
  const now=Date.parse('2026-12-26T12:00:00Z'),at=new Date(now).toISOString()
  raw.exec('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL)')
  for(const migration of MIGRATIONS.filter(m=>m.version<=priorVersion)){
    raw.exec(migration.sql)
    if(migration.version===18)installChatSearchFts(raw)
    raw.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run(migration.version,migration.name,at)
  }
  raw.prepare("INSERT INTO settings VALUES ('legacy-setting','{}',?)").run(at)
  raw.prepare(`INSERT INTO agents(id,name,description,instructions,avatar_json,runtime_id,model_id,effort,workspace_path,permission_mode,created_at,updated_at)
    VALUES('legacy','Legacy','','','{}','mock-offline','gpt-6.2-mock','medium','.','read-only',?,?)`).run(at,at)
  raw.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES('legacy-chat','legacy','local','mock-offline','Old chat',?,?)").run(at,at)
  raw.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES('legacy-private','legacy','local','mock-offline','Private routine',?,?)").run(at,at)
  raw.prepare("INSERT INTO settings VALUES('teams.child-session:legacy-private','\"old-task\"',?)").run(at)
  raw.prepare("INSERT INTO messages(id,session_id,role,content_json,created_at,seq_order) VALUES(?,?,'user',?,?,1)").run('old-visible','legacy-chat',JSON.stringify({text:'Sửa lỗi đăng nhập'}),at)
  raw.prepare("INSERT INTO messages(id,session_id,role,content_json,created_at,seq_order) VALUES(?,?,'user',?,?,1)").run('old-private','legacy-private',JSON.stringify({text:'Private fixture should stay hidden'}),at)
  if(priorVersion===18)assert.equal((await searchChatMessages(raw,{query:'dang nhap'}))[0]?.messageId,'old-visible')
  const legacyHandle=createBorrowedSchedulerDatabaseHandle(raw,fn=>{raw.exec('BEGIN IMMEDIATE');try{const x=fn();raw.exec('COMMIT');return x}catch(e){raw.exec('ROLLBACK');throw e}})
  const scope={ownerId:'local-user',botId:'legacy'},repo=new RoutineRepository(legacyHandle)
  const routine=repo.create({...scope,name:'Legacy',trigger:{kind:'daily',hour:13,minute:0},timezone:'UTC',task:{prompt:'Legacy data',idempotent:false},enabled:true},now)
  raw.close()
  const upgraded=await openGhostBotDatabase(root)
  try{
    assert.deepEqual(upgraded.sqlite.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(v=>v.version),[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19])
    assert.equal(upgraded.sqlite.prepare("SELECT value_json FROM settings WHERE key='legacy-setting'").get()?.value_json,'{}')
    const reopened=new RoutineRepository(createBorrowedSchedulerDatabaseHandle(upgraded.sqlite,upgraded.transaction,upgraded.dbPath))
    assert.equal(reopened.getById(routine.id,scope).task.prompt,'Legacy data')
    assert.equal(reopened.getById(routine.id,scope).enabled,true)
    assert.equal(upgraded.sqlite.prepare('SELECT count(*) n FROM scheduler_safety_policy').get()?.n,0)
    assert.equal(upgraded.sqlite.prepare('SELECT count(*) n FROM scheduler_safety_reservations').get()?.n,0)
    assert.equal((await searchChatMessages(upgraded.sqlite,{query:'dang nhap'}))[0]?.messageId,'old-visible')
    assert.deepEqual(await searchChatMessages(upgraded.sqlite,{query:'Private fixture'}),[])
    assert.equal(upgraded.sqlite.prepare('SELECT count(*) n FROM messages').get()?.n,2)
    assert.deepEqual(upgraded.sqlite.prepare('PRAGMA foreign_key_check').all(),[])
  }finally{upgraded.close()}
})

test('B4 orphaned reservation cannot lose quarantine or fall back to legacy; audit remains append-only',async t=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-b4-orphan-')),db=await openGhostBotDatabase(root)
  t.after(async()=>{db.close();await rm(root,{recursive:true,force:true})})
  seedInitialBotsIfNeeded(db)
  const scope={ownerId:'local-user',botId:'developer'},now=Date.parse('2026-12-26T08:00:00Z')
  const handle=createBorrowedSchedulerDatabaseHandle(db.sqlite,db.transaction,db.dbPath),repo=new RoutineRepository(handle)
  const safety=new ScheduleSafety(db,()=>true),queue=new ExecutionQueue(handle,{claimGuard:(task,time)=>safety.reserveClaim(task,time)})
  const make=(name:string)=>repo.create({...scope,name,trigger:{kind:'daily',hour:8,minute:0},timezone:'UTC',task:{prompt:'Fixture',idempotent:false},enabled:false,missedRunPolicy:'run-once'},now)
  const a=make('Orphan'),b=make('Next')
  for(const routine of [a,b])safety.arm({...scope,routineId:routine.id,dailyCap:2,globalCap:4,confirmed:true},now)
  const old=queue.enqueueOccurrence(repo.getById(a.id,scope),new Date(now).toISOString(),now).task
  const next=queue.enqueueOccurrence(repo.getById(b.id,scope),new Date(now+1).toISOString(),now,{triggerSource:'manual',occurrenceKeyOverride:'next'}).task
  assert.equal(queue.claimNext('first',1000,now)?.id,old.id)
  db.sqlite.prepare('DELETE FROM scheduler_routines WHERE id=?').run(a.id)
  assert.equal(queue.claimNext('second',1000,now),null,'orphaned reservation retains exclusion')
  assert.equal(queue.getTask(next.id).status,'queued')
  assert.equal(safety.canDispatch(old,now),false)
  for(let i=0;i<1005;i++)db.sqlite.prepare("INSERT INTO scheduler_safety_audit(owner_id,routine_id,task_id,code,created_at) VALUES(?,?,?, 'TEST',?)").run(scope.ownerId,a.id,null,new Date(now).toISOString())
  const before=Number(db.sqlite.prepare('SELECT count(*) n FROM scheduler_safety_audit').get()?.n)
  safety.stopAll(scope.ownerId,now)
  assert.equal(Number(db.sqlite.prepare('SELECT count(*) n FROM scheduler_safety_audit').get()?.n),before+2)
  assert.throws(()=>db.sqlite.prepare('DELETE FROM scheduler_safety_audit WHERE id=1').run(),/Immutable/)
  assert.throws(()=>db.sqlite.prepare("UPDATE scheduler_safety_audit SET code='ALTERED' WHERE id=1").run(),/Immutable/)
  const page=safety.listAudit(scope.ownerId,2)
  const prior=safety.listAudit(scope.ownerId,2,Number(page[1]?.id))
  assert.ok(Number(prior[0]?.id)<Number(page[1]?.id))
})
