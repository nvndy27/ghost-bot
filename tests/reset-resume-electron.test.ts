import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {DatabaseSync} from 'node:sqlite'
import {launchWorkspaceElectron} from './helpers/workspace-electron.ts'
import {handoffShot,handoffViewport,handoffViewports} from './helpers/conflict-handoff-shots.ts'

test('B3 actual mock desktop: default off, consent, countdown, running, error, explicit cancel, and single dispatch',{timeout:120000},async()=>{
  const root=await mkdtemp(join(tmpdir(),'reset-electron-'));let app:Awaited<ReturnType<typeof launchWorkspaceElectron>>|undefined
  try{
    const env:Record<string,string>={GHOST_SECRET_STORE_MODE:'unavailable'}
    for(const [key,sub] of Object.entries({HOME:'home',XDG_CONFIG_HOME:'config',XDG_CACHE_HOME:'cache',XDG_DATA_HOME:'data'})){const path=join(root,sub);await mkdir(path,{mode:0o700});env[key]=path}
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true,env})
    const page=await app.firstWindow();page.setDefaultTimeout(15000)
    const errors:string[]=[];page.on('pageerror',error=>errors.push(String(error)))
    const draft=page.getByRole('textbox',{name:/^Message /});await draft.waitFor()
    const card=page.getByRole('region',{name:'Continue when limit resets'}),sw=card.getByRole('switch',{name:'Continue when limit resets'})
    const identity=await page.evaluate(async()=>{
      const bridge=window.ghostBot!,{activeBotId}=await bridge.listBots()
      if(!activeBotId)throw Error('Missing fixture bot')
      const sessions=await bridge.listSessions({agentId:activeBotId})
      if(!sessions.activeSessionId)throw Error('Missing fixture conversation')
      return sessions.activeSessionId
    })
    const status=()=>page.evaluate(async sessionId=>window.ghostBot!.resetResume({sessionId,action:'status'}),identity)
    const fixture=async(prompt:string)=>{
      await draft.fill(prompt);await draft.press('Enter')
      await card.getByText('Mock only. App and computer must remain open.',{exact:true}).waitFor()
      await sw.waitFor();await page.waitForFunction(()=>{const el=document.querySelector<HTMLButtonElement>('[role=switch][aria-label="Continue when limit resets"]');return Boolean(el&&!el.disabled&&el.getAttribute('aria-checked')==='false')});assert.equal(await sw.getAttribute('aria-checked'),'false')
      assert.equal((await status()).state,'off')
    }
    const arm=async()=>{
      await sw.focus();await sw.press('Space')
      await card.getByText('Waiting once. Keep app and computer open.',{exact:true}).waitFor()
      assert.equal(await sw.getAttribute('aria-checked'),'true')
    }
    const layout=async(view:typeof handoffViewports[number])=>{
      const box=await card.boundingBox();assert.ok(box&&box.width>0&&box.y>=0&&box.y+box.height<=view.height+1&&box.height>=56)
    }
    // Actual mock failure fixture reports a native reset, admits exactly one
    // real mock continuation, then fails it. No provider/network is touched.
    for(const view of handoffViewports){
      await handoffViewport(app,page,view)
      await fixture('mock-limit-reset-error')
      await handoffShot(page,'B3','LimitEmpty',view,async()=>{await layout(view);assert.equal(await card.getAttribute('data-reset-state'),'off');assert.equal(await sw.getAttribute('aria-checked'),'false')})
      await arm()
      await handoffShot(page,'B3','LimitMain',view,async()=>{await layout(view);assert.equal(await card.getAttribute('data-reset-state'),'armed');assert.match(await card.locator('.gb-reset-clock').innerText(),/^\d+:\d{2}$/);const rect=await sw.boundingBox();assert.equal(rect?.width,34);assert.equal(rect?.height,20)})
      await card.getByRole('status').filter({hasText:'Mock continuation running.'}).waitFor({timeout:25000})
      await handoffShot(page,'B3','LimitRunning',view,async()=>{await layout(view);assert.equal(await card.getAttribute('data-reset-state'),'running')})
      await card.getByRole('alert').filter({hasText:'Mock continuation failed. No automatic retry.'}).waitFor({timeout:15000})
      await handoffShot(page,'B3','LimitError',view,async()=>{await layout(view);assert.equal(await card.getAttribute('data-reset-state'),'error');assert.equal(await sw.count(),0)})
      const result=await status();assert.equal(result.state,'error');assert.ok(result.runId)
      await delay(650);assert.equal((await status()).runId,result.runId)
    }
    await handoffViewport(app,page,handoffViewports[0])
    // Explicit cancellation both by keyboard switch and then by whitespace edit.
    await fixture('mock-limit-reset-error');await arm()
    await card.getByRole('button',{name:'Cancel',exact:true}).click()
    await card.getByText('Cancelled. Send manually.',{exact:true}).waitFor()
    assert.equal((await status()).state,'cancelled')
    await fixture('mock-limit-reset-error');await arm()
    await draft.fill(' ')
    await card.getByText('Cancelled. Send manually.',{exact:true}).waitFor()
    assert.equal((await status()).state,'cancelled')
    await draft.fill('')
    // A regular successful mock continuation is admitted exactly once.
    await fixture('mock-limit-reset');await arm()
    await card.getByText('Continuation sent once.',{exact:true}).waitFor({timeout:45000})
    const success=await status();assert.equal(success.state,'consumed');assert.ok(success.runId)
    await delay(650);assert.equal((await status()).runId,success.runId)
    assert.deepEqual(errors,[])
    await app.close();app=undefined
    const sql=new DatabaseSync(join(root,'ghost-bot.sqlite'),{readOnly:true})
    try{
      const runs=sql.prepare("SELECT idempotency_key,status FROM runs WHERE session_id=? AND idempotency_key GLOB 'reset-resume.consumed:*'").all(identity)
      assert.equal(runs.length,5,'four failed and one successful continuation; two cancelled never sent')
      assert.equal(runs.filter(row=>row.status==='failed').length,4)
      assert.equal(runs.filter(row=>row.status==='completed').length,1)
      assert.equal(new Set(runs.map(row=>row.idempotency_key)).size,5)
    }finally{sql.close()}
  }finally{await app?.close();await rm(root,{recursive:true,force:true})}
})
