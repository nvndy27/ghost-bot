import assert from 'node:assert/strict'
import test from 'node:test'
import { collectDecision, DecisionLedger, type DecisionRequest, type DecisionRunner } from '../apps/daemon/src/teams/group-decision.ts'

const request: DecisionRequest = { question:'Choose a database', members:['lead','worker','other'], leader:'lead', approvedReplies:4 }
test('fresh independent requests omit peer outputs even when one fails; only leader synthesis sees outcomes', async () => {
  const calls: unknown[]=[]
  const runner:DecisionRunner={answer:async (input)=>{calls.push(input); if(input.botId==='other')throw Error('offline secret');return {choice:input.botId==='lead'?'A':'B',reason:'Reason '+input.botId}},
    summarize:async (input)=>{calls.push(input);return 'Different choices'}}
  const result=await collectDecision(request,runner)
  assert.equal(calls.length,4)
  for(const call of calls.slice(0,3))assert.deepEqual(Object.keys(call as object).sort(),['botId','question'])
  assert.deepEqual(result.missing,['other'])
  assert.equal(result.outcomes.length,2)
  assert.equal(result.summary,'Different choices')
  assert.equal(JSON.stringify(result).includes('offline secret'),false)
  assert.equal('chosen' in result,false)
})
test('no consent mismatch, duplicate member or over-budget dispatch',async()=>{
  let spent=0
  const runner:DecisionRunner={answer:async()=>{spent++;return {choice:'A',reason:'B'}},summarize:async()=>{spent++;return 'C'}}
  await assert.rejects(collectDecision({...request,approvedReplies:3},runner),/consent/i)
  await assert.rejects(collectDecision({...request,members:['lead','lead']},runner),/members/i)
  assert.equal(spent,0)
})
test('decision persistence only after exact selected outcome, no duplicate writes, scoped Undo',async()=>{
  const result=await collectDecision(request,{answer:async ({botId})=>({choice:botId,reason:'why'}),summarize:async()=> 'summary'})
  const ledger=new DecisionLedger()
  const ticket=ledger.offer('scope',request.question,result)
  let created=0,undone=0
  const write=async()=>{created++;return 'memory-id'}
  await assert.rejects(ledger.choose(ticket,'other-scope','lead',write),/scope/i)
  await assert.rejects(ledger.choose(ticket,'scope','absent',write),/choice/i)
  await Promise.allSettled([ledger.choose(ticket,'scope','lead',write),ledger.choose(ticket,'scope','lead',write)])
  assert.equal(created,1)
  await ledger.undo(ticket,'scope',async id=>{assert.equal(id,'memory-id');undone++})
  await ledger.undo(ticket,'scope',async()=>{undone++})
  assert.equal(undone,1)
})

test('credentials in a candidate are withheld from synthesis, and invalid duplicate outcomes are rejected',async()=>{
  const result=await collectDecision(request,{answer:async({botId})=>({choice:botId==='worker'?'ghp_abcdefghijk0123456789':'good',reason:'valid'}),summarize:async input=>{
    assert.equal(input.outcomes.some(row=>row.botId==='worker'),false);return 'summary'
  }})
  assert.deepEqual(result.missing,['worker'])
  assert.throws(()=>new DecisionLedger().offer('scope','Question',{...result,outcomes:[result.outcomes[0]!,result.outcomes[0]!]}),/outcome/i)
})

test('a timed-out save remains reserved after a reconstructed journal; never silently writes twice',async()=>{
  type Journal=import('../apps/daemon/src/teams/group-decision.ts').DecisionJournal
  const map=new Map<string,ReturnType<Journal['read']>>()
  const journal:Journal={read:id=>map.get(id),write:(id,row)=>{map.set(id,row)}}
  const result=await collectDecision(request,{answer:async ({botId})=>({choice:botId,reason:'why'}),summarize:async()=> 'summary'})
  const original=new DecisionLedger(journal)
  const id=original.offer('scope',request.question,result)
  await assert.rejects(original.choose(id,'scope','lead',async()=>{throw Error('unconfirmed write')}))
  let writes=0
  await new DecisionLedger(journal).choose(id,'scope','lead',async()=>{writes++;return 'new'})
  assert.equal(writes,0)
})

