import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {IsolatedTextTerminationUncertain,type IsolatedTextRuntime} from '../packages/runtime-adapters/isolated-text.ts'
import {openGhostBotDatabase} from '../apps/daemon/src/db/client.ts'
import {ProjectRegistry} from '../apps/daemon/src/projects/registry.ts'
import {SettingsRepository} from '../apps/daemon/src/settings/repository.ts'
import {MemoryService} from '../apps/daemon/src/memory/service.ts'
import {BotRepository} from '../apps/daemon/src/bots/repository.ts'
import {TeamsService} from '../apps/daemon/src/teams/service.ts'
import {TeamMemberRoutingService} from '../apps/daemon/src/teams/member-routing.ts'
import {GroupDecisionService,DecisionLedger,collectDecision,decisionGroupDigest} from '../apps/daemon/src/teams/group-decision.ts'
import {durableDecisionJournal,confirmedDecisionMemory} from '../apps/daemon/src/teams/decision-journal.ts'
import {RegisteredDecisionAuthority} from '../apps/daemon/src/teams/decision-authority.ts'
import {RegisteredLiveDecisionAdmission,reserveDecisionExecution} from '../apps/daemon/src/teams/live-decision.ts'
import {IsolatedExecutionBlocked} from '../apps/daemon/src/teams/isolated-execution-admission.ts'

async function fixture(){
  const root=await mkdtemp(join(tmpdir(),'ghost-live-decision-')),project=join(root,'project')
  await mkdir(project)
  const db=await openGhostBotDatabase(join(root,'data'))
  const registry=new ProjectRegistry(db), memory=new MemoryService(db,new SettingsRepository(db)),bots=new BotRepository(db)
  const {projectId}=await registry.register(project),now=new Date().toISOString()
  for(const [id,runtime,model] of [['lead','antigravity-acp','lead-model'],['worker','antigravity-acp','worker-model'],['missing','codex','unavailable-model']])
    db.sqlite.prepare(`INSERT INTO agents(id,name,description,instructions,avatar_json,runtime_id,model_id,effort,workspace_path,project_id,permission_mode,created_at,updated_at) VALUES(?,?,'','','{}',?,?,'medium',?,?,'read-only',?,?)`)
      .run(id,id,runtime,model,project,projectId,now,now)
  const team=new TeamsService(db,bots,{} as never).createTeam({name:'Native fake group',leadBotId:'lead',memberBotIds:['lead','worker','missing'],projectId})
  const memberRouting=new TeamMemberRoutingService(db,bots,async()=>[{runtimeId:'antigravity-acp',accountId:'antigravity:personal',models:['lead-model','worker-model'].map(id=>({id,label:id,efforts:['medium']}))}])
  const authority=new RegisteredDecisionAuthority(db,memory,()=>false,true)
  const calls:{model:string;text:string}[]=[]
  const state={profile:'fake-profile',generation:1,metadata:0,drift:false,uncertain:false,invalidWorker:false,invalidLead:false}
  const runtime:IsolatedTextRuntime={
    async prepareIsolatedText(modelId,effort,signal){signal?.throwIfAborted();state.metadata++;return {runtimeId:'antigravity-acp',accountFingerprint:state.profile,modelId,effort,policyVersion:'fake-v1',tier:'personal'}},
    async runIsolatedText(binding,text,signal,revalidate){
      if(state.drift)state.profile='changed-profile'
      await revalidate();signal.throwIfAborted()
      calls.push({model:binding.modelId,text})
      if(state.uncertain)throw new IsolatedTextTerminationUncertain()
      await revalidate()
      if(text.startsWith('Independent text-only lead'))return state.invalidLead?JSON.stringify({winner:'A'}):JSON.stringify({agreements:'Both value correctness',differences:'Different paths',uncertainties:'Missing member'})
      return JSON.stringify({choice:binding.modelId==='lead-model'?'A':'B',reason:state.invalidWorker&&binding.modelId==='worker-model'?'mật khẩu: synthetic secret':'Safe '+binding.modelId})
    },
  }
  const admission=new RegisteredLiveDecisionAdmission({db,memberRouting,enabled:()=>true,runtime:()=>runtime,generation:()=>state.generation,activeProfile:()=>state.profile})
  const service=()=>new GroupDecisionService(authority,new DecisionLedger(durableDecisionJournal(db)),undefined,admission)
  const query={teamId:team.id,discussionId:null,question:'What design should we use?'}
  const pending=()=>db.sqlite.prepare("SELECT key FROM settings WHERE key LIKE 'teams.isolated-planner.pending:%' OR key LIKE 'teams.isolated-worker.pending:%'").all()
  const scope=()=>authority.resolve(team.id,null)
  return {root,db,registry,memory,team,service,query,calls,state,pending,scope,async close(){registry.stop();memory.close();db.close();await rm(root,{recursive:true,force:true})}}
}

