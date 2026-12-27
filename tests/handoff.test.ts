import assert from 'node:assert/strict'
import test from 'node:test'
import { fallbackHandoff, mergeHandoff, readHandoffHistory, handoffText, verifiedFiles } from '../apps/desktop/src/state/handoff.ts'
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

test('handoff stores exact created draft but never steals a newer search/group navigation',async()=>{
 const {acceptHandoffDraft}=await import('../apps/desktop/src/state/handoff.ts')
 const {NavigationIntent}=await import('../apps/desktop/src/state/navigationIntent.ts')
 const nav=new NavigationIntent(),ticket=nav.capture()
 let release!:()=>void;const opened:string[]=[];const created=new Promise<void>(resolve=>{release=resolve})
 const stored:string[]=[]
 const pending=acceptHandoffDraft({current:()=>nav.current(ticket),validateSource:async()=>true,
  create:async()=>{await created;return {id:'target-session',agentId:'recipient'}},recipientId:'recipient',
  store:session=>stored.push(session.id),open:async session=>{opened.push(session.id)}})
 await Promise.resolve();nav.begin();release()
 await pending;assert.deepEqual(stored,['target-session']);assert.deepEqual(opened,[])
 const current=nav.capture();await assert.rejects(()=>acceptHandoffDraft({current:()=>nav.current(current),validateSource:async()=>false,
  create:async()=>{throw Error('must not create')},recipientId:'recipient',store:()=>{throw Error('must not store')},open:async()=>{throw Error('must not open')}}),/Chat unavailable/)
})

test('bare credential formats and URL userinfo do not transfer between bots',()=>{
 const secretSamples=['pk_live_1234567890ABCDEF','ghp_1234567890ABCDEF','AIza1234567890ABCDEFGHIJ','https://name:synthetic-pass@example.test']
 for(const secret of secretSamples){
  const text=handoffText({goal:'Goal '+secret,done:'',blocked:''},['src/'+secret], 'main','topic')
  assert.ok(!text.includes(secret),secret)
 }
})

test('native handoff generation only accepts visible mock read-only source and never dispatches tools',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path')
 const {openGhostBotDatabase}=await import('../apps/daemon/src/db/client.ts');const {seedInitialBotsIfNeeded}=await import('../apps/daemon/src/db/seed.ts');const {RunOrchestrator}=await import('../apps/daemon/src/execution/orchestrator.ts')
 const dir=await mkdtemp(join(tmpdir(),'handoff-mock-'));const db=await openGhostBotDatabase(dir)
 try {
  seedInitialBotsIfNeeded(db);const now=new Date().toISOString()
  db.sqlite.prepare("UPDATE agents SET permission_mode='read-only',runtime_id='mock-offline' WHERE id='developer'").run()
  for(const id of ['handoff-visible','handoff-private'])db.sqlite.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES (?,'developer','local','mock-offline','Source',?,?)").run(id,now,now)
  db.sqlite.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES (?,?,?)').run('teams.child-session:handoff-private','null',now)
  const orch=new RunOrchestrator(db)
  const input={sessionId:'handoff-visible',idempotencyKey:'source-summary',text:'Prepare a handoff approval mcp-tool:unsafe/tool',handoffSource:{botId:'developer',runtimeId:'mock-offline'}}
  await assert.rejects(()=>orch.startRun({...input,sessionId:'handoff-private'}))
  const stale=new RunOrchestrator(db,{onBeforeTransactionInStartRun:()=>{db.sqlite.prepare("UPDATE agents SET permission_mode='workspace' WHERE id='developer'").run()}})
  await assert.rejects(()=>stale.startRun(input),{code:'EXECUTION_CONFIG_CHANGED'})
  assert.equal(db.sqlite.prepare('SELECT count(*) n FROM runs').get()?.n,0)
  db.sqlite.prepare("UPDATE agents SET permission_mode='read-only' WHERE id='developer'").run()
  const started=await orch.startRun(input);const deadline=Date.now()+4000
  while(orch.getRun(started.run.id).status!=='completed'&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25))
  assert.equal(orch.getRun(started.run.id).status,'completed')
  const events=orch.getRunEvents(started.run.id,0,100).events
  const output=events.filter(e=>e.type==='message.delta').map(e=>e.payload.delta).join('')
  const parsed=JSON.parse(output);assert.equal(typeof parsed.blocked,'string');assert.match(parsed.blocked,/Mock/)
  assert.ok(!events.some(e=>/tool|approval/i.test(e.type)))
  assert.equal(db.sqlite.prepare('SELECT count(*) n FROM runs WHERE session_id<>?').get('handoff-visible')?.n,0)
  db.sqlite.prepare("UPDATE agents SET runtime_id='codex' WHERE id='developer'").run()
  db.sqlite.prepare("UPDATE sessions SET runtime_id='codex' WHERE id='handoff-visible'").run()
  await assert.rejects(()=>orch.startRun({...input,idempotencyKey:'live',handoffSource:{botId:'developer',runtimeId:'codex'}}),{code:'HANDOFF_SOURCE_CHANGED'})
 }finally{db.close();await rm(dir,{recursive:true,force:true})}
})

