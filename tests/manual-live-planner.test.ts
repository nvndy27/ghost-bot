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
import {IsolatedExecutionBlocked,reserveIsolatedExecution} from '../apps/daemon/src/teams/isolated-execution-admission.ts'
import {IsolatedTextTerminationUncertain,type IsolatedTextRuntime} from '../packages/runtime-adapters/isolated-text.ts'

async function verifyManualFixture(unknownWorker:boolean,metadataOnly=false){
  const root=await mkdtemp(join(tmpdir(),'ghost-manual-planner-')),project=join(root,'project')
  await mkdir(project)
  await writeFile(join(project,'code.ts'),'export const safeFixture = 1\n')
  await writeFile(join(project,'private.ts'),'const sample = "password is fixture"')
  const db=await openGhostBotDatabase(join(root,'data')),registry=new ProjectRegistry(db)
  try{
    const {projectId}=await registry.register(project),now=new Date().toISOString()
    for(const bot of ['lead','worker','writer'])db.sqlite.prepare(
      `INSERT INTO agents(id,name,description,avatar_json,instructions,runtime_id,model_id,effort,workspace_path,permission_mode,created_at,updated_at,project_id)
      VALUES (?,?,'','{}','','antigravity-acp','fixture-model','medium',?,'read-only',?,?,?)`
    ).run(bot,bot,project,now,now,projectId)
    const bots=new BotRepository(db)
    let account='fixture-account',uncertain=false,modelCalls=0,payload='',mutateBeforeWorkerPrompt=false,holdWorker=false,secretWorker=false,workerEntered:()=>void=()=>{},metadataHold:Promise<void>|null=null,metadataEntered:()=>void=()=>{},metadataUnknown=false
    const fake:IsolatedTextRuntime={
      async prepareIsolatedText(modelId,effort,signal){if(metadataHold){metadataEntered();await metadataHold;signal?.throwIfAborted()}if(metadataUnknown)throw new IsolatedTextTerminationUncertain();return {runtimeId:'antigravity-acp',accountFingerprint:account,modelId,effort,tier:'Fixture personal plan',policyVersion:'fixture-v1'}},
      async runIsolatedText(binding,text,signal,revalidate){
        const envelope=JSON.parse(text) as {task?:string}
        if(envelope.task&&mutateBeforeWorkerPrompt)account='changed-before-native-prompt'
        signal.throwIfAborted();await revalidate()
        assert.equal(binding.accountFingerprint,account)
        modelCalls++;payload=text
        if(uncertain)throw new IsolatedTextTerminationUncertain()
        if(envelope.task&&holdWorker){workerEntered();await new Promise<void>(resolve=>{if(signal.aborted)resolve();else signal.addEventListener('abort',()=>resolve(),{once:true})});throw Error('Fixture cancelled')}
        if(envelope.task&&secretWorker)return 'mật khẩu: fixture-sensitive-only'
        if(envelope.task)return 'Reviewed fixture result'
        return JSON.stringify({summary:'Fixture plan',tasks:[{planKey:'inspect',assignedBotId:'worker',prompt:'Inspect code'},{planKey:'lead_synthesis',assignedBotId:'lead',prompt:'Summarize',dependsOn:['inspect']}]})
      },
    }
    const memberRouting=new TeamMemberRoutingService(db,bots,async()=>[{runtimeId:'antigravity-acp',accountId:'antigravity:personal',models:[{id:'fixture-model',label:'Fixture',efforts:['medium']}]}])
    const bridge=new TeamsExecutionBridge({dbHandle:db,botRepo:bots,sessionRepo:new SessionRepository(db),orchestrator:new RunOrchestrator(db),policyBroker:new RuntimePolicyBroker(),
      memberRouting,getRuntimeGeneration:()=>7,getIsolatedTextRuntime:()=>fake,getPlanningSource:(id,rev,signal)=>registry.readPlanningSource(id,rev,signal),assertPlanningIdentity:facts=>registry.assertPlanningIdentity(facts.projectId,facts.path,facts.generation,facts.identity),
      getRuntimeState:()=>({runtimeMode:'codex',codexVersion:null,authMethod:'none',accountId:null})})
    const service=new TeamsService(db,bots,bridge,()=>registry)
    db.sqlite.prepare("UPDATE agents SET permission_mode='workspace' WHERE id='writer'").run()
    const group=service.createTeam({name:'Fixture group',leadBotId:'lead',memberBotIds:['lead','worker','writer'],projectId})
    const capped=service.createTeam({name:'Finite token cap',leadBotId:'lead',memberBotIds:['lead','worker'],projectId,bounds:{maxTokens:1000}})
    await assert.rejects(service.prepareLivePlan(capped.id,'Never'),/cannot enforce the group token cap/i)
    assert.equal(modelCalls,0)
    if(metadataOnly){
      let release=()=>{}
      metadataHold=new Promise<void>(resolve=>{release=resolve})
      const entered=new Promise<void>(resolve=>{metadataEntered=resolve})
      const first=service.prepareLivePlan(group.id,'Read source')
      await entered
      const markers=()=>db.sqlite.prepare("SELECT key FROM settings WHERE key LIKE 'teams.isolated-planner.pending:%' OR key LIKE 'teams.isolated-worker.pending:%'").all()
      assert.equal(markers().length,1,'metadata has exact durable reservation before provider probe')
      assert.throws(()=>reserveIsolatedExecution(db,'teams.isolated-planner.pending:decision:fixture','{}'),IsolatedExecutionBlocked)
      await assert.rejects(service.prepareLivePlan(group.id,'Other preview'),/prior isolated execution/i)
      assert.equal(modelCalls,0)
      metadataHold=null;release()
      const preview=await first
      assert.equal(markers().length,0)
      service.cancelLivePlan(group.id,preview.consentId)
      const decision=reserveIsolatedExecution(db,'teams.isolated-planner.pending:decision:fixture','{}')
      await assert.rejects(service.prepareLivePlan(group.id,'Blocked by Decision'),/prior isolated execution/i)
      decision.release()
      metadataUnknown=true
      await assert.rejects(service.prepareLivePlan(group.id,'Unknown metadata stop'),IsolatedTextTerminationUncertain)
      assert.equal(markers().length,1)
      await service.stopIsolated()
      assert.equal(markers().length,1,'shutdown never removes unknown metadata marker')
      assert.equal(modelCalls,0)
      return
    }
    const count=()=>db.sqlite.prepare('SELECT count(*) n FROM runs').get()?.n
    await assert.rejects(service.generatePlan(group.id,'Read source'),/live planning/i)
    const cancelled=await service.prepareLivePlan(group.id,'Read source')
    assert.deepEqual([cancelled.estimatedReplies,cancelled.maxAttempts,cancelled.files,cancelled.eligibleWorkers],[1,1,['code.ts'],['lead','worker']])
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
    const unsupported={...draft.plan,tasks:draft.plan.tasks.map(step=>step.planKey==='inspect'?{...step,assignedBotId:'writer'}:step)}
    await assert.rejects(service.reviewGeneratedPlan(group.id,'Read source',draft.draftId,unsupported),/read-only isolated workers/i)
    const review=await service.reviewGeneratedPlan(group.id,'Read source',draft.draftId,draft.plan)
    assert.deepEqual([review.estimatedReplies,review.maxReplyAttempts],[2,2])
    const run={teamId:group.id,goal:'Read source',plan:draft.plan,idempotencyKey:'explicit-manual-fixture',generatedConfirmation:{draftId:draft.draftId,confirmationId:review.confirmationId}}
    account='changed'
    await assert.rejects(service.startTeamRun(run))
    assert.equal(count(),0)
    account='fixture-account'
    const started=await service.startTeamRun(run)
    assert.equal(started.created,true)
    assert.equal(modelCalls,1,'reviewed group Run has not dispatched in this no-autoExecute fixture')
    await service.executeTeamRunToCompletion(started.run.id)
    assert.equal(modelCalls,3,'exactly two independently bound read-only worker replies')
    assert.equal(service.getTeamRun(started.run.id).status,'completed')
    assert.equal(count(),0,'direct isolated workers never open an ordinary provider session')
    await assert.rejects(service.startTeamRun(run))
    const nextPermit=await service.prepareLivePlan(group.id,'Read source again')
    const nextDraft=await service.runLivePlan(group.id,'Read source again',nextPermit.consentId)
    const nextReview=await service.reviewGeneratedPlan(group.id,'Read source again',nextDraft.draftId,nextDraft.plan)
    const nextRun=await service.startTeamRun({teamId:group.id,goal:'Read source again',plan:nextDraft.plan,idempotencyKey:'race-fixture',generatedConfirmation:{draftId:nextDraft.draftId,confirmationId:nextReview.confirmationId}})
    const beforeRace=modelCalls
    mutateBeforeWorkerPrompt=true
    await service.executeTeamRunToCompletion(nextRun.run.id)
    assert.equal(modelCalls,beforeRace,'account drift inside the native prompt boundary admits zero worker replies')
    assert.notEqual(service.getTeamRun(nextRun.run.id).status,'completed')
    mutateBeforeWorkerPrompt=false
    account='fixture-account'
    const busyPermit=await service.prepareLivePlan(group.id,'Blocked workers')
    const busyDraft=await service.runLivePlan(group.id,'Blocked workers',busyPermit.consentId)
    const busyReview=await service.reviewGeneratedPlan(group.id,'Blocked workers',busyDraft.draftId,busyDraft.plan)
    const busyRun=await service.startTeamRun({teamId:group.id,goal:'Blocked workers',plan:busyDraft.plan,idempotencyKey:'busy-fixture',generatedConfirmation:{draftId:busyDraft.draftId,confirmationId:busyReview.confirmationId}})
    const otherScope=reserveIsolatedExecution(db,'teams.isolated-planner.pending:decision:healthy','{}')
    const beforeBusy=modelCalls
    await service.executeTeamRunToCompletion(busyRun.run.id)
    assert.equal(modelCalls,beforeBusy,'blocked worker did not launch')
    assert.notEqual(service.getTeamRun(busyRun.run.id).status,'uncertain','another scope is not this worker termination uncertainty')
    otherScope.release()
    const cancelPermit=await service.prepareLivePlan(group.id,'Cancel workers')
    const cancelDraft=await service.runLivePlan(group.id,'Cancel workers',cancelPermit.consentId)
    const cancelReview=await service.reviewGeneratedPlan(group.id,'Cancel workers',cancelDraft.draftId,cancelDraft.plan)
    const cancelRun=await service.startTeamRun({teamId:group.id,goal:'Cancel workers',plan:cancelDraft.plan,idempotencyKey:'cancel-fixture',generatedConfirmation:{draftId:cancelDraft.draftId,confirmationId:cancelReview.confirmationId}})
    const entered=new Promise<void>(resolve=>{workerEntered=resolve})
    const beforeCancel=modelCalls
    holdWorker=true
    const executing=service.executeTeamRunToCompletion(cancelRun.run.id)
    await entered
    await service.cancelTeamRun(cancelRun.run.id)
    await executing
    holdWorker=false
    assert.equal(modelCalls,beforeCancel+1,'only the already admitted worker receives a prompt before Stop')
    assert.equal(service.getTeamRun(cancelRun.run.id).status,'cancelled')
    assert.equal(db.sqlite.prepare("SELECT count(*) n FROM settings WHERE key LIKE 'teams.isolated-worker.pending:%'").get()?.n,0,'confirmed worker stop clears its exact marker')
    const secretPermit=await service.prepareLivePlan(group.id,'Redact result')
    const secretDraft=await service.runLivePlan(group.id,'Redact result',secretPermit.consentId)
    const secretReview=await service.reviewGeneratedPlan(group.id,'Redact result',secretDraft.draftId,secretDraft.plan)
    const secretRun=await service.startTeamRun({teamId:group.id,goal:'Redact result',plan:secretDraft.plan,idempotencyKey:'secret-fixture',generatedConfirmation:{draftId:secretDraft.draftId,confirmationId:secretReview.confirmationId}})
    const beforeSecret=modelCalls
    secretWorker=true
    await service.executeTeamRunToCompletion(secretRun.run.id)
    secretWorker=false
    assert.equal(modelCalls,beforeSecret+1,'unsafe worker output blocks its dependent lead')
    assert.doesNotMatch(JSON.stringify(service.listRunTasks(secretRun.run.id)),/fixture-sensitive-only/)
    assert.doesNotMatch(JSON.stringify(db.sqlite.prepare('SELECT * FROM team_messages').all()),/fixture-sensitive-only/)
    const last=await service.prepareLivePlan(group.id,'Read source')
    if(unknownWorker){
      const lastDraft=await service.runLivePlan(group.id,'Read source',last.consentId)
      const lastReview=await service.reviewGeneratedPlan(group.id,'Read source',lastDraft.draftId,lastDraft.plan)
      const lastRun=await service.startTeamRun({teamId:group.id,goal:'Read source',plan:lastDraft.plan,idempotencyKey:'uncertain-fixture',generatedConfirmation:{draftId:lastDraft.draftId,confirmationId:lastReview.confirmationId}})
      const before=modelCalls
      uncertain=true
      await service.executeTeamRunToCompletion(lastRun.run.id)
      assert.equal(modelCalls,before+1,'unknown worker termination prevents lead or other prompt')
      assert.equal(service.getTeamRun(lastRun.run.id).status,'uncertain')
      assert.equal(db.sqlite.prepare("SELECT count(*) n FROM settings WHERE key LIKE 'teams.isolated-worker.pending:%'").get()?.n,1)
    }else{
      uncertain=true
      await assert.rejects(service.runLivePlan(group.id,'Read source',last.consentId),/termination/i)
      assert.equal(db.sqlite.prepare("SELECT count(*) n FROM settings WHERE key LIKE 'teams.isolated-planner.pending:%'").get()?.n,1)
    }
    const calls=modelCalls
    await assert.rejects(service.prepareLivePlan(group.id,'Read source'),/prior isolated execution/i)
    assert.equal(modelCalls,calls)
  }finally{registry.stop();db.close();await rm(root,{recursive:true,force:true})}
}
test('manual-live-style planner/worker uses only fake transport and quarantines unknown planner termination',()=>verifyManualFixture(false))
test('manual-live-style worker with unknown stop retains durable quarantine and blocks any next prompt',()=>verifyManualFixture(true))

test('A7 metadata preview holds global Decision-compatible reservation and retains unknown termination',()=>verifyManualFixture(false,true))

test('isolated journal exact release mismatch quarantines rather than claiming success',async()=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-isolated-journal-'))
  const db=await openGhostBotDatabase(root)
  try{
    const key='teams.isolated-worker.pending:fixture'
    const lease=reserveIsolatedExecution(db,key,'{"version":1}')
    db.sqlite.prepare('UPDATE settings SET value_json=? WHERE key=?').run('{"version":2}',key)
    assert.throws(()=>lease.release(),IsolatedTextTerminationUncertain)
    assert.equal(db.sqlite.prepare('SELECT value_json FROM settings WHERE key=?').get(key)?.value_json,'{"version":2}')
    assert.equal(db.sqlite.prepare("SELECT count(*) n FROM settings WHERE key LIKE 'teams.isolated-planner.pending:journal-reconcile:%'").get()?.n,1)
    assert.throws(()=>reserveIsolatedExecution(db,'teams.isolated-planner.pending:decision:other','{}'),IsolatedExecutionBlocked)
  }finally{db.close();await rm(root,{recursive:true,force:true})}
})
