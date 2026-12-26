import assert from 'node:assert/strict'
import test from 'node:test'
import { correctionPhrase, repeatedCorrection } from '../apps/daemon/src/memory/remember-correction.ts'

test('only explicit, reusable, safe corrections; no credentials, tool output, quotes or arbitrary text', () => {
  assert.equal(correctionPhrase('Please use tabs instead of spaces.'), 'Use tabs instead of spaces.')
  assert.equal(correctionPhrase('Không dùng tab, hãy dùng dấu cách.'), 'Không dùng tab, hãy dùng dấu cách.')
  for (const value of ['password is hidden', 'Please use password instead of token.', 'Please use sk-0123456789abcdefgh instead of tabs.', 'Please use tabs instead of spaces.\nsecret', '"Please use tabs instead of spaces."', 'Please use my secret instead of the previous one']) {
    assert.equal(correctionPhrase(value), null)
  }
})
test('second distinct correction only, with original wording', () => {
  const a = { id: 'a', text: 'Please use tabs instead of spaces.' }
  const b = { id: 'b', text: 'Please use TABS instead of spaces.' }
  assert.equal(repeatedCorrection([a], 'a'), null)
  assert.equal(repeatedCorrection([a, a], 'a'), null)
  assert.equal(repeatedCorrection([a,b], 'b')?.text, 'Use TABS instead of spaces.')
  assert.equal(repeatedCorrection([a,b,{...b,id:'c'}], 'c'), null)
})

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readDirectoryIdentity } from '../apps/daemon/src/projects/directory.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { SettingsRepository } from '../apps/daemon/src/settings/repository.ts'
import { MemoryService } from '../apps/daemon/src/memory/service.ts'
import { RememberCorrectionService } from '../apps/daemon/src/memory/remember-correction.ts'

