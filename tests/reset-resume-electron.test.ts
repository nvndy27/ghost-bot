import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {launchWorkspaceElectron} from './helpers/workspace-electron.ts'
test('B3 mock fixture: explicit switch, one reset, cancel on typing; real card screenshots',{timeout:180000},async()=>{
 const root=await mkdtemp(join(tmpdir(),'reset-electron-'));let app:Awaited<ReturnType<typeof launchWorkspaceElectron>>|undefined
 try{
   app=await launchWorkspaceElectron(root,{chromiumSandbox:true})
   const page=await app.firstWindow();page.setDefaultTimeout(10000)
   const draft=page.getByRole('textbox',{name:/^Message /});await draft.waitFor()
   const card=page.getByRole('region',{name:'Continue when limit resets'})
   const sw=card.getByRole('switch',{name:'Continue when limit resets'})
   const fixture=async()=>{
     await draft.fill('mock-limit-reset');await draft.press('Enter')
     await card.getByText('Mock only. App and computer must remain open.').waitFor();await sw.waitFor();await page.waitForFunction(()=>document.querySelector('[role="switch"][aria-label="Continue when limit resets"]')?.getAttribute('aria-checked')==='false')
     await sw.click();await page.waitForFunction(()=>document.querySelector('[role="switch"][aria-label="Continue when limit resets"]')?.getAttribute('aria-checked')==='true');assert.equal(await sw.getAttribute('aria-checked'),'true')
   }
   for(const theme of ['dark','light'] as const)for(const [width,height] of [[1440,900],[960,640]] as const){
     if(await page.evaluate(()=>document.documentElement.dataset.theme)!==theme){
       await page.keyboard.press('Control+,')
       const settings=page.getByRole('dialog',{name:'Settings',exact:true})
       await settings.getByRole('navigation',{name:'Settings pages'}).getByRole('button',{name:'General',exact:true}).click()
       await settings.getByRole('group',{name:'Theme'}).getByRole('button',{name:theme==='dark'?'Dark':'Light'}).click()
       await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);await page.keyboard.press('Escape');await settings.waitFor({state:'detached'})
     }
     await app.evaluate(({BrowserWindow},size)=>{const w=BrowserWindow.getAllWindows()[0]!;w.unmaximize();w.setContentSize(size.width,size.height)},{width,height})
     await page.waitForFunction(size=>innerWidth===size.width&&innerHeight===size.height,{width,height})
     await fixture()
     const box=await card.boundingBox();assert.ok(box&&box.width>0&&box.y>=0&&box.y+box.height<=height)
     const shots=process.env.GHOST_SHOTS
     if(shots){await mkdir(shots,{recursive:true});await page.screenshot({path:join(shots,'B3-LimitMain-'+width+'x'+height+'-'+theme+'.png')})}
     await draft.fill('manual draft');await page.waitForFunction(()=>document.querySelector('[role="switch"][aria-label="Continue when limit resets"]')?.getAttribute('aria-checked')==='false')
     await draft.fill('')
   }
   await fixture()
   await card.getByText('Continuation sent once.').waitFor({timeout:45000})
   const status=await page.evaluate(async()=>{
     const bridge=window.ghostBot!,bots=await bridge.listBots(),sessions=await bridge.listSessions({agentId:bots.activeBotId!})
     return bridge.resetResume({sessionId:sessions.activeSessionId!,action:'status'})
   })
   assert.equal(status.state,'consumed');assert.ok(status.runId)
 }finally{await app?.close();await rm(root,{recursive:true,force:true})}
})
