import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { privateTaskSessionIdentity } from '../apps/daemon/src/teams/private-task-identity.ts'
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
    // First open must actually show the card before any screenshot helper scrolls.
    await page.waitForFunction(()=>{
      const card=document.querySelector<HTMLElement>('[aria-label="Daily summary"]')
      const log=card?.closest('[role="log"]')
      if(!card||!log)return false
      const a=card.getBoundingClientRect(),b=log.getBoundingClientRect()
      return a.height>0&&a.top>=Math.max(0,b.top)&&a.bottom<=Math.min(innerHeight,b.bottom)
    })
    for(const view of handoffViewports) {
      await handoffViewport(app,page,view)
      await card.scrollIntoViewIfNeeded()
      await handoffShot(page,'A3','DailyMain',view,async()=>{
        assert.equal(await card.getByRole('heading',{name:'Not finished'}).count(),1)
        await card.getByText(/src\/settings\.ts/).waitFor()
        const box=await card.boundingBox();assert.ok(box && box.width>0 && box.y+box.height<=view.height)
      })
    }
    // A2 search must not reveal or compete with the daily card, including when no hit is selected.
    const input=page.getByRole('textbox',{name:'Search bots, groups and projects',exact:true})
    await input.fill('Polish settings')
    await page.getByRole('region',{name:'Chat search results'}).waitFor()
    await card.waitFor({state:'detached'})
    await input.focus();await page.keyboard.press('Escape')
    await card.waitFor()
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

