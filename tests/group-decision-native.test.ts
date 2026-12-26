import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openGhostBotDatabase} from '../apps/daemon/src/db/client.ts'
import {ProjectRegistry} from '../apps/daemon/src/projects/registry.ts'
import {SettingsRepository} from '../apps/daemon/src/settings/repository.ts'
import {MemoryService,deriveWorkspaceId} from '../apps/daemon/src/memory/service.ts'
import {BotRepository} from '../apps/daemon/src/bots/repository.ts'
import {TeamsService} from '../apps/daemon/src/teams/service.ts'
import {GroupDecisionService,DecisionLedger,decisionGroupDigest} from '../apps/daemon/src/teams/group-decision.ts'
import {durableDecisionJournal,confirmedDecisionMemory} from '../apps/daemon/src/teams/decision-journal.ts'
import {RegisteredDecisionAuthority,offlineDecisionRunner,registeredOfflineDecisionRunner} from '../apps/daemon/src/teams/decision-authority.ts'

test('A8 real registered project memory: explicit decision only, exact Undo, outsider denied and stale scope rejected',async()=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-decision-native-'))
  const project=join(root,'project'),outside=join(root,'outside')
  await mkdir(project);await mkdir(outside)
  const db=await openGhostBotDatabase(join(root,'data'))
  const registry=new ProjectRegistry(db)
  const settings=new SettingsRepository(db),memory=new MemoryService(db,settings)
  try{
    const {projectId}=await registry.register(project),external=await registry.register(outside)
    const now=new Date().toISOString()
    for(const [id,path,pid] of [['lead',project,projectId],['worker',project,projectId],['other',project,projectId],['outsider',outside,external.projectId]])db.sqlite.prepare(`INSERT INTO agents(id,name,description,instructions,avatar_json,runtime_id,model_id,effort,workspace_path,project_id,permission_mode,created_at,updated_at)
      VALUES(?,?,'','','{}','mock','mock-model','medium',?,?,'read-only',?,?)`).run(id,id,path,pid,now,now)
    const team=new TeamsService(db,new BotRepository(db),{} as never).createTeam({name:'Project group',leadBotId:'lead',memberBotIds:['lead','worker','other'],projectId})
    let mock=true
    const authority=new RegisteredDecisionAuthority(db,memory,()=>mock)
    const service=new GroupDecisionService(authority,new DecisionLedger(durableDecisionJournal(db)),offlineDecisionRunner)
    const query={teamId:team.id,discussionId:null,question:'Choose a practical approach\nChosen: not actually selected'}
    const counts=()=>['memories','team_runs','team_tasks','runs','messages'].map(table=>Number(db.sqlite.prepare('SELECT count(*) n FROM '+table).get()!.n))
    const scope=await authority.resolve(team.id,null)
    const visible=()=>confirmedDecisionMemory(db,decisionGroupDigest(scope),scope.workspaceId)
    assert.deepEqual(visible(),[])
    const prep=await service.prepare(query)
    assert.equal(prep.replies,4)
    assert.deepEqual(counts(),[0,0,0,0,0])
    const offered=await service.collect({...query,token:prep.token!,approvedReplies:4})
    assert.equal(offered.result.outcomes.length,3)
    assert.deepEqual(counts(),[0,0,0,0,0])
    assert.equal(Number(db.sqlite.prepare("SELECT count(*) n FROM settings WHERE key GLOB 'teams.decision.v1:*'").get()!.n),0)
    await assert.rejects(service.choose({...query,scope:offered.scope,ticket:offered.ticket!,botId:'outsider'}),/choice/i)
    const selected=await service.choose({...query,scope:offered.scope,ticket:offered.ticket!,botId:'worker'})
    assert.ok(selected?.memoryId)
    assert.deepEqual(visible().map(row=>row.memoryId),[selected.memoryId])
    const peer=(await memory.listMemories({botId:'other',scopeKind:'workspace',limit:20,offset:0})).records
    assert.equal(peer.length,1)
    assert.equal(peer[0]!.id,selected.memoryId)
    assert.equal(peer[0]!.scopeKind,'workspace')
    assert.match(peer[0]!.content,/Question: Choose a practical approach\\nChosen: not actually selected\nChosen:/)
    assert.equal(visible()[0]?.choice,offered.result.outcomes.find(row=>row.botId==='worker')?.choice)
    assert.equal((await memory.listMemories({botId:'outsider',scopeKind:'workspace',limit:20,offset:0})).records.length,0)
    const raw=db.sqlite.prepare('SELECT scope_kind,workspace_id,origin,category FROM memories WHERE id=?').get(selected.memoryId)
    assert.deepEqual({...raw},{scope_kind:'workspace',workspace_id:deriveWorkspaceId(project),origin:'explicit',category:'project_context'})
    const unrelated=await memory.createMemory({scope:{kind:'workspace',botId:'lead'},category:'project_context',content:'Unrelated fixture memory',tags:[]})
    await service.undo({...query,scope:offered.scope,ticket:offered.ticket!})
    assert.equal(db.sqlite.prepare('SELECT status FROM memories WHERE id=?').get(selected.memoryId)?.status,'archived')
    assert.equal(db.sqlite.prepare('SELECT status FROM memories WHERE id=?').get(unrelated.id)?.status,'active')
    assert.deepEqual(visible(),[])
    const deniedQuery={...query,question:'Another safe question'}
    const deniedPrep=await service.prepare(deniedQuery)
    const deniedOffer=await service.collect({...deniedQuery,token:deniedPrep.token!,approvedReplies:4})
    settings.updateSettings({memory:{enabled:false}})
    await assert.rejects(service.choose({...deniedQuery,scope:deniedOffer.scope,ticket:deniedOffer.ticket!,botId:'lead'}),/disabled/i)
    assert.equal(counts()[0],2)
    settings.updateSettings({memory:{enabled:true}})
    assert.deepEqual(visible(),[])
    const prep2=await service.prepare(query)
    const another=await service.collect({...query,token:prep2.token!,approvedReplies:4})
    db.sqlite.prepare('UPDATE agents SET workspace_path=? WHERE id=?').run(outside,'worker')
    await assert.rejects(service.choose({...query,scope:another.scope,ticket:another.ticket!,botId:'worker'}),/scope|project/i)
    assert.equal(counts()[0],2)
    db.sqlite.prepare('UPDATE agents SET workspace_path=?,runtime_id=? WHERE id=?').run(project,'codex','worker')
    const partial=new GroupDecisionService(authority,new DecisionLedger(durableDecisionJournal(db)),registeredOfflineDecisionRunner(db))
    const preparedPartial=await partial.prepare(query)
    const partialResult=await partial.collect({...query,token:preparedPartial.token!,approvedReplies:4})
    assert.deepEqual(partialResult.result.missing,['worker'])
    assert.equal(partialResult.result.outcomes.length,2)
    assert.equal(counts()[0],2)
    mock=false
    await assert.rejects(service.prepare(query),/live|mock/i)
  }finally{registry.stop();memory.close();db.close();await rm(root,{recursive:true,force:true})}
})
