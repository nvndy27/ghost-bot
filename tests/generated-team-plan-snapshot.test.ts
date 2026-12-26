import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, writeFile, readFile, symlink, link, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'

test('A7 registered planner snapshot is bounded, read-only and excludes sensitive or external source', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-plan-snapshot-'))
  const project = join(dir, 'project')
  await mkdir(join(project, 'src'), { recursive: true })
  await mkdir(join(project, '.hidden'))
  const db = await openGhostBotDatabase(join(dir, 'data'))
  const registry = new ProjectRegistry(db)
  try {
    const outside = join(dir, 'outside.ts')
    await writeFile(outside, 'const outsideMarker = 1')
    await writeFile(join(project, 'safe.ts'), 'const safeMarker = 1\n')
    await writeFile(join(project, 'src', 'more.ts'), 'export const more = 2\n')
    await writeFile(join(project, 'src', 'credentials.ts'), 'const value = "fixture"')
    await writeFile(join(project, 'src', 'other.ts'), 'const value = "mật khẩu là sample"')
    await writeFile(join(project, '.hidden', 'private.ts'), 'const hiddenMarker = 3')
    await writeFile(join(project, 'large.ts'), 'a'.repeat(4097))
    await writeFile(join(project, 'binary.ts'), Buffer.from([0, 255]))
    await symlink(outside, join(project, 'external.ts'))
    await link(outside, join(project, 'hardlink.ts'))
    const { projectId } = await registry.register(project)
    const snapshot = await registry.readPlanningSnapshot(projectId)
    assert.deepEqual(snapshot.files.map(file => file.path), ['safe.ts', 'src/more.ts'])
    assert.equal(snapshot.partial, true)
    assert.match(snapshot.revision, /^[a-f0-9]{64}$/)
    const serialized = JSON.stringify(snapshot)
    for(const excluded of ['safeMarker','outsideMarker','hiddenMarker','credentials.ts','other.ts','external.ts','hardlink.ts','large.ts','binary.ts','sample']) assert.ok(!serialized.includes(excluded), excluded)
    assert.equal((await registry.readPlanningSnapshot(projectId)).revision, snapshot.revision)
    const boundedSource=await registry.readPlanningSource(projectId,snapshot.revision)
    assert.equal(boundedSource.facts.revision,snapshot.revision)
    assert.deepEqual(boundedSource.source,[{path:'safe.ts',text:'const safeMarker = 1\n'},{path:'src/more.ts',text:'export const more = 2\n'}])
    const payload=JSON.stringify(boundedSource.source)
    for(const excluded of ['outsideMarker','hiddenMarker','credentials.ts','other.ts','external.ts','hardlink.ts','large.ts','binary.ts','sample']) assert.ok(!payload.includes(excluded),excluded)
    await writeFile(join(project, 'safe.ts'), 'const safeMarker = 2\n')
    await assert.rejects(registry.readPlanningSource(projectId,snapshot.revision),/changed|stale/i)
    assert.notEqual((await registry.readPlanningSnapshot(projectId)).revision, snapshot.revision)
    assert.equal(await readFile(outside, 'utf8'), 'const outsideMarker = 1')
    await assert.rejects(registry.readPlanningSnapshot(randomUUID()))
  } finally { registry.stop(); db.close(); await rm(dir, { recursive: true, force: true }) }
})