test('real profile: explicit memory once, No persistent, linked sessions denied, edited secrets rejected and Undo exact id', async () => {
  const dir=await mkdtemp(join(tmpdir(),'remember-'))
  const db=await openGhostBotDatabase(dir)
  const settings=new SettingsRepository(db), memory=new MemoryService(db,settings)
  const now='2026-12-26T01:00:00.000Z'
  const sql=db.sqlite
  const bot='bot_remember'
  function chat(id:string) {
    sql.prepare(`INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`).run(id,bot,'local','mock',id,now,now)
  }
  function exchange(session:string,n:number,text:string,config='{}') {
    const run=session+'_run'+n
    sql.prepare(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,started_at,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,'completed',?,?)`).run(run,session,bot,run,'mock','mock-model','medium','read-only',config,now,now)
    const insert=sql.prepare(`INSERT INTO messages(id,session_id,role,content_json,seq_order,status,created_at,updated_at,run_id) VALUES(?,?,?,?,?,'complete',?,?,?)`)
    insert.run(run+'u',session,'user',JSON.stringify({text}),n*2,now,now,run)
    insert.run(run+'a',session,'assistant',JSON.stringify({text:'Okay'}),n*2+1,now,now,run)
    return {sessionId:session,replyId:run+'a'}
  }
  try {
    sql.prepare(`INSERT INTO agents(id,name,description,instructions,avatar_json,runtime_id,model_id,effort,workspace_path,permission_mode,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(bot,'Remember bot','','','{}','mock','mock-model','medium',dir,'read-only',now,now)
    const service=()=>new RememberCorrectionService(db,memory)
    const projectId=randomUUID(),generation=randomUUID()
    const identity=await readDirectoryIdentity(dir,AbortSignal.timeout(5000))
    sql.prepare('INSERT INTO workspace_projects VALUES(?,?,?,?,?,?,?,?,?)').run(projectId,'Remember fixture',dir,identity.device,identity.inode,identity.mount,identity.birth,identity.mountEpoch,generation)
    sql.prepare('UPDATE agents SET project_id=? WHERE id=?').run(projectId,bot)
    chat('chat_no')
    const first=exchange('chat_no',1,'Please use tabs instead of spaces.')
    assert.equal(await service().get(first),null)
    const second=exchange('chat_no',2,'Please use tabs instead of spaces.')
    assert.equal((await service().get(second))?.text,'Use tabs instead of spaces.')
    assert.equal((await service().get(second))?.state,'pending')
    await service().decide({...second,action:'no'})
    assert.equal(await service().get(second),null)
    const reopened=await openGhostBotDatabase(dir)
    const reopenedMemory=new MemoryService(reopened,new SettingsRepository(reopened))
    try { assert.equal(await new RememberCorrectionService(reopened,reopenedMemory).get(second),null) }
    finally { reopenedMemory.close();reopened.close() }
    chat('chat_no_again')
    exchange('chat_no_again',1,'Please use tabs instead of spaces.')
    assert.equal(await service().get(exchange('chat_no_again',2,'Please use tabs instead of spaces.')),null)
    chat('chat_yes')
    exchange('chat_yes',1,'Please use pnpm instead of npm.')
    const yes=exchange('chat_yes',2,'Please use pnpm instead of npm.')
    await assert.rejects(service().decide({...yes,action:'yes',scope:'bot',content:'password = not-for-memory'}),/supported/)
    const preview=await service().get(yes),workspaceId=preview?.workspaceId,workspaceRevision=preview?.workspaceRevision
    assert.ok(workspaceId&&workspaceRevision)
    const moved=await mkdtemp(join(dir,'moved-'))
    sql.prepare('UPDATE agents SET workspace_path=? WHERE id=?').run(moved,bot)
    await assert.rejects(service().decide({...yes,action:'yes',scope:'workspace',workspaceId,workspaceRevision,content:'Use yarn instead of npm.'}),/workspace changed/)
    sql.prepare('UPDATE agents SET workspace_path=? WHERE id=?').run(dir,bot)
    sql.prepare('UPDATE workspace_projects SET generation=? WHERE id=?').run(randomUUID(),projectId)
    await assert.rejects(service().decide({...yes,action:'yes',scope:'workspace',workspaceId,workspaceRevision,content:'Use yarn instead of npm.'}),/workspace|project/i)
    sql.prepare('UPDATE agents SET project_id=NULL WHERE id=?').run(bot)
    assert.equal((await service().get(yes))?.workspaceId,undefined)
    await assert.rejects(service().decide({...yes,action:'yes',scope:'workspace',workspaceId,workspaceRevision,content:'Use yarn instead of npm.'}),/workspace|project/i)
    sql.prepare('UPDATE agents SET project_id=? WHERE id=?').run(projectId,bot)
    settings.updateSettings({memory:{enabled:false}})
    await assert.rejects(service().decide({...yes,action:'yes',scope:'bot',content:'Use yarn instead of npm.'}),/disabled/)
    settings.updateSettings({memory:{enabled:true}})
    const unrelated = await memory.createMemory({scope:{kind:'bot',botId:bot},category:'instruction_note',content:'Separate note',tags:[]})
    await Promise.all([service().decide({...yes,action:'yes',scope:'bot',content:'Use yarn instead of npm.'}),service().decide({...yes,action:'yes',scope:'bot',content:'Use yarn instead of npm.'})])
    assert.equal((await service().get(yes))?.state,'saved')
    const third=exchange('chat_yes',3,'Please use pnpm instead of npm.')
    assert.equal(await service().get(third),null)
    assert.equal((await service().get(yes))?.state,'saved')
    chat('chat_other')
    exchange('chat_other',1,'Please use pnpm instead of npm.')
    const other=exchange('chat_other',2,'Please use pnpm instead of npm.')
    assert.equal(await service().get(other),null)
    await service().decide({...other,action:'undo'})
    assert.equal((await service().get(yes))?.state,'saved')
    const all = await memory.listMemories({botId:bot,scopeKind:'bot',includeArchived:false,includeUserWide:false,limit:50,offset:0})
    assert.equal(all.records.filter(r=>r.content==='Use yarn instead of npm.').length,1)
    await service().decide({...yes,action:'undo'})
    const remaining = await memory.listMemories({botId:bot,scopeKind:'bot',includeArchived:false,includeUserWide:false,limit:50,offset:0})
    assert.deepEqual(remaining.records.map(r=>r.id),[unrelated.id])
    chat('chat_group')
    exchange('chat_group',1,'Use single quotes instead of double quotes.')
    const group=exchange('chat_group',2,'Use single quotes instead of double quotes.')
    sql.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run('teams.child-session:chat_group','"group"',now)
    assert.equal(await service().get(group),null)
    chat('chat_bad')
    exchange('chat_bad',1,'Use single quotes instead of double quotes.')
    assert.equal(await service().get(exchange('chat_bad',2,'Use single quotes instead of double quotes.','null')),null)
    assert.equal(await service().get({...yes,sessionId:'chat_no'}),null)
    chat('chat_three')
    const corrections=['Use typescript instead of javascript.','Use english instead of vietnamese.','Use lf instead of crlf.','Use javascript instead of typescript.']
    let fourth:{sessionId:string;replyId:string}|undefined
    for(let i=0;i<corrections.length;i++){
      exchange('chat_three',i*2+1,corrections[i]!)
      const candidate=exchange('chat_three',i*2+2,corrections[i]!)
      if(i<3){assert.equal((await service().get(candidate))?.state,'pending');await service().decide({...candidate,action:'no'})}
      else{fourth=candidate;assert.equal(await service().get(candidate),null)}
    }
    assert.ok(fourth)
    await assert.rejects(service().decide({...fourth,action:'yes',scope:'bot',content:corrections[3]!}),{code:'CORRECTION_UNAVAILABLE'})
    chat('chat_other_refusal')
    exchange('chat_other_refusal',1,corrections[3]!)
    assert.equal((await service().get(exchange('chat_other_refusal',2,corrections[3]!)))?.state,'pending')
    chat('chat_private_binding')
    exchange('chat_private_binding',1,'Use double quotes instead of single quotes.')
    const hidden=exchange('chat_private_binding',2,'Use double quotes instead of single quotes.')
    sql.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run('teams.private-task-meta:fake',JSON.stringify({sessionId:hidden.sessionId}),now)
    assert.equal(await service().get(hidden),null)
    chat('chat_race')
    exchange('chat_race',1,'Use crlf instead of lf.')
    const race=exchange('chat_race',2,'Use crlf instead of lf.')
    assert.equal((await service().get(race))?.state,'pending')
    const before=sql.prepare('SELECT count(*) AS n FROM memories').get()?.n
    const pending=service().decide({...race,action:'yes',scope:'bot',content:'Use crlf instead of lf.'})
    settings.updateSettings({memory:{enabled:false}})
    await assert.rejects(pending,/disabled/i)
    assert.equal(sql.prepare('SELECT count(*) AS n FROM memories').get()?.n,before)
    settings.updateSettings({memory:{enabled:true}})
    chat('chat_race_route')
    exchange('chat_race_route',1,'Use spaces instead of tabs.')
    const routed=exchange('chat_race_route',2,'Use spaces instead of tabs.')
    const racing=service().decide({...routed,action:'yes',scope:'bot',content:'Use spaces instead of tabs.'})
    sql.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES(?,?,?)').run('teams.session-binding:late',JSON.stringify(routed.sessionId),now)
    await assert.rejects(racing,{code:'CORRECTION_UNAVAILABLE'})
    assert.equal(sql.prepare('SELECT count(*) AS n FROM memories').get()?.n,before)
    // Two established bots at the same project workspace see exactly one shared
    // note; an unrelated workspace does not. Explicit user-wide scope is separate.
    const addBot=sql.prepare(`INSERT INTO agents(id,name,description,instructions,avatar_json,runtime_id,model_id,effort,workspace_path,project_id,permission_mode,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    addBot.run('peer','Peer','','','{}','mock','mock-model','medium',dir,projectId,'read-only',now,now)
    addBot.run('outsider','Outsider','','','{}','mock','mock-model','medium',moved,null,'read-only',now,now)
    chat('chat_project')
    exchange('chat_project',1,'Use npm instead of yarn.')
    const shared=exchange('chat_project',2,'Use npm instead of yarn.')
    const scope=await service().get(shared);assert.ok(scope?.workspaceId&&scope.workspaceRevision)
    await service().decide({...shared,action:'yes',scope:'workspace',workspaceId:scope.workspaceId,workspaceRevision:scope.workspaceRevision,content:'Use npm instead of yarn.'})
    const peer=(await memory.listMemories({botId:'peer',scopeKind:'workspace',limit:10,offset:0})).records
    assert.equal(peer.length,1);assert.equal(peer[0]?.content,'Use npm instead of yarn.')
    const outsider=(await memory.listMemories({botId:'outsider',scopeKind:'workspace',limit:10,offset:0})).records
    assert.equal(outsider.length,0)
    await service().decide({...shared,action:'undo'})
    assert.equal((await memory.listMemories({botId:'peer',scopeKind:'workspace',limit:10,offset:0})).records.length,0)
    chat('chat_global')
    exchange('chat_global',1,'Use yarn instead of pnpm.')
    const global=exchange('chat_global',2,'Use yarn instead of pnpm.')
    await service().decide({...global,action:'yes',scope:'user',content:'Use yarn instead of pnpm.'})
    const globalNotes=(await memory.listMemories({scopeKind:'user',includeUserWide:true,limit:10,offset:0})).records
    assert.equal(globalNotes.length,1);assert.equal(globalNotes[0]?.content,'Use yarn instead of pnpm.')
    settings.updateSettings({memory:{enabled:false}})
    await service().decide({...global,action:'undo'})
    assert.equal((await memory.listMemories({scopeKind:'user',includeUserWide:true,limit:10,offset:0})).records.length,0)
    settings.updateSettings({memory:{enabled:true}})
  } finally { memory.close();db.close();await rm(dir,{recursive:true,force:true}) }
})
