import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openGhostBotDatabase} from '../apps/daemon/src/db/client.ts'
import {seedInitialBotsIfNeeded} from '../apps/daemon/src/db/seed.ts'
import {ResetResumeService} from '../apps/daemon/src/execution/reset-resume.ts'
const arm=(service:ResetResumeService,id:string)=>service.arm(id,service.status(id).armToken)
test('mock reset requires exact structured exhaustion, arms explicitly, consumes once durably, cancels changed config or restart',async()=>{
  const root=await mkdtemp(join(tmpdir(),'reset-fixture-'));const db=await openGhostBotDatabase(root)
  let now=Date.parse('2026-12-26T00:00:00Z'),calls=0
  try{
    seedInitialBotsIfNeeded(db);const sql=db.sqlite
    sql.prepare("UPDATE agents SET permission_mode='read-only' WHERE id='developer'").run()
    const add=(id:string)=>{
      const stamp=new Date(now).toISOString(),resetAt=new Date(now+60_000).toISOString()
      const bot=sql.prepare("SELECT model_id,effort,workspace_path,instructions,updated_at FROM agents WHERE id='developer'").get()!
      sql.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES (?,'developer','local','mock-offline','Source',?,?)").run(id,stamp,stamp)
      sql.prepare(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,error_json,started_at,created_at)
        VALUES (?,?, 'developer',?,'mock-offline',?,?,'read-only',?,'failed',?,?,?)`).run('run-'+id,id,id,bot.model_id,bot.effort,JSON.stringify({botId:'developer',runtimeId:'mock-offline',modelId:bot.model_id,effort:bot.effort,permissionMode:'read-only',isMock:true,workspacePath:bot.workspace_path,instructions:bot.instructions,botRevision:bot.updated_at,accountKey:null,projectId:null,projectGeneration:null}),JSON.stringify({code:'MOCK_QUOTA_EXHAUSTED'}),stamp,stamp)
      sql.prepare("INSERT INTO run_events VALUES (?, ?,1,'mock.limit.exhausted','usage.updated',?,?)").run('event-'+id,'run-'+id,JSON.stringify({source:'mock-provider',resetAt,exhausted:true,fixtureOutcome:'success',observedAt:stamp,runId:'run-'+id,sessionId:id,agentId:'developer',runtimeId:'mock-offline',accountId:'local'}),stamp)
    }
    const service=new ResetResumeService(db,true,async()=>{calls++},()=>now)
    add('one');assert.equal(service.status('one').state,'off');await service.tick();assert.equal(calls,0)
    assert.equal(arm(service,'one').state,'armed');now+=59_000;await service.tick();assert.equal(calls,0)
    now+=1000;await Promise.all([service.tick(),service.tick(),service.tick()]);assert.equal(calls,1)
    assert.equal(service.status('one').state,'consumed');assert.equal(arm(service,'one').state,'consumed')
    add('two');arm(service,'two');sql.prepare("UPDATE agents SET updated_at='later',model_id='other' WHERE id='developer'").run()
    now+=60_000;await service.tick();assert.equal(service.status('two').state,'cancelled');assert.equal(calls,1)
    add('three');arm(service,'three');const restarted=new ResetResumeService(db,true,async()=>{calls++},()=>now)
    now+=60_000;await restarted.tick();assert.equal(restarted.status('three').state,'cancelled');assert.equal(calls,1)
    add('changed-before-arm');sql.prepare("UPDATE agents SET updated_at='changed-again' WHERE id='developer'").run()
    assert.equal(arm(service,'changed-before-arm').state,'hidden')
    add('four');const live=new ResetResumeService(db,false,async()=>{calls++},()=>now);assert.equal(arm(live,'four').state,'locked')
    now+=60000;await live.tick();assert.equal(calls,1)
  }finally{db.close();await rm(root,{recursive:true,force:true})}
})

test('real orchestrator mock fixture supplies typed reset and sends fixed continuation only once', async()=>{
  const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
  const {RuntimeRegistry}=await import('../apps/daemon/src/runtime/registry.ts')
  const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
  const root=await mkdtemp(join(tmpdir(),'reset-native-'));const db=await openGhostBotDatabase(root)
  let now=Date.now()
  const orchestrator=new RunOrchestrator(db,{runtimeRegistry:new RuntimeRegistry({runtimeMode:'mock'}),resetResumeNow:()=>now})
  try{
    seedInitialBotsIfNeeded(db)
    const session=new SessionRepository(db).createSession({agentId:'developer'})
    const orig=await orchestrator.startRun({sessionId:session.id,idempotencyKey:'fixture-once',text:'mock-limit-reset'})
    for(let i=0;i<100&&orchestrator.getRun(orig.run.id).status!=='failed';i++)await new Promise(r=>setTimeout(r,20))
    assert.equal(orchestrator.getRun(orig.run.id).error?.code,'MOCK_QUOTA_EXHAUSTED')
    let calls=0
    const service=new ResetResumeService(db,true,async(identity,lease)=>{
      calls++
      const run=await orchestrator.startRun({sessionId:identity.sessionId,idempotencyKey:lease,text:'Continue from the previous request.',resetResumeFingerprint:identity.fingerprint})
      assert.ok(['running','consumed'].includes(service.cancel(session.id).state))
      return run.run.id
    },()=>now)
    const initial=service.status(session.id)
    assert.equal(initial.state,'off');assert.ok(initial.resetAt)
    assert.equal(arm(service,session.id).state,'armed')
    now=Date.parse(initial.resetAt)
    await Promise.all([service.tick(),service.tick()])
    const result=service.status(session.id)
    assert.ok(['running','consumed'].includes(result.state));assert.ok(result.runId);assert.equal(calls,1)
    for(let i=0;i<100&&!['completed','failed'].includes(orchestrator.getRun(result.runId).status);i++)await new Promise(r=>setTimeout(r,20))
    assert.equal(orchestrator.getRun(result.runId).status,'completed')
    assert.equal(service.status(session.id).state,'consumed')
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM runs WHERE session_id=?').get(session.id)?.n,2)
    await service.tick();assert.equal(calls,1)
    db.sqlite.prepare("UPDATE sessions SET archived_at=? WHERE id=?").run(new Date(now).toISOString(),session.id)
    assert.equal(service.status(session.id).state,'hidden')
  }finally{await orchestrator.stop();db.close();await rm(root,{recursive:true,force:true})}
})

test('a distinct later verified reset re-arms; missing timestamps, user messages and backward clock fail closed',async()=>{
  const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
  const {RuntimeRegistry}=await import('../apps/daemon/src/runtime/registry.ts')
  const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
  const root=await mkdtemp(join(tmpdir(),'reset-next-'));const db=await openGhostBotDatabase(root)
  let now=Date.now()
  const orchestrator=new RunOrchestrator(db,{runtimeRegistry:new RuntimeRegistry({runtimeMode:'mock'}),resetResumeNow:()=>now})
  try{
    seedInitialBotsIfNeeded(db);const session=new SessionRepository(db).createSession({agentId:'developer'})
    let calls=0
    const service=new ResetResumeService(db,true,async()=>{calls++;throw new Error('uncertain')},()=>now)
    const fail=async(id:string)=>{
      const run=(await orchestrator.startRun({sessionId:session.id,idempotencyKey:id,text:'mock-limit-reset'})).run
      for(let i=0;i<100&&orchestrator.getRun(run.id).status!=='failed';i++)await new Promise(r=>setTimeout(r,20))
      assert.equal(orchestrator.getRun(run.id).status,'failed');return run
    }
    const first=await fail('first')
    const reset=service.status(session.id).resetAt!;assert.ok(reset)
    assert.equal(arm(service,session.id).state,'armed')
    now=Date.parse(reset);await service.tick()
    assert.equal(service.status(session.id).state,'error');assert.equal(calls,1)
    await service.tick();assert.equal(calls,1)
    const next=await fail('later')
    const later=new Date(now+60000).toISOString()
    db.sqlite.prepare("UPDATE run_events SET payload_json=json_set(payload_json,'$.resetAt',?) WHERE run_id=? AND event_key='mock.limit.exhausted'").run(later,next.id)
    assert.notEqual(next.id,first.id)
    assert.equal(service.status(session.id).state,'off')
    assert.equal(arm(service,session.id).state,'armed')
    now-=100;await service.tick();assert.equal(service.status(session.id).state,'cancelled')
    now+=100
    // Explicit rearm, then simulate typing cancellation.
    assert.equal(arm(service,session.id).state,'armed');service.cancel(session.id);now=Date.parse(later);await service.tick()
    assert.equal(calls,1);assert.equal(service.status(session.id).state,'cancelled')
    const third=await fail('unknown')
    db.sqlite.prepare("UPDATE run_events SET payload_json=json_set(payload_json,'$.resetAt','tomorrow') WHERE run_id=? AND event_key='mock.limit.exhausted'").run(third.id)
    assert.notEqual(arm(service,session.id).state,'armed')
  }finally{await orchestrator.stop();db.close();await rm(root,{recursive:true,force:true})}
})

test('cancellation after reservation but before native start prevents dispatch without refunding reset',async()=>{
  const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
  const {RuntimeRegistry}=await import('../apps/daemon/src/runtime/registry.ts')
  const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
  const root=await mkdtemp(join(tmpdir(),'reset-race-'));const db=await openGhostBotDatabase(root)
  let barrier:(()=>void)|undefined
  let now=Date.now()
  const orchestrator=new RunOrchestrator(db,{runtimeRegistry:new RuntimeRegistry({runtimeMode:'mock'}),resetResumeNow:()=>now,onBeforeTransactionInStartRun:()=>barrier?.()})
  try{
    seedInitialBotsIfNeeded(db);const session=new SessionRepository(db).createSession({agentId:'developer'})
    const failed=(await orchestrator.startRun({sessionId:session.id,idempotencyKey:'fixture',text:'mock-limit-reset'})).run
    for(let i=0;i<100&&orchestrator.getRun(failed.id).status!=='failed';i++)await new Promise(r=>setTimeout(r,20))
    const service=new ResetResumeService(db,true,async(identity,lease)=>{
      await orchestrator.startRun({sessionId:identity.sessionId,idempotencyKey:lease,text:'Continue from the previous request.',resetResumeFingerprint:identity.fingerprint})
    },()=>now)
    const reset=service.status(session.id).resetAt!;assert.ok(reset)
    arm(service,session.id);barrier=()=>{service.cancel(session.id,'Draft edited')}
    now=Date.parse(reset);await service.tick()
    assert.equal(service.status(session.id).state,'cancelled')
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM runs WHERE session_id=?').get(session.id)?.n,1)
    now-=100;assert.equal(arm(service,session.id).state,'consumed')
  }finally{await orchestrator.stop();db.close();await rm(root,{recursive:true,force:true})}
})

test('reset intent control is absent on TCP even with the daemon bearer token',async()=>{
 const {GhostBotDaemon}=await import('../apps/daemon/src/server.ts')
 const {randomUUID}=await import('node:crypto')
 const root=await mkdtemp(join(tmpdir(),'reset-tcp-')),token=randomUUID()
 const daemon=new GhostBotDaemon({authToken:token,dataDir:root,runtimeMode:'mock'})
 try {
   const {address}=await daemon.start()
   for(const action of ['status','arm','cancel']){
     const res=await fetch(address+'/reset-resume',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({sessionId:'none',action})})
     assert.equal(res.status,404);await res.json()
   }
 }finally{await daemon.stop();await rm(root,{recursive:true,force:true})}
})

test('B3 rejects private binding, forged run identity, stale offer, and ordinary reserved lease namespace',async()=>{
  const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
  const {RuntimeRegistry}=await import('../apps/daemon/src/runtime/registry.ts')
  const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
  const {resetIdentity}=await import('../apps/daemon/src/execution/reset-resume.ts')
  const root=await mkdtemp(join(tmpdir(),'reset-authority-'));const db=await openGhostBotDatabase(root)
  const orchestrator=new RunOrchestrator(db,{runtimeRegistry:new RuntimeRegistry({runtimeMode:'mock'})})
  try{
    seedInitialBotsIfNeeded(db)
    const session=new SessionRepository(db).createSession({agentId:'developer'})
    const failed=(await orchestrator.startRun({sessionId:session.id,idempotencyKey:'fixture-authority',text:'mock-limit-reset'})).run
    for(let i=0;i<100&&orchestrator.getRun(failed.id).status!=='failed';i++)await new Promise(r=>setTimeout(r,20))
    assert.equal(orchestrator.getRun(failed.id).status,'failed')
    const dbq=db.sqlite
    assert.ok(resetIdentity(db,session.id))
    const time=new Date().toISOString()
    dbq.prepare("INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?)").run('teams.session-binding:fixture',JSON.stringify(session.id),time)
    assert.equal(resetIdentity(db,session.id),null)
    dbq.prepare("DELETE FROM settings WHERE key='teams.session-binding:fixture'").run()
    const original=String(dbq.prepare('SELECT config_snapshot_json FROM runs WHERE id=?').get(failed.id)?.config_snapshot_json)
    for(const patch of [{botId:'chief'},{isMock:false},{handoffSummary:true}]){
      dbq.prepare('UPDATE runs SET config_snapshot_json=? WHERE id=?').run(JSON.stringify({...JSON.parse(original),...patch}),failed.id)
      assert.equal(resetIdentity(db,session.id),null)
    }
    dbq.prepare('UPDATE runs SET config_snapshot_json=? WHERE id=?').run(original,failed.id)
    let calls=0
    const service=new ResetResumeService(db,true,async()=>{calls++})
    const first=service.status(session.id)
    assert.ok(first.armToken)
    service.cancel(session.id)
    assert.notEqual(service.arm(session.id,first.armToken).state,'armed')
    const fresh=service.status(session.id)
    assert.ok(fresh.armToken);assert.notEqual(fresh.armToken,first.armToken)
    assert.equal(service.arm(session.id,fresh.armToken).state,'armed')
    service.cancel(session.id)
    await assert.rejects(orchestrator.startRun({sessionId:session.id,idempotencyKey:'reset-resume.consumed:'+'a'.repeat(64),text:'Not authorized'}),/automatic|reserved|continuation/i)
    assert.equal(calls,0)
    assert.equal(dbq.prepare('SELECT count(*) n FROM runs WHERE session_id=?').get(session.id)?.n,1)
  }finally{await orchestrator.stop();db.close();await rm(root,{recursive:true,force:true})}
})

test('B3 durable receipt distinguishes admitted active and failed continuation; no retry or corrupted rearm',async()=>{
  const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
  const {RuntimeRegistry}=await import('../apps/daemon/src/runtime/registry.ts')
  const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
  const root=await mkdtemp(join(tmpdir(),'reset-error-'));const db=await openGhostBotDatabase(root)
  let now=Date.now()
  const orchestrator=new RunOrchestrator(db,{runtimeRegistry:new RuntimeRegistry({runtimeMode:'mock'}),resetResumeNow:()=>now})
  try{
    seedInitialBotsIfNeeded(db);const sessions=new SessionRepository(db),session=sessions.createSession({agentId:'developer'})
    let calls=0
    const service=new ResetResumeService(db,true,async(identity,lease)=>{
      calls++;return (await orchestrator.startRun({sessionId:identity.sessionId,idempotencyKey:lease,text:'Continue from the previous request.',resetResumeFingerprint:identity.fingerprint})).run.id
    },()=>now)
    const fail=async(id:string,text='mock-limit-reset-error')=>{
      const run=(await orchestrator.startRun({sessionId:id,idempotencyKey:'fixture-'+id,text})).run
      for(let i=0;i<100&&orchestrator.getRun(run.id).status!=='failed';i++)await new Promise(r=>setTimeout(r,20))
      assert.equal(orchestrator.getRun(run.id).status,'failed')
    }
    await fail(session.id)
    const at=service.status(session.id).resetAt!;assert.ok(at)
    assert.equal(arm(service,session.id).state,'armed')
    now=Date.parse(at);await service.tick()
    const running=service.status(session.id)
    assert.equal(running.state,'running');assert.ok(running.runId)
    for(let i=0;i<150&&orchestrator.getRun(running.runId).status!=='failed';i++)await new Promise(r=>setTimeout(r,20))
    assert.equal(orchestrator.getRun(running.runId).status,'failed')
    assert.equal(service.status(session.id).state,'error');await service.tick();assert.equal(calls,1)
    assert.equal(db.sqlite.prepare('SELECT count(*) n FROM runs WHERE session_id=?').get(session.id)?.n,2)
    const other=sessions.createSession({agentId:'developer'});await fail(other.id,'mock-limit-reset')
    assert.equal(arm(service,other.id).state,'armed')
    const finish=service.beginBotMutation('developer')
    assert.equal(service.status(other.id).state,'cancelled')
    assert.equal(service.status(other.id).armToken,undefined)
    finish()
    db.sqlite.prepare('UPDATE settings SET value_json=? WHERE key=?').run('{"state":"armed"}','reset-resume.intent:'+other.id)
    assert.equal(service.status(other.id).state,'error')
    assert.notEqual(arm(service,other.id).state,'armed')
    await service.tick();assert.equal(calls,1)
  }finally{await orchestrator.stop();db.close();await rm(root,{recursive:true,force:true})}
})

test('B3 native project generation change and wall rollback after lease deny admission without refund',async()=>{
  const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
  const {RuntimeRegistry}=await import('../apps/daemon/src/runtime/registry.ts')
  const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
  const {ProjectRegistry}=await import('../apps/daemon/src/projects/registry.ts')
  const {mkdir}=await import('node:fs/promises')
  const root=await mkdtemp(join(tmpdir(),'reset-project-clock-'));const db=await openGhostBotDatabase(join(root,'state'))
  const project=join(root,'project');await mkdir(project);const registry=new ProjectRegistry(db)
  let now=Date.now(),barrier:(()=>void)|undefined,attempted=0
  const orchestrator=new RunOrchestrator(db,{runtimeRegistry:new RuntimeRegistry({runtimeMode:'mock'}),resetResumeNow:()=>now,onBeforeTransactionInStartRun:()=>barrier?.()})
  try{
    seedInitialBotsIfNeeded(db)
    const reg=await registry.register(project)
    db.sqlite.prepare('UPDATE agents SET project_id=?,workspace_path=? WHERE id=?').run(reg.projectId,project,'developer')
    const sessions=new SessionRepository(db)
    const service=new ResetResumeService(db,true,async(identity,lease)=>{
      attempted++;return (await orchestrator.startRun({sessionId:identity.sessionId,idempotencyKey:lease,text:'Continue from the previous request.',resetResumeFingerprint:identity.fingerprint})).run.id
    },()=>now)
    const source=async()=>{
      const session=sessions.createSession({agentId:'developer'})
      const run=(await orchestrator.startRun({sessionId:session.id,idempotencyKey:'fixture-'+session.id,text:'mock-limit-reset'})).run
      for(let i=0;i<100&&orchestrator.getRun(run.id).status!=='failed';i++)await new Promise(r=>setTimeout(r,20))
      assert.equal(orchestrator.getRun(run.id).status,'failed')
      return session.id
    }
    const first=await source()
    assert.equal(arm(service,first).state,'armed');const time=service.status(first).resetAt!
    db.sqlite.prepare('UPDATE workspace_projects SET generation=? WHERE id=?').run('changed-generation',reg.projectId)
    now=Date.parse(time);await service.tick();assert.equal(service.status(first).state,'cancelled');assert.equal(attempted,0)
    now=Date.now()
    const second=await source();assert.equal(arm(service,second).state,'armed')
    const reset=service.status(second).resetAt!
    now=Date.parse(reset);barrier=()=>{now-=1}
    await service.tick();assert.equal(attempted,1)
    assert.equal(db.sqlite.prepare('SELECT count(*) n FROM runs WHERE session_id=?').get(second)?.n,1)
    assert.equal(service.status(second).state,'error')
    now=Date.parse(reset)+1;barrier=undefined;await service.tick();assert.equal(attempted,1)
  }finally{await orchestrator.stop();registry.stop();db.close();await rm(root,{recursive:true,force:true})}
})