test('A7 project mock planner binds safe source facts and refreshes before explicit Run', async () => {
  const { BotRepository } = await import('../apps/daemon/src/bots/repository.ts')
  const { SessionRepository } = await import('../apps/daemon/src/sessions/repository.ts')
  const { RunOrchestrator } = await import('../apps/daemon/src/execution/orchestrator.ts')
  const { RuntimePolicyBroker } = await import('../apps/daemon/src/runtime/policy-broker.ts')
  const { TeamsExecutionBridge } = await import('../apps/daemon/src/teams/execution-bridge.ts')
  const { TeamsService } = await import('../apps/daemon/src/teams/service.ts')
  const dir = await mkdtemp(join(tmpdir(), 'ghost-a7-project-plan-'))
  const project = join(dir, 'project')
  await mkdir(project)
  const db = await openGhostBotDatabase(join(dir, 'data'))
  const registry = new ProjectRegistry(db)
  try {
    await writeFile(join(project, 'index.ts'), 'const projectMarker = 1\n')
    await writeFile(join(project, 'tests.ts'), 'const checkMarker = 2\n')
    await writeFile(join(project, 'ignore.ts'), 'const sample = "password is fixture"')
    const { projectId } = await registry.register(project)
    const now = new Date().toISOString()
    for (const id of ['lead','worker']) db.sqlite.prepare(
      `INSERT INTO agents (id,name,description,avatar_json,instructions,runtime_id,model_id,effort,workspace_path,permission_mode,created_at,updated_at,project_id)
       VALUES (?,?,'','{}','','mock','mock-model','medium',?,'workspace',?,?,?)`
    ).run(id,id,project,now,now,projectId)
    const bots=new BotRepository(db)
    let mode: 'mock'|'codex'='mock'
    const bridge=new TeamsExecutionBridge({dbHandle:db,botRepo:bots,sessionRepo:new SessionRepository(db),orchestrator:new RunOrchestrator(db),policyBroker:new RuntimePolicyBroker(),getRuntimeState:()=>({runtimeMode:mode,codexVersion:null,authMethod:'none',accountId:null})})
    const service=new TeamsService(db,bots,bridge,()=>registry)
    const group=service.createTeam({name:'Project group',leadBotId:'lead',memberBotIds:['lead','worker'],projectId})
    const count=()=>['team_runs','team_tasks','runs'].map(table=>(db.sqlite.prepare('SELECT count(*) n FROM '+table).get() as {n:number}).n)
    const draft=await service.generatePlan(group.id,'Inspect code')
    assert.match(draft.plan.summary,/2 bounded code files/)
    assert.match(JSON.stringify(draft.plan),/index\.ts/)
    assert.match(JSON.stringify(draft.plan),/tests\.ts/)
    assert.doesNotMatch(JSON.stringify(draft.plan),/projectMarker|checkMarker|ignore\.ts|fixture/)
    const reviewed=await service.reviewGeneratedPlan(group.id,'Inspect code',draft.draftId,draft.plan)
    assert.deepEqual(count(),[0,0,0])
    await writeFile(join(project,'index.ts'),'const projectMarker = 2\n')
    await assert.rejects(service.startTeamRun({teamId:group.id,goal:'Inspect code',idempotencyKey:'old',plan:draft.plan,generatedConfirmation:{draftId:draft.draftId,confirmationId:reviewed.confirmationId}}),/changed|stale|expired/i)
    assert.deepEqual(count(),[0,0,0])
    const fresh=await service.generatePlan(group.id,'Inspect code')
    const approved=await service.reviewGeneratedPlan(group.id,'Inspect code',fresh.draftId,fresh.plan)
    const start={teamId:group.id,goal:'Inspect code',idempotencyKey:'new',plan:fresh.plan,generatedConfirmation:{draftId:fresh.draftId,confirmationId:approved.confirmationId}}
    mode='codex'
    await assert.rejects(Promise.resolve().then(()=>service.generatePlan(group.id,'Inspect code')),/live planning/i)
    await assert.rejects(service.startTeamRun(start))
    assert.deepEqual(count(),[0,0,0])
    mode='mock'
    const started=await service.startTeamRun(start)
    assert.equal(started.created,true)
    assert.match(started.run.idempotencyKey,/^generated-plan:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]{16}$/)
    assert.deepEqual(count().slice(0,1),[1])
    await assert.rejects(service.startTeamRun(start))
    assert.equal(count()[0],1)
    const worker=started.tasks.find(task=>task.planKey!=='__root__'&&task.planKey!=='lead_synthesis')!
    const dispatch={teamId:group.id,teamRunId:started.run.id,taskId:worker.id,ownerId:'local-user',assignedBotId:worker.assignedBotId,attempt:1,prompt:worker.prompt,remainingDurationMs:1000,remainingTokens:1000}
    db.sqlite.prepare('UPDATE agents SET model_id=? WHERE id=?').run('changed-model',worker.assignedBotId)
    const rejected=await bridge.dispatch(dispatch as Parameters<typeof bridge.dispatch>[0])
    assert.equal(rejected.status,'failed')
    if(rejected.status==='failed')assert.equal(rejected.code,'PLAN_BINDING_CHANGED')
    assert.equal(count()[2],0)
  } finally { registry.stop(); db.close(); await rm(dir,{recursive:true,force:true}) }
})