test('authority changed while inactive recipient is created never transfers draft or opens chat',async()=>{
 const {acceptHandoffDraft}=await import('../apps/desktop/src/state/handoff.ts')
 let stored=false,opened=false,invalidated=false
 const transferred=await acceptHandoffDraft({current:()=>true,validateSource:async()=>true,recipientId:'recipient',create:async()=>({id:'target',agentId:'recipient'}),
  validateBeforeStore:async()=>false,onInvalidated:()=>{invalidated=true},store:()=>{stored=true},open:async()=>{opened=true}})
 assert.equal(transferred,false);assert.equal(invalidated,true);assert.equal(stored,false);assert.equal(opened,false)
})

test('handoff backlinks retain only bounded exact source and target identifiers, not draft text',async()=>{
 const {readHandoffLinks,addHandoffLink}=await import('../apps/desktop/src/state/handoff.ts')
 const link={sourceBotId:'src',sourceSessionId:'source',targetBotId:'dst',targetSessionId:'target'}
 const links=addHandoffLink([],link)
 assert.deepEqual(readHandoffLinks([...links,{...link,targetSessionId:'other',text:'secret'}]),[link,{...link,targetSessionId:'other'}])
 assert.deepEqual(addHandoffLink(links,link),links)
 assert.deepEqual(readHandoffLinks([{...link,targetBotId:'src'},{...link,targetSessionId:''},{...link,sourceSessionId:44}]),[])
})

test('native TCP test listener cannot request handoff-only execution',async()=>{
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {GhostBotDaemon}=await import('../apps/daemon/src/server.ts')
 const dir=await mkdtemp(join(tmpdir(),'handoff-http-'));const token='test-handoff-daemon-token';const d=new GhostBotDaemon({authToken:token,port:0,dataDir:dir,runtimeMode:'mock'})
 try{
  const {address}=await d.start();const response=await fetch(`${address}/runs`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({sessionId:'missing',idempotencyKey:'handoff-http',text:'mock',handoffSource:{botId:'developer',runtimeId:'mock-offline'}})})
  assert.equal(response.status,403)
 }finally{await d.stop();await rm(dir,{recursive:true,force:true})}
})

test('uncertain inactive create response is distinguished from a pre-create refusal',async()=>{
 const {acceptHandoffDraft,HandoffCreateUncertain}=await import('../apps/desktop/src/state/handoff.ts')
 const callbacks={current:()=>true,validateSource:async()=>true,recipientId:'recipient',store:()=>{throw Error('must not store')},open:async()=>{throw Error('must not open')}}
 try{await acceptHandoffDraft({...callbacks,create:async()=>{throw Error('connection lost after possible commit')}});assert.fail('expected uncertain create')}
 catch(err){assert.ok(typeof HandoffCreateUncertain==='function'&&err instanceof HandoffCreateUncertain)}
 await assert.rejects(()=>acceptHandoffDraft({...callbacks,validateSource:async()=>false,create:async()=>{throw Error('must not create')}}),/Chat unavailable/)
})

test('linked-worktree branch fallback requires exact already registered canonical root and unchanged grant',async()=>{
 const {gitFor}=await import('../apps/desktop/src/state/handoffGit.ts')
 const context={authorized:true,workspaceId:'ws',authGeneration:'grant-1',canonicalRoot:'/fixture/linked',ownerKind:'bot',ownerId:'recipient'}
 const project={projectId:'linked-p',path:'/fixture/linked',availability:'available'}
 const worktree={projectId:'linked-p',path:'/fixture/linked',availability:'available',kind:'linked',branch:'topic',worktreeId:'tree-id'}
 let reads=0,projectCalls=0
 const bridge={resolveWorkspaceContext:async()=>{reads++;return context},inspectWorkspaceGit:async(scope:object)=>({...scope,result:{kind:'unavailable',reason:'Git worktrees and redirected metadata are unavailable.'}}),
  listProjects:async()=>({projects:[project]}),listProjectWorktrees:async(id:string)=>{projectCalls++;assert.equal(id,'linked-p');return {kind:'git',repositoryId:'repo-id',worktreeId:'tree-id',worktrees:[worktree]}}}
 const exact=await gitFor(bridge as never,'recipient');assert.equal(exact.branch,'topic');assert.deepEqual(exact.files,[]);assert.equal(exact.available,false);assert.match(exact.identity??'',/linked-p.*tree-id/);assert.equal(reads,2)
 const wrong=await gitFor({...bridge,listProjects:async()=>({projects:[{...project,path:'/fixture/wrong'}]})} as never,'recipient');assert.equal(wrong.branch,'Unknown');assert.equal(projectCalls,1)
 const wrongTree=await gitFor({...bridge,listProjectWorktrees:async()=>({kind:'git',worktreeId:'other',worktrees:[worktree]})} as never,'recipient');assert.equal(wrongTree.branch,'Unknown')
 let count=0;const revoked=await gitFor({...bridge,resolveWorkspaceContext:async()=>++count===1?context:{...context,authGeneration:'grant-2'}} as never,'recipient');assert.equal(revoked.branch,'Unknown')
 const other=await gitFor({...bridge,inspectWorkspaceGit:async(scope:object)=>({...scope,result:{kind:'unavailable',reason:'Repository changed during inspection.'}})} as never,'recipient');assert.equal(other.branch,'Unknown')
})


