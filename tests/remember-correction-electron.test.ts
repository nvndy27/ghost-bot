import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { ElectronApplication } from 'playwright-core'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'

test('A6 real desktop: explicit correction, save, refused duplicate and Undo', {timeout:120_000}, async () => {
  const root=await mkdtemp(join(tmpdir(),'remember-desktop-'))
  let app:ElectronApplication|undefined
  try {
    const env:Record<string,string>={GHOST_SECRET_STORE_MODE:'unavailable'}
    for (const [key,subdir] of Object.entries({HOME:'home',XDG_CONFIG_HOME:'config',XDG_CACHE_HOME:'cache',XDG_DATA_HOME:'data'})) {
      const path=join(root,subdir);await mkdir(path,{mode:0o700});env[key]=path
    }
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true,env})
    const page=await app.firstWindow()
    const box=page.getByRole('textbox',{name:/^Message /})
    await box.waitFor()
    const card=page.getByRole('region',{name:'Remember this?'})
    let sent=0
    async function send(text:string) {
      await box.fill(text)
      await box.press('Enter')
      sent++
      await page.waitForFunction(async count=>{
        const api=window.ghostBot!
        const {activeBotId}=await api.listBots()
        if (!activeBotId) return false
        const {activeSessionId}=await api.listSessions({agentId:activeBotId})
        if (!activeSessionId) return false
        const {messages}=await api.listMessages({sessionId:activeSessionId})
        return messages.filter(m=>m.role==='assistant'&&m.status==='complete').length>=count
      },sent)
    }
    await send('Please use tabs instead of spaces.')
    assert.equal(await card.count(),0)
    await send('Please use tabs instead of spaces.')
    await card.waitFor()
    assert.equal(await card.getByRole('textbox').inputValue(),'Use tabs instead of spaces.')
    for (const theme of ['Dark','Light']) {
      await page.keyboard.press('Control+,')
      const settings=page.getByRole('dialog',{name:'Settings',exact:true})
      await settings.getByRole('group',{name:'Theme'}).getByRole('button',{name:theme}).click()
      await page.keyboard.press('Escape')
      await page.waitForFunction(expected=>document.documentElement.dataset.theme===expected,theme.toLowerCase())
      for (const [w,h] of [[1440,900],[960,640]]) {
        await app.evaluate(({BrowserWindow},size)=>BrowserWindow.getAllWindows()[0]!.setContentSize(size[0],size[1]),[w,h])
        await card.scrollIntoViewIfNeeded()
        if (process.env.GHOST_SHOTS) {
          await mkdir(process.env.GHOST_SHOTS,{recursive:true})
          await page.screenshot({path:join(process.env.GHOST_SHOTS,`a6-remember-${theme.toLowerCase()}-${w}x${h}.png`)})
        }
      }
    }
    await card.getByRole('textbox').fill('Use single quotes instead of double quotes.')
    await card.getByRole('button',{name:'Remember',exact:true}).click()
    await page.getByText('Saved to memory',{exact:true}).waitFor()
    await send('Please use tabs instead of spaces.')
    await page.getByText('Saved to memory',{exact:true}).waitFor()
    assert.equal(await card.count(),0)
    await page.getByRole('button',{name:'Undo',exact:true}).click()
    await page.getByText('Saved to memory',{exact:true}).waitFor({state:'detached'})
    await send('Please use pnpm instead of npm.')
    await send('Please use pnpm instead of npm.')
    await card.waitFor()
    await card.getByRole('button',{name:'No',exact:true}).click()
    await card.waitFor({state:'detached'})
    await send('Please use pnpm instead of npm.')
    assert.equal(await card.count(),0)
  } finally { await app?.close();await rm(root,{recursive:true,force:true}) }
})
