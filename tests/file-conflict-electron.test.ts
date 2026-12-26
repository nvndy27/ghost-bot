import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { handoffShot, handoffViewport, handoffViewports } from './helpers/conflict-handoff-shots.ts'

// Playwright's async waitForFunction can treat a pending Promise as truthy.
// Poll actual awaited IPC results within the same 15-second default deadline.
async function pollResolved<T>(label:string,read:()=>Promise<T>,accept:(value:T)=>boolean,interval=100):Promise<T>{
  const deadline=performance.now()+15_000
  for(;;){
    const remaining=deadline-performance.now()
    if(remaining<=0)throw new Error('Timed out waiting for '+label)
    let timer:ReturnType<typeof setTimeout>|undefined
    let value:T
    try{
      value=await Promise.race([read(),new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>reject(new Error('Timed out waiting for '+label)),remaining)
      })])
    }finally{clearTimeout(timer)}
    if(performance.now()>deadline)throw new Error('Timed out waiting for '+label)
    if(accept(value))return value
    await delay(Math.min(interval,Math.max(0,deadline-performance.now())))
  }
}

/** The only provider program in the test's PATH named codex. No credentials/HTTP/API/inference;
 * this fixture writes to ONE fixed relative file in either of two allowlisted, disposable
 * linked checkouts. No application IPC is replaced. */
async function fakePeer(bin: string, checkouts: readonly string[]) {
  const exe = join(bin, 'codex')
  await writeFile(exe, '#!' + process.execPath + '\n' + `
const fs = require('node:fs'), crypto = require('node:crypto'), path = require('node:path')
if(process.argv.includes('--version')) { console.log('codex-cli 0.172.0'); process.exit(0) }
const roots = ${JSON.stringify(checkouts)}, threads = new Map()
const out = obj => console.log(JSON.stringify(obj))
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
 const m = JSON.parse(line), p=m.params||{}, reply = result => out({id:m.id,result})
 if(m.id === undefined)return
 if(m.method==='initialize') return reply({userAgent:'codex-fixture/0.172.0'})
 if(m.method==='account/read')return reply({account:{type:'chatgpt',planType:'fixture'},requiresOpenaiAuth:true})
 if(m.method==='account/rateLimits/read')return reply({rateLimits:{primary:null,secondary:null}})
 if(m.method==='model/list')return reply({data:[{id:'gpt-5-codex',displayName:'Fixture',supportedReasoningEfforts:[{reasoningEffort:'medium'}]}],nextCursor:null})
 if(m.method==='thread/start'||m.method==='thread/resume'){
   if(!roots.includes(p.cwd)) return out({id:m.id,error:{code:1,message:'fixture refuses a different checkout'}})
   const id=m.method==='thread/start'?crypto.randomUUID():p.threadId
   threads.set(id,p.cwd);return reply({thread:{id}})
 }
 if(m.method==='thread/read')return reply({thread:{id:p.threadId}})
 if(m.method==='turn/start'){
   const turnId=crypto.randomUUID(), threadId=p.threadId, root=threads.get(threadId)
   if(!roots.includes(root)) return out({id:m.id,error:{code:1,message:'fixture refuses a different checkout'}})
   reply({turn:{id:turnId}})
   fs.appendFileSync(path.join(root,'shared.txt'),'fixture edit '+turnId+'\\n')
   out({method:'item/completed',params:{threadId,turnId,item:{id:crypto.randomUUID(),type:'fileChange',status:'completed',
      changes:[{path:'shared.txt',kind:{type:'update'},diff:''}]}}})
   out({method:'item/agentMessage/delta',params:{threadId,turnId,delta:'Edited shared.txt. Waiting for Stop.'}})
   return
 }
 if(m.method==='turn/interrupt'){
   reply({});out({method:'turn/completed',params:{threadId:p.threadId,turn:{id:p.turnId,status:'interrupted'}}});return
 }
 return reply({})
})
`)
  await chmod(exe, 0o700)
}

