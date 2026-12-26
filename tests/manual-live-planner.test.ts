import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {openGhostBotDatabase} from '../apps/daemon/src/db/client.ts'
import {ProjectRegistry} from '../apps/daemon/src/projects/registry.ts'
import {BotRepository} from '../apps/daemon/src/bots/repository.ts'
import {SessionRepository} from '../apps/daemon/src/sessions/repository.ts'
import {RunOrchestrator} from '../apps/daemon/src/execution/orchestrator.ts'
import {RuntimePolicyBroker} from '../apps/daemon/src/runtime/policy-broker.ts'
import {TeamMemberRoutingService} from '../apps/daemon/src/teams/member-routing.ts'
import {TeamsExecutionBridge} from '../apps/daemon/src/teams/execution-bridge.ts'
import {TeamsService} from '../apps/daemon/src/teams/service.ts'
import {IsolatedTextTerminationUncertain,type IsolatedTextRuntime} from '../packages/runtime-adapters/isolated-text.ts'

test('manual-live-style planner uses only fake transport, one consent, bounded code, reviewed worker Run and no automatic retry',async()=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-manual-planner-')),project=join(root,'project')
  await mkdir(project)
  await writeFile(join(project,'code.ts'),'export const safeFixture = 1\n')
  await writeFile(join(project,'private.ts'),'const sample = "password is fixture"')
  const db=await openGhostBotDatabase(join(root,'data')),registry=new ProjectRegistry(db)
  try{
    const {projectId}=await registry.register(project),now=new Date().toISOString()
    for(const bot of ['lead','worker'])db.sqlite.prepare(
      `INSERT INTO agents(id,name,description,avatar_json,instructions,runtime_id,model_id,effort,workspace_path,permission_mode,created_at,updated_at,project_id)
      VALUES (?,?,'','{}','','antigravity-acp','fixture-model','medium',?,'read-only',?,?,?)`
    ).run(bot,bot,project,now,now,projectId)
    const bots=new BotRepository(db)
    let account='fixture-account',uncertain=false,modelCalls=0,payload=''
    const fake:IsolatedTextRuntime={
      async prepareIsolatedText(modelId,effort){return {runtimeId:'antigravity-acp',accountFingerprint:account,modelId,effort,tier:'Fixture personal plan',policyVersion:'fixture-v1'}},
      async runIsolatedText(binding,text,signal,revalidate){
        signal.throwIfAborted();await revalidate()
        assert.equal(binding.accountFingerprint,account)
        modelCalls++;payload=text
        if(uncertain)throw new IsolatedTextTerminationUncertain()
        return JSON.stringify({summary:'Fixture plan',tasks:[{planKey:'inspect',assignedBotId:'worker',prompt:'Inspect code'},{planKey:'lead_synthesis',assignedBotId:'lead',prompt:'Summarize',dependsOn:['inspect']}]})
      },
    }
    const memberRouting=new TeamMemberRoutingService(db,bots,async()=>[{runtimeId:'antigravity-acp',accountId:'antigravity:personal',models:[{id:'fixture-model',label:'Fixture',efforts:['medium']}]}])
    const bridge=new TeamsExecutionBridge({dbHandle:db,botRepo:bots,sessionRepo:new SessionRepository(db),orchestrator:new RunOrchestrator(db),policyBroker:new RuntimePolicyBroker(),
      memberRouting,getRuntimeGeneration:()=>7,getIsolatedTextRuntime:()=>fake,
      getRuntimeState:()=>({runtimeMode:'codex',codexVersion:null,authMethod:'none',accountId:null})})
    const service=new TeamsService(db,bots,bridge,()=>registry)
    const group=service.createTeam({name:'Fixture group',leadBotId:'lead',memberBotIds:['lead','worker'],projectId})
    const count=()=>db.sqlite.prepare('SELECT count(*) n FROM runs').get()?.n
    await assert.rejects(service.generatePlan(group.id,'Read source'),/live planning/i)
    const cancelled=await service.prepareLivePlan(group.id,'Read source')
    assert.deepEqual([cancelled.estimatedReplies,cancelled.maxAttempts,cancelled.files],[1,1,['code.ts']])
    assert.equal(service.cancelLivePlan(group.id,cancelled.consentId).cancelled,true)
    await assert.rejects(service.runLivePlan(group.id,'Read source',cancelled.consentId))
    assert.equal(modelCalls,0)
    const changed=await service.prepareLivePlan(group.id,'Read source')
    await writeFile(join(project,'code.ts'),'export const safeFixture = 2\n')
    await assert.rejects(service.runLivePlan(group.id,'Read source',changed.consentId))
    assert.equal(modelCalls,0)
    const receipt=await service.prepareLivePlan(group.id,'Read source')
    const draft=await service.runLivePlan(group.id,'Read source',receipt.consentId)
    assert.equal(draft.source,'manual-live');assert.equal(modelCalls,1);assert.equal(count(),0)
    assert.match(payload,/safeFixture = 2/);assert.doesNotMatch(payload,/private\.ts|password is fixture/)
    assert.equal(await readFile(join(project,'code.ts'),'utf8'),'export const safeFixture = 2\n')
    await assert.rejects(service.runLivePlan(group.id,'Read source',receipt.consentId))
    const review=await service.reviewGeneratedPlan(group.id,'Read source',draft.draftId,draft.plan)
    assert.deepEqual([review.estimatedReplies,review.maxReplyAttempts],[2,2])
    const run={teamId:group.id,goal:'Read source',plan:draft.plan,idempotencyKey:'explicit-manual-fixture',generatedConfirmation:{draftId:draft.draftId,confirmationId:review.confirmationId}}
    account='changed'
    await assert.rejects(service.startTeamRun(run))
    assert.equal(count(),0)
    account='fixture-account'
    await assert.rejects(service.startTeamRun(run),/native worker account binding/i)
    assert.equal(db.sqlite.prepare('SELECT count(*) n FROM team_runs').get()?.n,0,'no live generated parent or worker until exact native binding')
    assert.equal(count(),0)
    uncertain=true
    const last=await service.prepareLivePlan(group.id,'Read source')
    await assert.rejects(service.runLivePlan(group.id,'Read source',last.consentId),/termination/i)
    const calls=modelCalls
    await assert.rejects(service.prepareLivePlan(group.id,'Read source'),/prior planner/i)
    assert.equal(modelCalls,calls)
  }finally{registry.stop();db.close();await rm(root,{recursive:true,force:true})}
})