test('handoff Git retries only known native contention with refreshed grant and operation ID',async()=>{
 const {gitFor}=await import('../apps/desktop/src/state/handoffGit.ts')
 const context={authorized:true,workspaceId:'ws',authGeneration:'grant-1',canonicalRoot:'/fixture/main',ownerKind:'bot',ownerId:'bot'}
 const operations:string[]=[];let contexts=0
 const bridge={resolveWorkspaceContext:async()=>{contexts++;return context},inspectWorkspaceGit:async(scope:{operationId:string})=>{
   operations.push(scope.operationId);if(operations.length===1)throw Error("Error invoking remote method: Another Git inspection is active. Try again shortly.")
   return {...scope,result:{kind:'status',branch:'main',staged:[],unstaged:[],untracked:[],truncated:false}}
 }}
 assert.equal((await gitFor(bridge as never,'bot')).branch,'main');assert.equal(contexts,2);assert.equal(new Set(operations).size,2)
 let denied=0;await assert.rejects(()=>gitFor({...bridge,inspectWorkspaceGit:async()=>{denied++;throw Error('Workspace authorization changed')}} as never,'bot'),/authorization changed/);assert.equal(denied,1)
})

test('a project bot whose folder was never allowed in the file panel still gets its branch and changed files',async()=>{
 const {gitFor}=await import('../apps/desktop/src/state/handoffGit.ts')
 const context={authorized:true,workspaceId:'ws',authGeneration:'grant-1',canonicalRoot:'C:\\p',ownerKind:'bot',ownerId:'bot'}
 const tree={projectId:'p',path:'C:\\p',availability:'available',kind:'primary',branch:'main',worktreeId:'t'}
 const refusal="Error invoking remote method 'ghost:workspace:git-inspect': Error: Workspace authorization changed or read access has not been granted"
 const status={kind:'ready',branch:'main',head:null,revision:'r'.repeat(16),files:[{path:'src/a.ts',staged:false,unstaged:true},{path:'.env',staged:false,unstaged:true}]}
 const bridge={resolveWorkspaceContext:async()=>context,inspectWorkspaceGit:async()=>{throw Error(refusal)},
  listProjects:async()=>({projects:[{projectId:'p',path:'C:\\p',availability:'available'}]}),
  listProjectWorktrees:async()=>({kind:'git',repositoryId:'repo',worktreeId:'t',worktrees:[tree]}),inspectProjectGitWrite:async()=>status}
 const git=await gitFor(bridge as never,'bot')
 assert.equal(git.branch,'main');assert.deepEqual(git.files,['src/a.ts'],'credential paths stay out');assert.equal(git.available,true)
 const other=await gitFor({...bridge,listProjects:async()=>({projects:[{projectId:'p',path:'C:\\other',availability:'available'}]})} as never,'bot')
 assert.equal(other.branch,'Unknown','a folder that is not a project the person added stays unread')
 const moved=await gitFor({...bridge,inspectProjectGitWrite:async()=>({...status,branch:'topic'})} as never,'bot')
 assert.deepEqual(moved.files,[]);assert.equal(moved.available,false,'files of another branch are not listed')
 let count=0;const revoked=await gitFor({...bridge,resolveWorkspaceContext:async()=>++count===1?context:{...context,authGeneration:'grant-2'}} as never,'bot')
 assert.equal(revoked.branch,'Unknown')
})
test('the goal is the latest request, with the first one under it',()=>{
  const ask=(text:string)=>({role:'user',text})
  assert.equal(fallbackHandoff([ask('Sửa đăng nhập'),{role:'assistant',text:'Xong'},ask('Giờ viết test cho giỏ hàng')]).goal,'Giờ viết test cho giỏ hàng\n\nFirst request: Sửa đăng nhập')
  assert.equal(fallbackHandoff([ask('Sửa đăng nhập'),{role:'assistant',text:'Xong'}]).goal,'Sửa đăng nhập')
  // A secret in the first request must not hide the latest one, nor come through.
  const kept=fallbackHandoff([ask('password=hunter2'),ask('Viết test')]).goal
  assert.match(kept,/^Viết test/);assert.doesNotMatch(kept,/hunter2/)
})
test('a chat longer than one page still gives its latest request',async()=>{
  const all=Array.from({length:450},(_,i)=>({role:'user',text:`Việc ${i+1}`}))
  const bridge={listMessages:async({offset=0,limit=200})=>{const messages=all.slice(offset,offset+limit);return {messages,total:all.length,hasMore:offset+messages.length<all.length}}}
  const {messages}=await readHandoffHistory(bridge as never,'chat')
  assert.equal(messages.length,400)
  assert.equal(fallbackHandoff(messages).goal,'Việc 450\n\nFirst request: Việc 1')
})