test('A8 fake live transports require exact native N+1, serial independent context, actual lead output and scoped local notices',async()=>{
  const f=await fixture()
  try{
    const service=f.service()
    await assert.rejects(service.prepare({...f.query,question:'q'.repeat(1800)}),/question too long/)
    assert.equal(f.state.metadata,0)
    const prep=await service.prepare(f.query)
    assert.equal(prep.replies,4)
    assert.equal(prep.routes?.filter(x=>x.label).length,2)
    assert.equal(f.calls.length,0)
    assert.deepEqual(f.pending(),[])
    await assert.rejects(service.collect({...f.query,token:prep.token!,approvedReplies:3}),/consent/)
    assert.equal(f.calls.length,0)
    const result=await service.collect({...f.query,token:prep.token!,approvedReplies:4})
    assert.equal(f.calls.length,3)
    assert.deepEqual(f.calls.map(x=>x.model),['lead-model','worker-model','lead-model'])
    for(const call of f.calls.slice(0,2)){
      const payload=JSON.parse(call.text.slice(call.text.indexOf('\n')+1))
      assert.deepEqual(payload,{question:f.query.question})
    }
    const synthesis=JSON.parse(f.calls[2]!.text.slice(f.calls[2]!.text.indexOf('\n')+1))
    assert.equal(synthesis.outcomes.length,2)
    assert.deepEqual(synthesis.missing,['missing'])
    assert.match(result.result.summary!,/Agreements: Both value correctness/)
    assert.deepEqual(result.result.missing,['missing'])
    assert.deepEqual(f.pending(),[])
    assert.equal(f.db.sqlite.prepare('SELECT count(*) n FROM memories').get()?.n,0)
    await assert.rejects(service.collect({...f.query,token:prep.token!,approvedReplies:4}),/consent/)
    const receipt=await service.choose({...f.query,scope:result.scope,ticket:result.ticket!,botId:'worker'})
    assert.deepEqual(receipt?.recipientBotIds,['lead','worker','missing'])
    const scope=await f.scope(), group=decisionGroupDigest(scope)
    for(const botId of scope.members)assert.equal(confirmedDecisionMemory(f.db,group,scope.workspaceId,scope.members,botId)[0]?.memoryId,receipt?.memoryId)
    assert.deepEqual(confirmedDecisionMemory(f.db,group,scope.workspaceId,scope.members,'outsider'),[])
    assert.deepEqual(confirmedDecisionMemory(f.db,group,scope.workspaceId,['lead'],'worker'),[])
    assert.equal(f.calls.length,3)
    await service.undo({...f.query,scope:result.scope,ticket:result.ticket!})
    assert.deepEqual(confirmedDecisionMemory(f.db,group,scope.workspaceId,scope.members,'lead'),[])
    assert.equal(f.calls.length,3)
  }finally{await f.close()}
})

test('A8 fake account drift before exact native prompt aborts group without a fallback',async()=>{
  const f=await fixture()
  try{
    const service=f.service(),prep=await service.prepare(f.query)
    f.state.drift=true
    await assert.rejects(service.collect({...f.query,token:prep.token!,approvedReplies:4}),/route changed/i)
    assert.equal(f.calls.length,0)
    assert.deepEqual(f.pending(),[])
  }finally{await f.close()}
})

test('A8 unknown native shutdown retains global journal and blocks restart/A7-compatible admission',async()=>{
  const f=await fixture()
  try{
    const service=f.service(),prep=await service.prepare(f.query)
    f.state.uncertain=true
    await assert.rejects(service.collect({...f.query,token:prep.token!,approvedReplies:4}),IsolatedTextTerminationUncertain)
    assert.equal(f.calls.length,1)
    assert.equal(f.pending().length,1)
    await assert.rejects(f.service().prepare(f.query),IsolatedExecutionBlocked)
    assert.equal(f.calls.length,1)
    assert.throws(()=>reserveDecisionExecution(f.db,{teamId:f.team.id,discussionId:null,projectId:'p',workspaceId:'w',generation:'g',leader:'lead',members:['lead','worker']},'a1a1a1a1-1234-4321-8123-123412341234'),IsolatedExecutionBlocked)
  }finally{await f.close()}
})