test('A3 actual app: older ordinary Group run and private task navigate to exact target from the first-open card', {timeout:120_000},async()=>{
  const root=await mkdtemp(join(tmpdir(),'gb-daily-group-ui-'))
  let app:ElectronApplication|undefined
  try{
    const db=await openGhostBotDatabase(root)
    try{
      seedInitialBotsIfNeeded(db)
      const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-1)
      const at=d.toISOString(),today=new Date().toISOString(),sql=db.sqlite
      sql.prepare("INSERT INTO teams(id,name,lead_bot_id,leader_agent_id,member_bot_ids_json) VALUES ('summary-group','Summary group','chief','chief','[\"chief\",\"developer\"]')").run()
      sql.prepare("INSERT INTO team_members VALUES ('summary-group','chief','lead'),('summary-group','developer','member')").run()
      const parent=sql.prepare(`INSERT INTO team_runs(id,team_id,owner_id,lead_bot_id,root_task_id,conversation_id,idempotency_key,goal,goal_hash,status,bounds_json,created_at,updated_at)
        VALUES (?,'summary-group','local-user','chief',?,'chat',?,?,'hash',?,'{}',?,?)`)
      const task=sql.prepare(`INSERT INTO team_tasks(id,team_id,team_run_id,plan_key,owner_id,root_task_id,depth,assigned_bot_id,idempotency_key,prompt,prompt_hash,status,attempt,max_attempts,token_budget,duration_budget_ms,created_at,updated_at)
        VALUES (?,'summary-group',?,?,'local-user',?,1,'developer',?,?,'hash',?,1,1,20,200,?,?)`)
      const session=sql.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES (?,'developer','local','mock-offline',?,?,?)")
      const settings=sql.prepare('INSERT INTO settings VALUES (?,?,?)')
      const routing={runtimeId:'mock-offline',accountId:'local',modelId:'mock',effort:'low'},revision='summary-ui-fixture'
      parent.run('summary-old-run','summary-old-task','ordinary-old','Old group work','completed',at,at)
      task.run('summary-old-task','summary-old-run','review','summary-old-task','ordinary-task-op','Review old group settings','completed',at,at)
      session.run('summary-group-worker','Group worker conversation',at,at)
      const identity=createHash('sha256').update(JSON.stringify(['summary-group','summary-old-run','developer',routing,revision])).digest('hex')
      settings.run('teams.child-session:summary-group-worker',JSON.stringify(identity),at)
      settings.run('teams.session-binding:'+identity,JSON.stringify('summary-group-worker'),at)
      sql.prepare(`INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,created_at,started_at,ended_at)
        VALUES ('summary-group-daemon','summary-group-worker','developer','team:summary-old-task:attempt:1','mock-offline','mock','low','read-only',?,'completed',?,?,?)`)
        .run(JSON.stringify({workspacePath:'/work/repo',teamRouting:{teamId:'summary-group',teamRunId:'summary-old-run',botId:'developer',accountId:'local',revision}}),at,at,at)
      sql.prepare(`INSERT INTO team_execution_links(id,team_run_id,team_task_id,agent_id,session_id,daemon_run_id,runtime_id,account_id,attempt,role,created_at)
        VALUES ('summary-group-link','summary-old-run','summary-old-task','developer','summary-group-worker','summary-group-daemon','mock-offline','local',1,'worker',?)`).run(at)
      // Exceed the default recent-run list, so navigation must not fall back.
      for(let i=0;i<21;i++)parent.run('newer-run-'+i,'newer-root-'+i,'newer-op-'+i,'Newer group work '+i,'completed',today,today)
      const meta={teamId:'summary-group',teamName:'Summary group',teamRunId:'summary-private-run',taskId:'summary-private-task',assignedBotId:'developer',
        objective:'Inspect private fixture',sessionId:'summary-private-session',routing,revision,createdAt:at}
      parent.run(meta.teamRunId,meta.taskId,'private-task:fixture',meta.objective,'uncertain',at,at)
      task.run(meta.taskId,meta.teamRunId,'delegated_task',meta.taskId,'private-task-fixture',meta.objective,'uncertain',at,at)
      session.run(meta.sessionId,'Private fixture',at,at)
      settings.run('teams.child-session:'+meta.sessionId,JSON.stringify(privateTaskSessionIdentity(meta)),at)
      settings.run('teams.private-task-meta:'+meta.teamRunId,JSON.stringify(meta),at)
    }finally{db.close()}
    app=await launchWorkspaceElectron(root,{chromiumSandbox:true})
    const page=await app.firstWindow();page.setDefaultTimeout(10000)
    const card=page.getByRole('region',{name:'Daily summary'})
    const ordinary=card.getByRole('button',{name:/Review old group settings/})
    await ordinary.waitFor()
    const host=await page.locator('.gb-side-row[data-bot-id] .gb-bot-item[aria-current=true]').evaluate(el=>el.closest('[data-bot-id]')!.getAttribute('data-bot-id'))
    assert.ok(host)
    const recent=await page.evaluate(async()=> (await window.ghostBot!.listTeamRuns('summary-group')).runs.map(r=>r.id))
    assert.ok(!recent.includes('summary-old-run'))
    await ordinary.click()
    await page.getByRole('log',{name:'Summary group group run'}).waitFor()
    const runSelect=page.getByRole('combobox',{name:'Select group run'})
    await page.waitForFunction(()=>document.querySelector<HTMLSelectElement>('select[aria-label="Select group run"]')?.value==='summary-old-run')
    assert.equal(await runSelect.inputValue(),'summary-old-run')
    // Prove a real refresh completed: update only fixture goal text, not its old
    // timestamp, and require that exact older run's refreshed selector label.
    const update=await openGhostBotDatabase(root)
    try{update.sqlite.prepare("UPDATE team_runs SET goal=? WHERE id=?").run('Old group work refreshed','summary-old-run')}finally{update.close()}
    const refresh=page.getByRole('button',{name:'Refresh group activity'})
    await refresh.click()
    await page.waitForFunction(()=>Array.from(document.querySelectorAll<HTMLOptionElement>('select[aria-label="Select group run"] option')).some(o=>o.value==='summary-old-run'&&o.textContent?.includes('Old group work refreshed')))
    assert.equal(await runSelect.inputValue(),'summary-old-run')
    await page.locator('.gb-side-row[data-bot-id="'+host+'"] .gb-bot-item').click()
    await card.getByRole('button',{name:/Inspect private fixture/}).click()
    await page.getByTestId('private-task-header').getByText('Private task · Summary group').waitFor()
    await page.getByText('Inspect private fixture',{exact:true}).waitFor()
    const check=await openGhostBotDatabase(root)
    try{assert.equal(check.sqlite.prepare('SELECT COUNT(*) AS n FROM runs').get()?.n,1)}finally{check.close()}
  }finally{await app?.close();await rm(root,{recursive:true,force:true})}
})
