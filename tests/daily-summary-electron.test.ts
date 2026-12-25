import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { ElectronApplication } from 'playwright-core'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { handoffViewports, handoffViewport, handoffShot } from './helpers/daily-summary-shots.ts'

test('A3: real local history, four appearances, draft-only navigation and dismissal after relaunch', {timeout:120_000}, async ()=>{
  const root=await mkdtemp(join(tmpdir(),'gb-daily-ui-'))
  let app:ElectronApplication|undefined
  const errors:string[]=[]
  try {
    const db=await openGhostBotDatabase(root)
    try {
      seedInitialBotsIfNeeded(db)
      const date=new Date();date.setHours(12,0,0,0);date.setDate(date.getDate()-1)
      const ts=date.toISOString(),sql=db.sqlite
      sql.prepare(`INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at)
        VALUES ('daily-session','developer','mock-offline','mock-offline','Polish settings',?,?)`).run(ts,ts)
      sql.prepare(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,
        config_snapshot_json,status,started_at,ended_at,created_at) VALUES ('daily-run','daily-session','developer','seed',
        'mock-offline','codex-mock','medium','read-only','{}','interrupted',?,?,?)`).run(ts,ts,ts)
      sql.prepare("INSERT INTO run_events VALUES ('event','daily-run',1,'file','file.changed',?,?)").run(JSON.stringify({path:'src/settings.ts'}),ts)
    } finally {db.close()}
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true})
    let page=await app.firstWindow()
    page.on('pageerror',e=>errors.push(String(e)))
    page.setDefaultTimeout(10000)
    const card=page.getByRole('region',{name:'Daily summary'})
    await card.getByRole('button',{name:'Continue Polish settings'}).waitFor()
    for(const view of handoffViewports) {
      await handoffViewport(app,page,view)
      await card.scrollIntoViewIfNeeded()
      await handoffShot(page,'A3','DailyMain',view,async()=>{
        assert.equal(await card.getByRole('heading',{name:'Not finished'}).count(),1)
        await card.getByText(/src\/settings\.ts/).waitFor()
        const box=await card.boundingBox();assert.ok(box && box.width>0 && box.y+box.height<=view.height)
      })
    }
    const action=card.getByRole('button',{name:'Continue Polish settings'})
    await action.focus()
    await page.keyboard.press('Escape')
    assert.ok(await card.isVisible())
    await action.press('Enter')
    const draft=page.getByRole('textbox',{name:'Message Developer',exact:true})
    await page.waitForFunction(()=>document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message Developer"]')?.value==='Continue: Polish settings')
    assert.equal(await draft.inputValue(),'Continue: Polish settings')
    const active=await page.evaluate(async()=>(await window.ghostBot!.listSessions({agentId:'developer'})).activeSessionId)
    assert.equal(active,'daily-session')
    const check=await openGhostBotDatabase(root)
    try {assert.equal(check.sqlite.prepare('SELECT count(*) AS n FROM runs').get()?.n,1)} finally {check.close()}
    // Return to the host chat via a real app reload; dismissal survives an actual restart.
    await page.reload()
    await card.getByRole('button',{name:'Dismiss daily summary'}).click()
    await card.waitFor({state:'detached'})
    await app.close();app=undefined
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true});page=await app.firstWindow()
    await page.getByRole('textbox',{name:/^Message /}).waitFor()
    assert.equal((await page.evaluate(()=>window.ghostBot!.getDailySummary())).summary,null)
    assert.equal(await page.getByRole('region',{name:'Daily summary'}).count(),0)
    assert.deepEqual(errors,[])
  } finally {await app?.close();await rm(root,{recursive:true,force:true})}
})
