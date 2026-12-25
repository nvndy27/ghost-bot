import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir,mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'

test('A4 handoff through the built app is cancel-safe and only opens an unsent draft',{timeout:120000},async()=>{
  const root=await mkdtemp(join(tmpdir(),'handoff-e2e-'))
  let app:Awaited<ReturnType<typeof launchWorkspaceElectron>>|undefined
  try{
    const db=await openGhostBotDatabase(root)
    try{
      seedInitialBotsIfNeeded(db);const now=new Date().toISOString()
      db.sqlite.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES ('handoff-src','developer','local','mock-offline','Source',?,?)").run(now,now)
    }finally{db.close()}
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true})
    const page=await app.firstWindow();page.setDefaultTimeout(10000)
    await page.getByRole('textbox',{name:/Message /}).waitFor()
    await page.getByRole('button',{name:'Chat actions'}).click()
    await page.getByRole('menuitem',{name:'Hand off'}).click()
    const dialog=page.getByRole('dialog',{name:'Hand off'})
    await dialog.getByRole('textbox',{name:'Goal'}).fill('Sửa lỗi đăng nhập')
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
    await dialog.getByRole('button',{name:'Discard',exact:true}).click()
    await dialog.waitFor({state:'detached'})
    for(const theme of ['dark','light'] as const)for(const [width,height] of [[1440,900],[960,640]] as const){
      if(await page.evaluate(()=>document.documentElement.dataset.theme)!==theme){
        await page.keyboard.press('Control+,')
        const settings=page.getByRole('dialog',{name:'Settings',exact:true})
        await settings.getByRole('navigation',{name:'Settings pages'}).getByRole('button',{name:'General',exact:true}).click()
        await settings.getByRole('group',{name:'Theme'}).getByRole('button',{name:theme==='dark'?'Dark':'Light'}).click()
        await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
        await page.keyboard.press('Escape');await settings.waitFor({state:'detached'})
      }
      await app.evaluate(({BrowserWindow},size)=>{const w=BrowserWindow.getAllWindows()[0]!;w.unmaximize();w.setContentSize(size.width,size.height)},{width,height})
      await page.waitForFunction(size=>innerWidth===size.width&&innerHeight===size.height,{width,height})
      await page.getByRole('button',{name:'Chat actions'}).click()
      await page.getByRole('menuitem',{name:'Hand off'}).click()
      await dialog.getByRole('textbox',{name:'Goal'}).fill('Sửa lỗi đăng nhập')
      await dialog.getByRole('combobox',{name:'Recipient'}).selectOption({index:1})
      await dialog.getByRole('button',{name:'Hand off',exact:true}).waitFor()
      const box=await dialog.boundingBox();assert.ok(box&&box.width<=640&&box.y>=0&&box.y+box.height<=height)
      const shots=process.env.GHOST_SHOTS
      if(shots){await mkdir(shots,{recursive:true});await page.screenshot({path:join(shots,'A4-HandoffMain-'+width+'x'+height+'-'+theme+'.png')})}
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click()
      await dialog.getByRole('button',{name:'Discard',exact:true}).click();await dialog.waitFor({state:'detached'})
    }
    const before=await page.evaluate(async()=>{const b=window.ghostBot!;return Promise.all((await b.listBots()).bots.map(async x=>[x.id,(await b.listSessions({agentId:x.id})).total] as const))})
    await page.getByRole('button',{name:'Chat actions'}).click()
    await page.getByRole('menuitem',{name:'Hand off'}).click()
    await dialog.getByRole('textbox',{name:'Goal'}).fill('Sửa lỗi đăng nhập')
    const select=dialog.getByRole('combobox',{name:'Recipient'});const recipient=await select.locator('option').nth(1).getAttribute('value')
    assert.ok(recipient);await select.selectOption(recipient)
    await dialog.getByRole('button',{name:'Hand off',exact:true}).click()
    await dialog.waitFor({state:'detached'})
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(el=>el.value.includes('Sửa lỗi đăng nhập')))
    const after=await page.evaluate(async(id)=>{const x=await window.ghostBot!.listSessions({agentId:id});return {total:x.total,messages:(await window.ghostBot!.listMessages({sessionId:x.activeSessionId!})).messages}},recipient)
    assert.equal(after.total,(before.find(([id])=>id===recipient)?.[1]??0)+1)
    assert.deepEqual(after.messages,[])
    const verify=await openGhostBotDatabase(root)
    try{assert.equal(verify.sqlite.prepare('SELECT count(*) AS n FROM runs').get()?.n,0)}finally{verify.close()}
  }finally{await app?.close();await rm(root,{recursive:true,force:true})}
})