test('A8 known invalid candidate omitted from lead; malformed lead never fabricated',async()=>{
  const f=await fixture()
  try{
    f.state.invalidWorker=true;f.state.invalidLead=true
    const service=f.service(),prep=await service.prepare(f.query)
    const result=await service.collect({...f.query,token:prep.token!,approvedReplies:4})
    assert.equal(f.calls.length,3)
    assert.deepEqual(result.result.missing,['worker','missing'])
    assert.doesNotMatch(f.calls[2]!.text,/synthetic secret/)
    assert.equal(result.result.summary,null)
    assert.equal(result.result.outcomes.length,1)
  }finally{await f.close()}
})

test('A8 finite token limit and existing A7 pending marker fail before live metadata or prompt',async()=>{
  const f=await fixture()
  try{
    f.db.sqlite.prepare("UPDATE teams SET bounds_json=json_set(bounds_json,'$.maxTokens',1000) WHERE id=?").run(f.team.id)
    await assert.rejects(f.service().prepare(f.query),/token limit/)
    assert.equal(f.state.metadata,0)
    f.db.sqlite.prepare("UPDATE teams SET bounds_json=json_set(bounds_json,'$.maxTokens',0) WHERE id=?").run(f.team.id)
    f.db.sqlite.prepare("INSERT INTO settings(key,value_json,updated_at) VALUES('teams.isolated-worker.pending:fixture','{}',?)").run(new Date().toISOString())
    await assert.rejects(f.service().prepare(f.query),IsolatedExecutionBlocked)
    assert.equal(f.state.metadata,0)
    assert.equal(f.calls.length,0)
  }finally{await f.close()}
})

test('A8 timeout race preserves native uncertainty that settles during cleanup grace',async()=>{
  const calls:string[]=[]
  await assert.rejects(collectDecision({question:'Safe',members:['lead','worker'],leader:'lead',approvedReplies:3},{
    async answer({botId},signal){calls.push(botId);return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>setTimeout(()=>reject(new IsolatedTextTerminationUncertain()),5),{once:true}))},
    async summarize(){calls.push('summary');return 'Never'}
  },undefined,{timeoutMs:20,cancelGraceMs:100},1),IsolatedTextTerminationUncertain)
  assert.deepEqual(calls,['lead'])
})

test('Decision exact reservation disagreement retains quarantine for A7 and future Decision',async()=>{
  const f=await fixture()
  try{
    const token='a1a1a1a1-1234-4321-8123-123412341234',scope=await f.scope()
    const lease=reserveDecisionExecution(f.db,scope,token)
    const key='teams.isolated-planner.pending:decision:'+token
    f.db.sqlite.prepare('DELETE FROM settings WHERE key=?').run(key)
    assert.throws(()=>lease.release(),IsolatedTextTerminationUncertain)
    assert.equal(f.pending().length,1,'missing expected journal still creates reconciliation quarantine')
    await assert.rejects(f.service().prepare(f.query),IsolatedExecutionBlocked)
    assert.equal(f.calls.length,0)
  }finally{await f.close()}
})

test('A8 healthy global contention consumes Run without prompt, then new review works after exact release',async()=>{
  const f=await fixture()
  try{
    const service=f.service(),prep=await service.prepare(f.query),scope=await f.scope()
    const lease=reserveDecisionExecution(f.db,scope,'a1a1a1a1-1234-4321-8123-123412341234')
    await assert.rejects(service.collect({...f.query,token:prep.token!,approvedReplies:4}),IsolatedExecutionBlocked)
    assert.equal(f.calls.length,0)
    lease.release()
    const fresh=await service.prepare(f.query)
    assert.equal(f.calls.length,0)
    const result=await service.collect({...f.query,token:fresh.token!,approvedReplies:4})
    assert.equal(result.result.outcomes.length,2)
    assert.equal(f.calls.length,3)
  }finally{await f.close()}
})
