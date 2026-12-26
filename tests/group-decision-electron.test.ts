import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,mkdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import type {ElectronApplication} from 'playwright-core'
import {launchWorkspaceElectron} from './helpers/workspace-electron.ts'
import {handoffShot,handoffViewport,handoffViewports} from './helpers/conflict-handoff-shots.ts'

async function poll<T>(read:()=>Promise<T>,accept:(v:T)=>boolean,label:string){
  const end=performance.now()+8000
  while(performance.now()<end){const row=await read();if(accept(row))return row;await delay(50)}
  throw Error('Timed out: '+label)
}
test('A8 actual desktop: exact consent, independent offline options, keyboard Choose, project receipt and Undo, partial missing reply',{timeout:120000},async()=>{
  const root=await mkdtemp(join(tmpdir(),'decision-desktop-'))
  let app:ElectronApplication|undefined
  try{
    const env:Record<string,string>={GHOST_SECRET_STORE_MODE:'unavailable'}
    for(const [key,sub] of Object.entries({HOME:'home',XDG_CONFIG_HOME:'config',XDG_CACHE_HOME:'cache',XDG_DATA_HOME:'data'})){const path=join(root,sub);await mkdir(path,{mode:0o700});env[key]=path}
    const project=join(root,'project'),outside=join(root,'outside')
    await mkdir(project);await mkdir(outside)
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true,env})
    const page=await app.firstWindow();page.setDefaultTimeout(15000)
    const errors:string[]=[];page.on('pageerror',error=>errors.push(String(error)))
    const register=async (path:string)=>{
      await app!.evaluate(({BrowserWindow,dialog},path)=>{BrowserWindow.getAllWindows()[0]!.focus();dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})},path)
      return await page.evaluate(async()=>{const row=await window.ghostBot!.addProject();if(!row)throw Error('Project registration failed');return row.projectId})
    }
    await page.getByRole('textbox',{name:/^Message /}).waitFor()
    const projectId=await register(project),outsideId=await register(outside)
    const create=async(name:string,pid:string,path:string,runtimeId:'mock-offline'|'codex'='mock-offline')=>page.evaluate(async({name,pid,path,runtimeId})=>{
      const bridge=window.ghostBot!,seed=(await bridge.listBots()).bots[0]!
      return (await bridge.createBot({name,description:'',instructions:'',avatar:seed.avatar,runtimeId,modelId:runtimeId==='codex'?'gpt-5-codex':seed.modelId,effort:'medium',workspacePath:path,projectId:pid,permission:'read-only'})).id
    },{name,pid,path,runtimeId})
    const parity=(id:string)=>createHash('sha256').update(id).digest()[0]%2
    const lead=await create('Decision Lead',projectId,project)
    let worker=''
    for(let i=0;i<12&&!worker;i++){const id=await create('Reviewer '+(i+1),projectId,project);if(parity(id)!==parity(lead))worker=id}
    assert.ok(worker,'fixture requires a different independent option')
    const missing=await create('Unavailable Member',projectId,project,'codex')
    const outsider=await create('Outside Bot',outsideId,outside)
    const teams=await page.evaluate(async({lead,worker,missing,projectId})=>{
      const api=window.ghostBot!
      return {main:(await api.createTeam({name:'Decision group',leadBotId:lead,memberBotIds:[lead,worker],projectId})).id,
        partial:(await api.createTeam({name:'Partial decision',leadBotId:lead,memberBotIds:[lead,worker,missing],projectId})).id}
    },{lead,worker,missing,projectId})
    await page.reload()
    const card=page.getByRole('region',{name:'Group decision',exact:true}),main=handoffViewports[0]
    const count=async()=>page.evaluate(async({lead,outsider})=>{
      const api=window.ghostBot!,own=await api.listMemories({botId:lead,scopeKind:'workspace',includeArchived:true,limit:50,offset:0}),foreign=await api.listMemories({botId:outsider,scopeKind:'workspace',includeArchived:true,limit:50,offset:0})
      return {own:own.records,foreign:foreign.records}
    },{lead,outsider})
    const group=async (name:string)=>{
      await page.locator('.gb-left-sidebar').getByText(name,{exact:true}).click()
      await page.getByRole('button',{name:'Discussion',exact:true}).click()
      await page.getByRole('textbox',{name:'Group discussion message'}).waitFor()
      await page.getByRole('button',{name:'Decision',exact:true}).click()
      await card.waitFor()
    }
    await group('Decision group')
    await handoffViewport(app,page,main)
    await handoffShot(page,'A8','DecisionEmpty',main,async()=>{
      assert.equal(await card.getAttribute('data-decision-state'),'empty')
      await card.getByText('This asks 2 bots, 3 replies. You choose the result.',{exact:true}).waitFor()
      assert.equal((await count()).own.length,0)
    })
    await card.getByRole('textbox',{name:'Question'}).fill('Choose a practical approach')
    await card.getByRole('button',{name:'Review ask'}).click()
    await card.getByRole('button',{name:'Ask',exact:true}).waitFor()
    assert.equal((await count()).own.length,0)
    await card.getByRole('button',{name:'Cancel',exact:true}).click()
    await card.getByRole('button',{name:'Review ask'}).waitFor()
    assert.equal((await count()).own.length,0)
    await card.getByRole('button',{name:'Review ask'}).click()
    await card.getByRole('button',{name:'Ask',exact:true}).click()
    await handoffShot(page,'A8','DecisionRunning',main,async()=>{
      await card.getByRole('status').filter({hasText:'Waiting for independent replies'}).waitFor()
      assert.equal(await card.getAttribute('data-decision-state'),'running')
    })
    await card.getByRole('button',{name:/^Choose /}).first().waitFor()
    const options=card.getByRole('button',{name:/^Choose /})
    assert.equal(await options.count(),2)
    assert.equal((await count()).own.length,0)
    assert.equal(await card.locator('.gb-decision-top').count(),0)
    for(const view of handoffViewports){
      await handoffViewport(app,page,view);await card.scrollIntoViewIfNeeded()
      await handoffShot(page,'A8','DecisionMain',view,async()=>{
        const box=await card.boundingBox();assert.ok(box&&box.width<=781&&box.y>=0&&box.y+box.height<=view.height+1)
        await card.getByText('Decision Lead · Lead summary',{exact:true}).waitFor()
        assert.equal(await card.locator('.gb-decision-option').count(),2)
        for(const option of await card.locator('.gb-decision-option').all())assert.ok((await option.boundingBox())!.height>=48)
        for(const badge of await card.locator('.gb-decision-vote').all())assert.equal((await badge.boundingBox())!.height,20)
        const backgrounds=await options.evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).backgroundColor));assert.equal(backgrounds[0],backgrounds[1])
      })
    }
    await handoffViewport(app,page,main)
    await options.first().focus();await options.first().press('ArrowDown')
    assert.equal(await options.nth(1).evaluate(node=>node===document.activeElement),true)
    await options.nth(1).press('Enter')
    await card.getByRole('button',{name:'Undo',exact:true}).waitFor()
    const stored=await poll(count,value=>value.own.length===1,'confirmed workspace memory')
    const id=stored.own[0]!.id
    const peer=await page.evaluate(async botId=>(await window.ghostBot!.listMemories({botId,scopeKind:'workspace',includeArchived:false,limit:50,offset:0})).records,worker)
    assert.deepEqual(peer.map(row=>row.id),[id])
    assert.equal(stored.own[0]?.scopeKind,'workspace');assert.equal(stored.foreign.length,0)
    assert.match(stored.own[0]!.content,/Question: Choose a practical approach\nChosen:/)
    const openPanel=page.getByRole('button',{name:'Open panel',exact:true})
    if(await openPanel.count())await openPanel.click()
    await page.getByRole('tab',{name:'Overview',exact:true}).click()
    await page.locator('[data-testid=team-context-panel]').getByRole('region',{name:'Decisions',exact:true}).locator('[data-memory-id="'+id+'"]').waitFor()
    await page.locator('[data-decision-receipt-bot="'+lead+'"]').waitFor()
    await page.locator('[data-decision-receipt-bot="'+worker+'"]').waitFor()
    const unrelated=await page.evaluate(async botId=>(await window.ghostBot!.createMemory({scope:{kind:'workspace',botId},category:'project_context',content:'Unrelated test record',tags:[]})).id,lead)
    await card.getByRole('button',{name:'Undo',exact:true}).click()
    await poll(count,value=>value.own.find(row=>row.id===id)?.status==='archived'&&value.own.find(row=>row.id===unrelated)?.status==='active','exact Undo')
    await page.locator('[data-decision-receipt-bot="'+lead+'"]').waitFor({state:'detached'})
    await page.locator('[data-decision-receipt-bot="'+worker+'"]').waitFor({state:'detached'})
    await group('Partial decision')
    await card.getByRole('textbox',{name:'Question'}).fill('Choose after one missing reply')
    await card.getByRole('button',{name:'Review ask'}).click()
    await card.getByRole('button',{name:'Ask',exact:true}).click()
    await handoffShot(page,'A8','DecisionError',main,async()=>{
      await card.getByRole('status').filter({hasText:'No reply: Unavailable Member'}).waitFor()
      assert.equal(await card.getAttribute('data-decision-state'),'error')
      assert.equal(await card.getByRole('button',{name:/^Choose /}).count(),2)
      assert.equal((await count()).own.length,2)
    })
    await card.getByRole('button',{name:/^Choose /}).first().click()
    await card.getByRole('button',{name:'Undo',exact:true}).waitFor()
    await poll(count,value=>value.own.length===3,'choose despite missing reply')
    assert.equal(await page.evaluate(async ids=>{const api=window.ghostBot!;const rows=await Promise.all(ids.map(teamId=>api.listTeamDiscussion({teamId})));return rows.reduce((n,r)=>n+r.turns.length,0)},[teams.main,teams.partial]),0)
    assert.deepEqual(errors,[])
    await app.close();app=undefined
    const sql=new DatabaseSync(join(root,'ghost-bot.sqlite'),{readOnly:true})
    try{for(const table of ['team_runs','runs','team_tasks','messages'])assert.equal(sql.prepare('SELECT count(*) n FROM '+table).get()?.n,0)}finally{sql.close()}
  }finally{await app?.close();await rm(root,{recursive:true,force:true})}
})
