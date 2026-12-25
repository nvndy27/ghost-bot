import assert from 'node:assert/strict'
import test from 'node:test'
import { fallbackHandoff, mergeHandoff, handoffText, verifiedFiles } from '../apps/desktop/src/state/handoff.ts'
test('fallback never trusts bot file claims or includes credentials; editing beats late values',()=>{
  const form=fallbackHandoff([{role:'user',text:'Fix đăng nhập, password=hunter2'},{role:'assistant',text:'Changed fake.ts; API_KEY=abcdef'}])
  assert.match(form.goal,/đăng nhập/)
  assert.doesNotMatch(JSON.stringify(form),/hunter2|abcdef/)
  const updated=mergeHandoff({...form,goal:'manual'}, {goal:'late',done:'done',blocked:'pending'}, new Set(['goal']))
  assert.equal(updated.goal,'manual')
  assert.equal(updated.done,'done')
  const files=verifiedFiles([{path:'src/real.ts'},{path:'../outside'},{path:'.env'},{path:'src/real.ts'}])
  assert.deepEqual(files,['src/real.ts'])
  const text=handoffText(updated,files,'main','topic')
  assert.match(text,/main → topic/)
  assert.doesNotMatch(text,/fake\.ts|\.env|outside/)
  assert.match(text,/src\/real\.ts/)
})
test('sensitive phrases, Unicode tricks and credential paths fail closed',()=>{
 const form=fallbackHandoff([{role:'user',text:'Fix login\nMật khẩu là badvietnam\npassword is badphrase\nBasic Auth badbasic\nprivate key badprivate\npass\u200bword: badzero'}])
 assert.doesNotMatch(form.goal,/badvietnam|badphrase|badbasic|badprivate|badzero/)
 assert.deepEqual(verifiedFiles(['.npmrc','.ssh/config','.config/gcloud/access_tokens.db','credentials.json','src/main.ts'].map(path=>({path}))),['src/main.ts'])
})

test('native startRun rejects stale source permission before persisting or dispatching', async()=>{
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {openGhostBotDatabase}=await import('../apps/daemon/src/db/client.ts')
  const {seedInitialBotsIfNeeded}=await import('../apps/daemon/src/db/seed.ts')
  const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
  const dir=await mkdtemp(join(tmpdir(),'handoff-guard-'));const db=await openGhostBotDatabase(dir)
  try{
    seedInitialBotsIfNeeded(db);const now=new Date().toISOString()
    db.sqlite.prepare("UPDATE agents SET permission_mode='workspace',runtime_id='mock-offline' WHERE id='developer'").run()
    db.sqlite.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES ('handoff-src','developer','local','mock-offline','Source',?,?)").run(now,now)
    const orchestrator=new RunOrchestrator(db)
    await assert.rejects(()=>orchestrator.startRun({sessionId:'handoff-src',idempotencyKey:'once',text:'test',handoffSource:{botId:'developer',runtimeId:'mock-offline'}}),{code:'HANDOFF_SOURCE_CHANGED'})
    assert.equal(db.sqlite.prepare('SELECT count(*) AS count FROM runs').get()?.count,0)
    const {SessionRepository}=await import('../apps/daemon/src/sessions/repository.ts')
    const sessions=new SessionRepository(db)
    const current=sessions.createSession({agentId:'developer',title:'Current'})
    assert.equal(sessions.getActiveSessionId('developer'),current.id)
    const draft=sessions.createSession({agentId:'developer',title:'Handoff',activate:false})
    assert.notEqual(draft.id,current.id)
    assert.equal(sessions.getActiveSessionId('developer'),current.id)
    sessions.setActiveSessionId('developer',draft.id)
    assert.equal(sessions.getActiveSessionId('developer'),draft.id)
  }finally{db.close();await rm(dir,{recursive:true,force:true})}
})

test('credential continuation and overlong draft are not copied silently',()=>{
 const result=fallbackHandoff([{role:'user',text:'Goal\npassword is\nvery-private-value'}])
 assert.doesNotMatch(result.goal,/very-private-value/)
 assert.throws(()=>handoffText({goal:'x'.repeat(6000),done:'y'.repeat(6000),blocked:'z'.repeat(6000)},Array.from({length:99},(_,i)=>'src/'+i+'x'.repeat(490)),'main','other'),/composer limit/)
 assert.deepEqual(verifiedFiles([{path:'src/'+'đ'.repeat(300)}]),[])
})

test('same branch and filename in the wrong workspace or authorization cannot be handed off',async()=>{
 const {sameHandoffWorkspace}=await import('../apps/desktop/src/state/handoff.ts')
 const original={branch:'main',identity:'original:grant-1',files:['src/x.ts']}
 assert.equal(sameHandoffWorkspace(original,{...original,identity:'replacement:grant-1'},original.files),false)
 assert.equal(sameHandoffWorkspace(original,{...original,identity:'original:grant-2'},original.files),false)
 assert.equal(sameHandoffWorkspace(original,{...original,files:[]},original.files),false)
 assert.equal(sameHandoffWorkspace(original,original,original.files),true)
})