test('Vietnamese credential labels are rejected before calls and hidden in candidate output',async()=>{
  let calls=0
  const runner:DecisionRunner={answer:async({botId})=>{calls++;return {choice:botId==='worker'?'mật khẩu: synthetic secret':'Okay',reason:'Valid'}},summarize:async()=> 'summary'}
  await assert.rejects(collectDecision({...request,question:'mật khẩu là synthetic example'},runner),/unsupported/i)
  assert.equal(calls,0)
  const result=await collectDecision(request,runner)
  assert.deepEqual(result.missing,['worker'])
})
test('Undo expires in eight seconds and uses confirmed memory ID only',async()=>{
  const result=await collectDecision(request,{answer:async ({botId})=>({choice:botId,reason:'why'}),summarize:async()=> 'summary'})
  let time=0
  const ledger=new DecisionLedger(undefined,()=>time)
  const id=ledger.offer('scope',request.question,result)
  await ledger.choose(id,'scope','lead',async()=> 'exact')
  time=8000
  let archived=0
  await ledger.undo(id,'scope',async()=>{archived++})
  assert.equal(archived,0)
})

test('A8 rejects invisible credentials and unexpected provider response fields',async()=>{
  let calls=0
  const runner:DecisionRunner={answer:async({botId})=>{
    calls++
    return botId==='lead' ? {choice:'A',reason:'Safe'} : botId==='worker'
      ? {choice:'mật\u200b khẩu là synthetic',reason:'why'}
      : {choice:'B',reason:'why',extra:'unexpected'} as {choice:string;reason:string}
  },summarize:async input=>{
    assert.deepEqual(input.outcomes.map(row=>row.botId),['lead'])
    return 'safe summary'
  }}
  for(const question of ['mật\u200b khẩu là synthetic','DB_PASSWORD=synthetic','token is synthetic','https://synthetic:sample@example.invalid']) {
    await assert.rejects(collectDecision({...request,question},runner),/unsupported/i)
  }
  assert.equal(calls,0)
  const result=await collectDecision(request,runner)
  assert.deepEqual(result.missing,['worker','other'])
  assert.equal(result.outcomes.length,1)
})

test('A8 unconfirmed runner termination prevents every later candidate and leader call',async()=>{
  const calls:string[]=[]
  const runner:DecisionRunner={answer:async({botId})=>{
    calls.push(botId)
    if(botId==='lead')return await new Promise<{choice:string;reason:string}>(()=>{})
    return {choice:'B',reason:'Safe'}
  },summarize:async()=>{calls.push('summary');return 'must not happen'}}
  await assert.rejects(collectDecision(request,runner,undefined,{timeoutMs:15,cancelGraceMs:10}),/termination|unconfirmed/i)
  assert.deepEqual(calls,['lead','worker'])
})

test('A8 offers are volatile; durable reservation never contains unchosen question, choices or reasons',async()=>{
  type Journal=import('../apps/daemon/src/teams/group-decision.ts').DecisionJournal
  const map=new Map<string,ReturnType<Journal['read']>>()
  const journal:Journal={read:id=>map.get(id),write:(id,row)=>{map.set(id,row)}}
  const result=await collectDecision(request,{answer:async({botId})=>({choice:botId+' option',reason:botId+' reason'}),summarize:async()=> 'private summary'})
  const first=new DecisionLedger(journal)
  const id=first.offer('scope',request.question,result)
  assert.equal(map.size,0,'unselected results cannot be journaled')
  await assert.rejects(new DecisionLedger(journal).choose(id,'scope','lead',async()=>{throw Error('must not run')}),/unavailable|expired/i)
  let count=0
  await first.choose(id,'scope','lead',async()=>{count++;return 'exact-memory'})
  assert.equal(count,1)
  const raw=JSON.stringify([...map.values()])
  assert.doesNotMatch(raw,/Choose a database|worker option|other reason|private summary|lead option|lead reason/)
  assert.match(raw,/exact-memory/)
  let archived=0
  await new DecisionLedger(journal).undo(id,'scope',async()=>{archived++})
  assert.equal(archived,0,'restart cannot extend or replay Undo')
})