test('A1 actual app: same and linked checkouts, anonymous dirty paths, symmetric warning, diffs, keep both and targeted Stop', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-a1-'))
  const work = join(root,'checkout'), linked=join(root,'linked'), bin=join(root,'bin'), home=join(root,'home')
  await Promise.all([mkdir(work),mkdir(bin),mkdir(home)])
  await fakePeer(bin, [work,linked])
  const git = (...args:string[]) => execFileSync('/usr/bin/git',args,{cwd:work,env:{PATH:'/usr/bin:/bin',HOME:home,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',
    GIT_AUTHOR_NAME:'Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid'}})
  git('init','-qb','main');await writeFile(join(work,'shared.txt'),'baseline\n');git('add','shared.txt');git('commit','-qm','baseline')
  // Isolated profile + local fake Codex protocol exercises the normal writable adapter path.
  // Stock mock-offline's simulated writes do NOT constitute actor evidence.
  const app = await launchWorkspaceElectron(join(root,'app'),{chromiumSandbox:true,env:{
    HOME:home,XDG_CONFIG_HOME:join(home,'config'),PATH:bin+':/usr/bin:/bin',GHOST_BOT_RUNTIME_MODE:'codex',
    GHOST_BOT_CODEX_PROFILE_DIR:join(home,'fixture-profile'),GHOST_SECRET_STORE_MODE:'unavailable',
  }})
  try {
    const page=await app.firstWindow();page.setDefaultTimeout(15000)
    await page.getByRole('textbox',{name:/^Message /}).waitFor()
    const permissions=page.getByRole('button',{name:'Ask every time',exact:true})
    if(await permissions.isVisible())await permissions.click()
    await app.evaluate(({BrowserWindow,dialog},p)=>{BrowserWindow.getAllWindows()[0].focus();dialog.showOpenDialog=async()=>({canceled:false,filePaths:[p]})},work)
    const ids=await page.evaluate(async work=>{
      const bridge=window.ghostBot!, project=(await bridge.addProject())!.projectId
      const seed=(await bridge.listBots()).bots[0]!
      const create=async(name:string)=>{
        const bot=await bridge.createBot({name,description:'',instructions:'',avatar:seed.avatar,runtimeId:'codex',
          modelId:'gpt-5-codex',effort:'medium',workspacePath:work,projectId:project,permission:'ask-approval'})
        const session=(await bridge.listSessions({agentId:bot.id,limit:10})).sessions[0]?.id ??
          (await bridge.createSession({agentId:bot.id,title:name})).id
        await bridge.setActiveSession({agentId:bot.id,sessionId:session})
        return {id:bot.id,name,session,project}
      }
      return [await create('A1 Alpha'),await create('A1 Beta')]
    },work)
    const openChat=async(bot:typeof ids[number])=>{
      await page.evaluate(async item=>{await window.ghostBot!.setActiveSession({agentId:item.id,sessionId:item.session});await window.ghostBot!.setActiveBot(item.id)},bot)
      await page.reload()
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].focus())
      await page.waitForFunction(()=>!document.hidden)
      await page.getByRole('textbox',{name:'Message '+bot.name}).waitFor()
    }
    const start=async(bot:typeof ids[number])=>{
      await openChat(bot)
      const box=page.getByRole('textbox',{name:'Message '+bot.name});await box.fill('Write to the fixture file.');await box.press('Enter')
      const runId=await pollResolved('fixture run admission',()=>page.evaluate(async item=>(await window.ghostBot!.listSessions({agentId:item.id,limit:20})).sessions.find(s=>s.id===item.session)?.activeRunId,bot),value=>typeof value==='string'&&value.length>0)
      assert.ok(typeof runId==='string'&&runId.length>0)
      // A queued/running row alone does not prove that the fake provider completed
      // the structured write. Keep the first run alive while its write event is
      // recorded before navigating to another chat (which also starts Git reads).
      await pollResolved('structured fixture write',()=>page.evaluate(async id=>{
        const bridge=window.ghostBot!,run=await bridge.getRun(id)
        if(['failed','cancelled','interrupted','completed'].includes(run.status)) throw new Error('Fixture writer ended before its structured write: '+run.status)
        const result=await bridge.getRunEvents({runId:id,afterSeq:0,limit:100})
        return result.events.some(event=>event.type==='tool.completed' && event.payload.toolName==='fileChange' && event.payload.summary==='ok')
      },runId),value=>value===true)
      return runId
    }
    const [a,b]=ids
    const arun=await start(a!),brun=await start(b!)
    const card=page.getByRole('region',{name:'File conflicts'});await card.getByText('shared.txt',{exact:true}).waitFor()
    assert.equal(await card.count(),1)
    const bothContent=await readFile(join(work,'shared.txt'),'utf8')
    assert.equal(bothContent.split('fixture edit ').length-1,2)
    // Both exact participating chats get it. No fixture fills/modifies the renderer or its bridge.
    await openChat(a!);await card.getByText('shared.txt',{exact:true}).waitFor()
    for(const view of handoffViewports) {
      await handoffViewport(app,page,view)
      await card.getByRole('button',{name:'Stop a writer of shared.txt'}).click()
      const menu=page.getByRole('menu',{name:'Stop a writer of shared.txt'})
      await handoffShot(page,'A1','ConflictMain',view,()=>menu.getByRole('menuitem',{name:/Stop A1 Beta/}).waitFor())
      await page.keyboard.press('Escape');await menu.waitFor({state:'detached'})
    }
    await card.getByRole('button',{name:'View diff'}).click()
    const diff=page.getByRole('region',{name:'File conflict diff'});await diff.getByText(/fixture edit/).first().waitFor()
    await diff.getByRole('button',{name:'Back to chat'}).click()
    // Integrated A1+A2: selecting a search result in this SAME active chat
    // must retire its diff without refocusing the old View diff button.
    await card.getByRole('button',{name:'View diff'}).click()
    await diff.getByText(/fixture edit/).first().waitFor()
    const messageId=await page.evaluate(async sessionId=>{
      const {messages}=await window.ghostBot!.listMessages({sessionId,limit:20})
      const id=messages.find(m=>m.role==='user' && m.text.includes('Write to the fixture file.'))?.id
      if(!id) throw new Error('Missing actual persisted writer prompt')
      return id
    },a!.session)
    const search=page.getByRole('textbox',{name:'Search bots, groups and projects',exact:true})
    await page.keyboard.press('Control+k')
    await search.fill('Write to the fixture file')
    await page.getByRole('region',{name:'Chat search results'}).locator(`[data-search-message-id="${messageId}"]`).click()
    await diff.waitFor({state:'detached'})
    const selected=page.locator(`main.gb-center [data-search-current="true"][data-search-message-id="${messageId}"]`)
    await selected.waitFor()
    assert.equal(await selected.evaluate(el=>document.activeElement===el),true)
    await search.focus();await page.keyboard.press('Escape')
    assert.equal(await search.inputValue(),'')
    await selected.waitFor({state:'detached'})
    assert.equal(await diff.count(),0,'Clearing a search must not resurrect the previous diff')
    assert.equal(await search.evaluate(el=>document.activeElement===el),true)
    await card.getByRole('button',{name:'Keep both'}).click();await card.waitFor({state:'detached'})
    // Returning to a chat must not require a reload to Stop a chosen writer: exercise the
    // other chat in a fresh renderer, keeping its own explicit actor selection.
    await openChat(b!);await card.getByRole('button',{name:'Stop a writer of shared.txt'}).click()
    await page.getByRole('menuitem',{name:/Stop A1 Alpha/}).click()
    await pollResolved('fixture run cancellation',()=>page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',arun),value=>value===true)
    assert.equal(await page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status,brun),'running')
    await card.waitFor({state:'detached'})
    assert.equal(await readFile(join(work,'shared.txt'),'utf8'),bothContent)
    await page.evaluate(id=>window.ghostBot!.cancelRun(id),brun)
    await pollResolved('fixture run cancellation',()=>page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',brun),value=>value===true)

    // Same isolated fake executable; create two ordinary (not private-task) child runs.
    // The production coordinator creates each dispatch link; the test never seeds actor IDs.
    const group=await page.evaluate(async ([alpha,beta])=>{
      const bridge=window.ghostBot!
      const g=await bridge.createTeam({name:'A1 writers',leadBotId:alpha!.id,memberBotIds:[alpha!.id,beta!.id],projectId:alpha!.project})
      await bridge.startTeamRun({teamId:g.id,goal:'Offline fixture edits',idempotencyKey:'a1-offline-group',
        autoExecute:true,plan:{summary:'Two parallel fixture writes',tasks:[alpha!,beta!].map((bot,i)=>({
          planKey:'edit_'+i,assignedBotId:bot.id,prompt:'Write the fixture file.',dependsOn:[],
        }))}})
      const parent=(await bridge.listTeamRuns(g.id)).runs[0]?.id
      if(typeof parent!=='string') throw new Error('Missing fixture group run')
      return {teamId:g.id,teamRunId:parent,projectId:alpha!.project}
    },ids)
    await page.reload()
    await page.getByText('A1 writers',{exact:true}).first().click()
    await card.getByText('shared.txt',{exact:true}).waitFor()
    const groupWriters=await pollResolved('exact group writer evidence',()=>page.evaluate(async g=>{
      try {
        const bridge=window.ghostBot!,inventory=await bridge.listProjectWorktrees(g.projectId)
        if(inventory.kind!=='git') throw new Error('Missing fixture checkout')
        const view=await bridge.listProjectConflicts!({projectId:g.projectId,worktreeId:inventory.worktreeId,
          audience:{kind:'group',teamId:g.teamId,teamRunId:g.teamRunId}})
        return view.conflicts.find(f=>f.path==='shared.txt' && f.writers.length===2)?.writers ?? false
      } catch(error) {
        if(error instanceof Error && error.message.includes('Project inspection is busy')) return false
        throw error
      }
    },group),value=>Array.isArray(value)&&value.length===2,250)
    assert.ok(groupWriters)
    assert.equal(groupWriters?.length,2)
    const chosen=groupWriters!.find(w=>w.botId===a!.id)!, other=groupWriters!.find(w=>w.botId===b!.id)!
    assert.ok(chosen && other)
    for(const view of handoffViewports) {
      await handoffViewport(app,page,view)
      await handoffShot(page,'A1','GroupConflictMain',view,()=>card.getByText('shared.txt',{exact:true}).waitFor())
    }
    // A real external process/opaque write has no authenticated writer event.
    // The active ordinary group may see the scoped dirty path, not an invented bot.
    await writeFile(join(work,'shell-only.txt'),'external process fixture\n')
    await handoffViewport(app,page,handoffViewports[0])
    const openPanel=page.getByRole('button',{name:'Open panel',exact:true})
    if(await openPanel.isVisible()) await openPanel.click()
    const unknownRow=page.getByRole('region',{name:'Files in use'}).getByRole('listitem').filter({hasText:'shell-only.txt'})
    await unknownRow.getByText('Changed by another process',{exact:true}).waitFor()
    assert.equal(await unknownRow.count(),1)
    assert.equal(await unknownRow.getByRole('button').count(),0)
    assert.equal(await unknownRow.locator('[aria-label^="A1 "],[title^="A1 "]').count(),0)
    assert.equal(await card.getByText('shell-only.txt',{exact:true}).count(),0)
    assert.equal(await card.getByRole('button',{name:'Stop a writer of shell-only.txt'}).count(),0)

    await card.getByRole('button',{name:'View diff'}).click()
    await diff.getByText(/fixture edit/).first().waitFor()
    await diff.getByRole('button',{name:'Back to chat'}).click()
    await card.getByRole('button',{name:'Stop a writer of shared.txt'}).click()
    await page.getByRole('menuitem',{name:/Stop A1 Alpha/}).click()
    await pollResolved('fixture run cancellation',()=>page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',chosen.runId),value=>value===true)
    assert.equal(await page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status,other.runId),'running')
    await card.waitFor({state:'detached'})
    assert.equal((await readFile(join(work,'shared.txt'),'utf8')).split('fixture edit ').length-1,4)
    await page.evaluate(id=>window.ghostBot!.cancelTeamRun(id),group.teamRunId)
    await pollResolved('fixture run cancellation',()=>page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',other.runId),value=>value===true)

    // Register a genuine linked worktree of the same repository through the real native
    // folder picker. Both fixed checkouts are disposable fixture directories.
    git('worktree','add','-qb','linked',linked)
    await app.evaluate(({BrowserWindow,dialog},p)=>{BrowserWindow.getAllWindows()[0].focus();dialog.showOpenDialog=async()=>({canceled:false,filePaths:[p]})},linked)
    const peer=await page.evaluate(async path=>{
      const bridge=window.ghostBot!,project=(await bridge.addProject())!.projectId
      const seed=(await bridge.listBots()).bots[0]!
      const name='A1 Linked'
      const bot=await bridge.createBot({name,description:'',instructions:'',avatar:seed.avatar,runtimeId:'codex',
        modelId:'gpt-5-codex',effort:'medium',workspacePath:path,projectId:project,permission:'ask-approval'})
      const session=(await bridge.listSessions({agentId:bot.id,limit:10})).sessions[0]?.id ??
        (await bridge.createSession({agentId:bot.id,title:name})).id
      await bridge.setActiveSession({agentId:bot.id,sessionId:session})
      return {id:bot.id,name,session,project}
    },linked)
    const mainCrossRun=await start(a!),linkedCrossRun=await start(peer)
    await card.getByText('shared.txt',{exact:true}).waitFor()
    await card.getByText(/Different worktrees/).waitFor()
    const evidence=await pollResolved('linked worktree writer evidence',()=>page.evaluate(async ({a,peer})=>{
      try {
        const bridge=window.ghostBot!,inventory=await bridge.listProjectWorktrees(a.project)
        if(inventory.kind!=='git') throw new Error('Missing main worktree')
        const enrolled=inventory.worktrees.find(tree=>tree.projectId===peer.project)
        if(!enrolled || enrolled.worktreeId===inventory.worktreeId) throw new Error('Missing separately enrolled linked checkout')
        const view=await bridge.listProjectConflicts!({projectId:peer.project,worktreeId:enrolled.worktreeId,
          audience:{kind:'chat',botId:peer.id,sessionId:peer.session}})
        return view.conflicts.find(file=>file.path==='shared.txt' && file.differentWorktrees) ?? false
      } catch(error) {
        if(error instanceof Error && error.message.includes('Project inspection is busy')) return false
        throw error
      }
    },{a:a!,peer}),value=>value!==false&&value.differentWorktrees===true,250)
    assert.ok(evidence)
    assert.equal(evidence?.differentWorktrees,true)
    assert.deepEqual(new Set(evidence?.writers.map(w=>w.runId)),new Set([mainCrossRun,linkedCrossRun]))
    assert.equal(new Set(evidence?.writers.map(w=>w.worktreeId)).size,2)
    const mainText=await readFile(join(work,'shared.txt'),'utf8'),linkedText=await readFile(join(linked,'shared.txt'),'utf8')
    assert.equal(mainText.split('fixture edit ').length-1,5)
    assert.equal(linkedText.split('fixture edit ').length-1,1)
    const mainLine=mainText.trim().split('\n').at(-1)!,linkedLine=linkedText.trim().split('\n').at(-1)!
    assert.notEqual(mainLine,linkedLine)
    await card.getByRole('button',{name:'View diff'}).click()
    await diff.getByText('Different worktrees',{exact:true}).waitFor()
    const select=diff.getByRole('combobox',{name:'Worktree'})
    await diff.getByText(linkedLine,{exact:false}).waitFor()
    assert.equal(await diff.getByText(mainLine,{exact:false}).count(),0)
    await select.selectOption({label:'A1 Alpha'})
    await diff.getByText(mainLine,{exact:false}).waitFor()
    assert.equal(await diff.getByText(linkedLine,{exact:false}).count(),0)
    await diff.getByRole('button',{name:'Back to chat'}).click()
    await card.getByRole('button',{name:'Stop a writer of shared.txt'}).click()
    await page.getByRole('menuitem',{name:/Stop A1 Alpha/}).click()
    await pollResolved('fixture run cancellation',()=>page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',mainCrossRun),value=>value===true)
    assert.equal(await page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status,linkedCrossRun),'running')
    assert.equal(await readFile(join(work,'shared.txt'),'utf8'),mainText)
    assert.equal(await readFile(join(linked,'shared.txt'),'utf8'),linkedText)
    await page.evaluate(id=>window.ghostBot!.cancelRun(id),linkedCrossRun)
    await pollResolved('fixture run cancellation',()=>page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',linkedCrossRun),value=>value===true)
  } finally { await app.close().catch(()=>{});await rm(root,{recursive:true,force:true}) }
})
