import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { handoffShot, handoffViewport, handoffViewports } from './helpers/conflict-handoff-shots.ts'

/** The only provider program in the test's PATH named codex. No credentials/HTTP/API/inference;
 * this fixture writes to ONE fixed file in its disposable checkout. No application IPC is replaced. */
async function fakePeer(bin: string, checkout: string) {
  const exe = join(bin, 'codex')
  await writeFile(exe, '#!' + process.execPath + '\n' + `
const fs = require('node:fs'), crypto = require('node:crypto'), path = require('node:path')
if(process.argv.includes('--version')) { console.log('codex-cli 0.172.0'); process.exit(0) }
const root = ${JSON.stringify(checkout)}, threads = new Map()
const out = obj => console.log(JSON.stringify(obj))
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
 const m = JSON.parse(line), p=m.params||{}, reply = result => out({id:m.id,result})
 if(m.id === undefined)return
 if(m.method==='initialize') return reply({userAgent:'codex-fixture/0.172.0'})
 if(m.method==='account/read')return reply({account:{type:'chatgpt',planType:'fixture'},requiresOpenaiAuth:true})
 if(m.method==='account/rateLimits/read')return reply({rateLimits:{primary:null,secondary:null}})
 if(m.method==='model/list')return reply({data:[{id:'gpt-5-codex',displayName:'Fixture',supportedReasoningEfforts:[{reasoningEffort:'medium'}]}],nextCursor:null})
 if(m.method==='thread/start'){ const id=crypto.randomUUID();threads.set(id,p.cwd);return reply({thread:{id}}) }
 if(m.method==='thread/read'||m.method==='thread/resume')return reply({thread:{id:p.threadId}})
 if(m.method==='turn/start'){
   const turnId=crypto.randomUUID(), threadId=p.threadId
   if(threads.get(threadId)!==root) return out({id:m.id,error:{code:1,message:'fixture refuses a different checkout'}})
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

test('A1 actual app: two deterministic offline file writes, symmetric warning, diff, keep both and targeted Stop', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-a1-'))
  const work = join(root,'checkout'), bin=join(root,'bin'), home=join(root,'home')
  await Promise.all([mkdir(work),mkdir(bin),mkdir(home)])
  await fakePeer(bin, work)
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
      await page.reload();await page.getByRole('textbox',{name:'Message '+bot.name}).waitFor()
    }
    const start=async(bot:typeof ids[number])=>{
      await openChat(bot)
      const box=page.getByRole('textbox',{name:'Message '+bot.name});await box.fill('Write to the fixture file.');await box.press('Enter')
      const handle=await page.waitForFunction(async item=>(await window.ghostBot!.listSessions({agentId:item.id,limit:20})).sessions.find(s=>s.id===item.session)?.activeRunId,bot)
      return await handle.jsonValue() as string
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
    await card.getByRole('button',{name:'Keep both'}).click();await card.waitFor({state:'detached'})
    // Returning to a chat must not require a reload to Stop a chosen writer: exercise the
    // other chat in a fresh renderer, keeping its own explicit actor selection.
    await openChat(b!);await card.getByRole('button',{name:'Stop a writer of shared.txt'}).click()
    await page.getByRole('menuitem',{name:/Stop A1 Alpha/}).click()
    await page.waitForFunction(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',arun)
    assert.equal(await page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status,brun),'running')
    await card.waitFor({state:'detached'})
    assert.equal(await readFile(join(work,'shared.txt'),'utf8'),bothContent)
    await page.evaluate(id=>window.ghostBot!.cancelRun(id),brun)
    await page.waitForFunction(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',brun)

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
    const groupWriters=await page.evaluate(async g=>{
      const bridge=window.ghostBot!,inventory=await bridge.listProjectWorktrees(g.projectId)
      if(inventory.kind!=='git') throw new Error('Missing fixture checkout')
      const view=await bridge.listProjectConflicts!({projectId:g.projectId,worktreeId:inventory.worktreeId,
        audience:{kind:'group',teamId:g.teamId,teamRunId:g.teamRunId}})
      return view.conflicts.find(f=>f.path==='shared.txt')?.writers
    },group)
    assert.equal(groupWriters?.length,2)
    const chosen=groupWriters!.find(w=>w.botId===a!.id)!, other=groupWriters!.find(w=>w.botId===b!.id)!
    assert.ok(chosen && other)
    for(const view of handoffViewports) {
      await handoffViewport(app,page,view)
      await handoffShot(page,'A1','GroupConflictMain',view,()=>card.getByText('shared.txt',{exact:true}).waitFor())
    }
    await card.getByRole('button',{name:'View diff'}).click()
    await diff.getByText(/fixture edit/).first().waitFor()
    await diff.getByRole('button',{name:'Back to chat'}).click()
    await card.getByRole('button',{name:'Stop a writer of shared.txt'}).click()
    await page.getByRole('menuitem',{name:/Stop A1 Alpha/}).click()
    await page.waitForFunction(async id=>(await window.ghostBot!.getRun(id)).status==='cancelled',chosen.runId)
    assert.equal(await page.evaluate(async id=>(await window.ghostBot!.getRun(id)).status,other.runId),'running')
    await card.waitFor({state:'detached'})
    assert.equal((await readFile(join(work,'shared.txt'),'utf8')).split('fixture edit ').length-1,4)
    await page.evaluate(id=>window.ghostBot!.cancelTeamRun(id),group.teamRunId)
  } finally { await app.close().catch(()=>{});await rm(root,{recursive:true,force:true}) }
})