test('A8 actual SQLite reservation stores only selected receipt; over-limit selection does not reserve',async()=>{
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {openGhostBotDatabase}=await import('../apps/daemon/src/db/client.ts')
  const {durableDecisionJournal}=await import('../apps/daemon/src/teams/decision-journal.ts')
  const root=await mkdtemp(join(tmpdir(),'ghost-decision-journal-'))
  const db=await openGhostBotDatabase(root)
  try{
    const ledger=new DecisionLedger(durableDecisionJournal(db))
    const rows=()=>db.sqlite.prepare("SELECT value_json FROM settings WHERE key GLOB 'teams.decision.v1:*'").all().map(row=>String(row.value_json))
    const result=await collectDecision(request,{answer:async({botId})=>({choice:botId+' choice',reason:botId+' reason'}),summarize:async()=> 'private synthesis'})
    const id=ledger.offer('scope',request.question,result)
    assert.deepEqual(rows(),[])
    const long=ledger.offer('scope','q'.repeat(2000),{outcomes:[{botId:'lead',choice:'a'.repeat(1200),reason:'b'.repeat(1200)}],missing:['worker'],summary:null})
    await assert.rejects(ledger.choose(long,'scope','lead',async()=>{throw Error('must not create')}),/length/i)
    assert.deepEqual(rows(),[])
    let creates=0
    await Promise.all(Array.from({length:40},()=>ledger.choose(id,'scope','lead',async input=>{
      input.assertReserved();creates++;assert.match(input.content,/Chosen: lead choice/);assert.doesNotMatch(input.content,/worker choice|private synthesis/)
      return 'actual-created-id'
    })))
    assert.equal(creates,1)
    assert.equal(rows().length,1)
    assert.match(rows()[0]!,/actual-created-id/)
    assert.doesNotMatch(rows()[0]!,/Choose a database|worker choice|lead choice|private synthesis/)
    let archives=0
    await Promise.all(Array.from({length:20},()=>ledger.undo(id,'scope',async(memoryId,guard)=>{
      assert.equal(memoryId,'actual-created-id');guard.assertReserved();archives++
    })))
    assert.equal(archives,1)
    assert.match(rows()[0]!,/"state":"undone"/)
  }finally{db.close();await rm(root,{recursive:true,force:true})}
})

test('A8 native service prepare is one-use, exact question/roster/N+1 consent and no provider call before Ask',async()=>{
  const {GroupDecisionService}=await import('../apps/daemon/src/teams/group-decision.ts')
  let revision='initial'
  const authority={resolve:async(teamId:string,discussionId:string|null)=>({teamId,discussionId,projectId:'project',workspaceId:'workspace',generation:revision,leader:'lead',members:['lead','worker','other']}),save:async()=> 'memory',archive:async()=>{}}
  const calls:string[]=[]
  const runner:DecisionRunner={answer:async({botId})=>{calls.push(botId);return {choice:'A',reason:'Safe'}},summarize:async()=>{calls.push('summary');return 'Different options'}}
  const service=new GroupDecisionService(authority,new DecisionLedger(),runner)
  const offer=await service.prepare({teamId:'team',discussionId:'discussion',question:'Safe question'})
  assert.equal(offer.replies,4);assert.deepEqual(calls,[])
  const base={teamId:'team',discussionId:'discussion',question:'Safe question',token:offer.token!,approvedReplies:4}
  await assert.rejects(service.collect({...base,question:'Changed'}),/consent|scope|changed/i)
  await assert.rejects(service.collect({...base,approvedReplies:3}),/consent/i)
  const pair=await Promise.allSettled([service.collect(base),service.collect(base)])
  assert.equal(pair.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(pair.filter(x=>x.status==='rejected').length,1)
  assert.deepEqual(calls,['lead','worker','other','summary'])
  const stale=await service.prepare({teamId:'team',discussionId:'discussion',question:'Safe question'})
  revision='changed'
  await assert.rejects(service.collect({...base,token:stale.token!}),/scope changed/i)
  assert.equal(calls.length,4)
})

test('A8 cancel quarantines an unconfirmed native runner instead of replaying the group',async()=>{
  const {GroupDecisionService}=await import('../apps/daemon/src/teams/group-decision.ts')
  const authority={resolve:async(teamId:string,discussionId:string|null)=>({teamId,discussionId,projectId:'p',workspaceId:'w',generation:'g',leader:'lead',members:['lead','worker','other']}),save:async()=> 'memory',archive:async()=>{}}
  const calls:string[]=[]
  let entered:()=>void=()=>{}
  const started=new Promise<void>(resolve=>{entered=resolve})
  const runner:DecisionRunner={answer:async({botId})=>{
    calls.push(botId)
    if(botId==='lead'){entered();return await new Promise<{choice:string;reason:string}>(()=>{})}
    return {choice:'B',reason:'Safe'}
  },summarize:async()=>{calls.push('summary');return 'must not happen'}}
  const service=new GroupDecisionService(authority,new DecisionLedger(),runner)
  const input={teamId:'team',discussionId:'discussion',question:'Safe question'}
  const prepared=await service.prepare(input)
  const pending=service.collect({...input,token:prepared.token!,approvedReplies:4})
  const rejected=assert.rejects(pending,/termination unconfirmed/i)
  await started
  service.cancel({...input,token:prepared.token!})
  await rejected
  await assert.rejects(service.prepare(input),/termination unconfirmed/i)
  assert.equal(calls.includes('summary'),false)
  assert.equal(calls.includes('other'),false)
})
