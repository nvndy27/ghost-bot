import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import type { ElectronApplication } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { handoffShot, handoffViewport, handoffViewports } from './helpers/conflict-handoff-shots.ts'

async function poll<T>(read:()=>Promise<T>,accept:(value:T)=>boolean,label:string){
  const deadline=performance.now()+15_000
  while(performance.now()<deadline){
    const remaining=deadline-performance.now()
    let timer:ReturnType<typeof setTimeout>|undefined
    let value:T
    try{value=await Promise.race([read(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out: '+label)),remaining)})])}
    finally{clearTimeout(timer)}
    if(performance.now()<=deadline&&accept(value))return value
    await delay(100)
  }
  throw Error('Timed out: '+label)
}

test('A6 real desktop: local corrected replies, explicit scope, saving/error/empty, three refusals and exact Undo', {timeout:120_000}, async () => {
  const root=await mkdtemp(join(tmpdir(),'remember-desktop-'))
  let app:ElectronApplication|undefined
  try {
    const env:Record<string,string>={GHOST_SECRET_STORE_MODE:'unavailable'}
    for (const [key,subdir] of Object.entries({HOME:'home',XDG_CONFIG_HOME:'config',XDG_CACHE_HOME:'cache',XDG_DATA_HOME:'data'})) {
      const path=join(root,subdir);await mkdir(path,{mode:0o700});env[key]=path
    }
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true,env})
    let page=await app.firstWindow()
    page.setDefaultTimeout(15000)
    const errors:string[]=[]
    page.on('pageerror',e=>errors.push(String(e)))
    const box=()=>page.getByRole('textbox',{name:/^Message /})
    const card=()=>page.getByRole('region',{name:'Remember this?'})
    const bridgeIds=()=>page.evaluate(async()=>{
      const api=window.ghostBot!,{activeBotId}=await api.listBots()
      if(!activeBotId)return null
      const {activeSessionId}=await api.listSessions({agentId:activeBotId})
      if(!activeSessionId)return null
      return {botId:activeBotId,sessionId:activeSessionId}
    })
    const memory=()=>page.evaluate(async()=>{
      const api=window.ghostBot!,{activeBotId}=await api.listBots()
      return (await api.listMemories({botId:activeBotId??undefined,scopeKind:'bot',includeArchived:false,limit:50,offset:0})).records
    })
    async function send(text:string){
      const ids=await poll(bridgeIds,v=>v!==null,'exact fixture session')
      assert.ok(ids)
      const prior=await page.evaluate(async sid=>(await window.ghostBot!.listMessages({sessionId:sid})).messages.map(m=>m.id),ids.sessionId)
      await box().fill(text)
      await page.getByRole('button',{name:'Send message',exact:true}).click()
      const reply=await poll(()=>page.evaluate(async ({ids,prior,text})=>{
        const api=window.ghostBot!,{messages}=await api.listMessages({sessionId:ids.sessionId})
        const user=messages.find(m=>!prior.includes(m.id)&&m.role==='user'&&m.text===text)
        if(!user?.runId)return null
        const assistant=messages.find(m=>m.runId===user.runId&&m.role==='assistant'&&m.status==='complete')
        if(!assistant || (await api.getRun(user.runId)).status!=='completed')return null
        return {sessionId:ids.sessionId,replyId:assistant.id}
      },{ids,prior,text}),value=>value!==null,'exact completed mock response')
      assert.ok(reply)
      await page.locator(`main.gb-center [data-search-message-id="${reply.replyId}"] .gb-assistant-prose`).waitFor()
      await page.getByRole('button',{name:'Send message',exact:true}).waitFor()
      return reply
    }
    const main=handoffViewports[0]
    await box().waitFor()
    await poll(bridgeIds,Boolean,'initial session')
    // Enroll an actual disposable project through the app's native picker.
    const projectDir=join(root,'project');await mkdir(projectDir)
    await app.evaluate(({BrowserWindow,dialog},path)=>{BrowserWindow.getAllWindows()[0]!.focus();dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})},projectDir)
    await page.evaluate(async path=>{
      const api=window.ghostBot!,{activeBotId}=await api.listBots()
      if(!activeBotId)throw Error('Missing fixture bot')
      const project=await api.addProject()
      if(!project)throw Error('Project registration was cancelled')
      await api.updateBot({id:activeBotId,patch:{projectId:project.projectId,workspacePath:path}})
    },projectDir)
    await page.reload();await box().waitFor();await poll(bridgeIds,Boolean,'registered-project session')
    await handoffViewport(app,page,main)

    // Explicit existing manual Save to memory still writes the reply; only a true
    // duplicate from that explicit action displays Nothing new, not a spontaneous card.
    const neutral=await send('Inspect the mock fixture.')
    assert.equal(await card().count(),0)
    const assistant=page.locator(`main.gb-center [data-search-message-id="${neutral.replyId}"]`)
    await assistant.hover()
    await assistant.getByRole('button',{name:'Save to memory',exact:true}).click()
    await assistant.getByRole('button',{name:'Saved to memory',exact:true}).waitFor()
    const manual=await memory();assert.equal(manual.length,1)
    await page.reload();await box().waitFor()
    await assistant.hover();await assistant.getByRole('button',{name:'Save to memory',exact:true}).click()
    await handoffShot(page,'A6','RememberEmpty',main,async()=>{
      await assistant.getByText('Nothing new',{exact:true}).waitFor()
      assert.equal(await card().count(),0);assert.equal((await memory()).length,1)
    })
    const first=await send('Please use tabs instead of spaces.')
    assert.equal(await page.evaluate(input=>window.ghostBot!.getRememberCorrection(input),first),null)
    assert.equal(await card().count(),0)
    const second=await send('Please use tabs instead of spaces.')
    await card().waitFor()
    assert.equal(await card().getByRole('textbox').inputValue(),'Use tabs instead of spaces.')
    assert.equal((await memory()).length,1,'no memory before explicit consent')
    await box().focus();assert.equal(await box().evaluate(el=>document.activeElement===el),true)
    for(const view of handoffViewports){
      await handoffViewport(app,page,view);await card().scrollIntoViewIfNeeded()
      await handoffShot(page,'A6','RememberMain',view,async()=>{
        const rect=await card().boundingBox();assert.ok(rect&&rect.width<=641&&rect.y>=0&&rect.y+rect.height<=view.height)
        assert.equal(await card().getByRole('textbox').inputValue(),'Use tabs instead of spaces.')
      })
    }
    await handoffViewport(app,page,main)
    const scope=card().getByRole('combobox',{name:'Memory scope'})
    assert.equal(await scope.locator('option[value="workspace"]').isDisabled(),false)
    await scope.focus();await scope.press('ArrowRight');assert.equal(await scope.inputValue(),'workspace')
    await scope.press('ArrowRight');assert.equal(await scope.inputValue(),'user')
    await scope.press('ArrowLeft');assert.equal(await scope.inputValue(),'workspace')
    // The actual native association changes while a project preview is selected.
    // No implicit new scope or note is allowed; user must choose again.
    await page.evaluate(async()=>{
      const api=window.ghostBot!,{activeBotId}=await api.listBots()
      if(!activeBotId)throw Error('Missing fixture bot')
      await api.updateBot({id:activeBotId,patch:{projectId:null}})
    })
    await card().getByRole('button',{name:'Remember',exact:true}).click()
    await card().getByRole('alert').filter({hasText:'Project changed. Choose a memory scope again.'}).waitFor()
    assert.equal(await scope.inputValue(),'')
    assert.equal(await card().getByRole('button',{name:'Remember',exact:true}).isDisabled(),true)
    assert.equal((await memory()).length,1)
    await scope.selectOption('bot')
    assert.equal(await scope.inputValue(),'bot')
    const setMemoryEnabled=async(enabled:boolean)=>{
      await page.keyboard.press('Control+,')
      const settings=page.getByRole('dialog',{name:'Settings',exact:true})
      await settings.getByRole('navigation',{name:'Settings pages'}).getByRole('button',{name:'Memory & documents',exact:true}).click()
      const toggle=settings.getByRole('switch',{name:'Store on this computer: notes',exact:true})
      if((await toggle.isChecked())!==enabled)await toggle.click()
      await poll(()=>page.evaluate(async()=>(await window.ghostBot!.getSettings()).memory.enabled),v=>v===enabled,'actual memory setting')
      await page.keyboard.press('Escape');await settings.waitFor({state:'detached'})
    }
    await setMemoryEnabled(false)
    await card().getByRole('button',{name:'Remember',exact:true}).click()
    await card().scrollIntoViewIfNeeded()
    await handoffShot(page,'A6','RememberError',main,async()=>{
      await card().getByRole('alert').filter({hasText:/Memory storage is off/}).waitFor()
      assert.equal((await memory()).length,1)
    })
    await setMemoryEnabled(true)
    await card().getByRole('textbox').fill('Use single quotes instead of double quotes.')
    await card().scrollIntoViewIfNeeded()
    // Hold a real SQLite writer reservation while the genuine IPC save is in
    // progress. Renderer must show the actual busy state; never inject UI/IPC.
    const barrier=new DatabaseSync(join(root,'ghost-bot.sqlite'))
    barrier.exec('PRAGMA busy_timeout=1000; BEGIN IMMEDIATE')
    try{
      await card().getByRole('button',{name:'Remember',exact:true}).click()
      await handoffShot(page,'A6','RememberRunning',main,async()=>{await card().getByRole('status').filter({hasText:'Updating memory'}).waitFor({timeout:3000})})
      assert.equal(await card().getByRole('button',{name:'Remember',exact:true}).isDisabled(),true)
    }finally{barrier.exec('ROLLBACK');barrier.close()}
    await page.getByText('Saved to ghost-bot',{exact:true}).waitFor()
    const saved=(await memory()).find(m=>m.content==='Use single quotes instead of double quotes.')
    assert.ok(saved)
    assert.equal((await memory()).length,2)
    await send('Please use tabs instead of spaces.')
    assert.equal(await card().count(),0)
    await page.getByText('Saved to ghost-bot',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Undo',exact:true}).click()
    await page.getByText('Saved to ghost-bot',{exact:true}).waitFor({state:'detached'})
    assert.deepEqual((await memory()).map(m=>m.id),manual.map(m=>m.id))
    // Three different "Not now" choices suppress this chat only; a repeated
    // phrase is durably refused even after a real app restart.
    const phrases=['Use pnpm instead of npm.','Use english instead of vietnamese.','Use lf instead of crlf.']
    for(const phrase of phrases){
      await send(phrase);await send(phrase);await card().waitFor()
      await card().getByRole('textbox').press('Escape')
      await card().waitFor({state:'detached'})
    }
    await send('Use javascript instead of typescript.')
    const fourth=await send('Use javascript instead of typescript.')
    assert.equal(await page.evaluate(input=>window.ghostBot!.getRememberCorrection(input),fourth),null)
    assert.equal(await card().count(),0)
    await send('Password: fixture-only-secret')
    const secret=await send('Password: fixture-only-secret')
    assert.equal(await page.evaluate(input=>window.ghostBot!.getRememberCorrection(input),secret),null)
    await app.close();app=undefined
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true,env});page=await app.firstWindow();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)))
    await box().waitFor()
    assert.equal(await page.evaluate(input=>window.ghostBot!.getRememberCorrection(input),fourth),null)
    assert.equal(await page.evaluate(input=>window.ghostBot!.getRememberCorrection(input),second),null)
    assert.deepEqual((await memory()).map(m=>m.id),manual.map(m=>m.id))
    assert.deepEqual(errors,[])
  } finally { await app?.close();await rm(root,{recursive:true,force:true}) }
})
