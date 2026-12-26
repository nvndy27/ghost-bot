import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { handoffShot,handoffViewport,handoffViewports } from './helpers/conflict-handoff-shots.ts'

test('A7 B1 real app: bounded project mock plan, review/reorder/Undo, explicit Run and dependency failure', { timeout: 120_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-a7-ui-'))
  let app: Awaited<ReturnType<typeof launchWorkspaceElectron>> | undefined
  try {
    const projectDir=join(root,'project')
    await mkdir(projectDir)
    await writeFile(join(projectDir,'index.ts'),'export const value=1\n')
    await writeFile(join(projectDir,'checks.ts'),'export const check=2\n')
    // Actual bounded native directory reads make the genuine async Writing state observable.
    // Text filler is never supplied as source facts or sent to a provider.
    for(let d=0;d<7;d++){
      const folder=join(projectDir,'fixture-'+d);await mkdir(folder)
      await Promise.all(Array.from({length:100},(_,i)=>writeFile(join(folder,'note-'+i+'.txt'),'local fixture')))
    }
    app = await launchWorkspaceElectron(root, { chromiumSandbox: true })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15_000)
    await page.getByRole('textbox', { name: /^Message / }).waitFor()
    await app.evaluate(({BrowserWindow,dialog},path)=>{BrowserWindow.getAllWindows()[0]!.focus();dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})},projectDir)
    const teamId=await page.evaluate(async path=>{
      const api=window.ghostBot!,project=await api.addProject()
      if(!project)throw Error('Project registration cancelled')
      const {bots}=await api.listBots()
      const selected=bots.slice(0,2)
      if(selected.length!==2)throw Error('Missing fixture bots')
      for(const bot of selected)await api.updateBot({id:bot.id,patch:{projectId:project.projectId,workspacePath:path}})
      return (await api.createTeam({name:'A7 mock group',leadBotId:selected[0]!.id,memberBotIds:selected.map(bot=>bot.id),projectId:project.projectId})).id
    },projectDir)
    await page.reload()
    await page.getByText('A7 mock group',{exact:true}).first().click()
    await page.getByRole('button',{name:'Group run',exact:true}).click()
    const dark=handoffViewports[0]
    await handoffViewport(app,page,dark)
    const runs=()=>page.evaluate(async id=>(await window.ghostBot!.listTeamRuns(id)).runs.length,teamId)
    const goal=()=>page.getByRole('textbox',{name:'Group goal input'})
    const plan=()=>page.getByRole('region',{name:'Plan preview'})
    const run=()=>page.getByRole('button',{name:'Run',exact:true})
    const rows=()=>plan().locator('.gb-plan-step')
    await handoffShot(page,'A7','PlanEmpty',dark,async()=>{
      await page.getByText(/Give the group a goal\./).waitFor()
      assert.equal(await runs(),0);assert.equal(await plan().count(),0)
    })
    await goal().fill('Inspect code slow-cancel')
    await page.getByRole('button',{name:'Write plan',exact:true}).click()
    await handoffShot(page,'A7','PlanWriting',dark,async()=>{
      await page.getByText('Writing plan… No steps are running.',{exact:true}).waitFor()
      assert.equal(await runs(),0)
    })
    await plan().getByText(/Offline mock plan from 2 bounded code files/).waitFor()
    assert.match(await plan().getByRole('textbox',{name:/What part/}).first().inputValue(),/index\.ts/)
    assert.equal(await runs(),0)
    await plan().getByRole('button',{name:'Discard',exact:true}).click()
    await plan().waitFor({state:'detached'})
    assert.equal(await runs(),0)

    await page.getByRole('button',{name:'Write plan',exact:true}).click()
    await plan().getByText(/Offline mock plan from 2 bounded code files/).waitFor()
    await plan().getByRole('button',{name:'Add step',exact:true}).click()
    await rows().nth(2).waitFor()
    await plan().getByRole('button',{name:'Remove part 2',exact:true}).click()
    await plan().getByRole('button',{name:'Undo',exact:true}).click()
    await rows().nth(2).waitFor()
    await plan().getByRole('button',{name:'Rename part 1',exact:true}).click()
    const stepName=plan().getByRole('textbox',{name:'Step name'})
    await stepName.fill('Review tests');await stepName.press('Enter')
    await plan().getByRole('button',{name:'Rename Review tests',exact:true}).waitFor()
    await plan().getByRole('button',{name:'Drag Review tests to reorder',exact:true}).dragTo(rows().nth(1))
    await rows().nth(1).getByRole('button',{name:'Rename Review tests',exact:true}).waitFor()
    await plan().getByRole('combobox',{name:'Reply limit for Review tests'}).selectOption('2')
    await plan().getByText(/3 replies estimated, first attempts · max 4 worker attempts/).waitFor()
    assert.equal(await runs(),0,'changing an attempt limit cannot dispatch')
    const summary=plan().getByRole('textbox',{name:'What summary asks'})
    assert.equal(await summary.getAttribute('readonly'),'')
    assert.equal(await rows().last().getByRole('button',{name:'Remove summary',exact:true}).isEnabled(),false)
    await goal().press('End');await goal().press('Enter')
    assert.equal(await runs(),0,'ordinary Enter must not run a reviewed plan')
    for(const view of handoffViewports){
      await handoffViewport(app,page,view)
      await plan().scrollIntoViewIfNeeded()
      await handoffShot(page,'A7','PlanMain',view,async()=>{
        await plan().getByRole('button',{name:'Rename Review tests',exact:true}).waitFor()
        assert.equal(await runs(),0)
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(button=>button.getAttribute('aria-label')==='Run'&&!button.disabled))
      })
    }
    await handoffViewport(app,page,dark)
    await run().click()
    const taskList=page.locator('details[aria-label="Plan steps"]')
    await handoffShot(page,'A7','PlanRunning',dark,async()=>{
      await taskList.getByText('Working',{exact:true}).first().waitFor()
      assert.equal(await runs(),1)
      assert.equal(await taskList.getByText(/Unclear result|^Failed|^Blocked/).count(),0,'normal running frame cannot contain unintended error')
      await taskList.scrollIntoViewIfNeeded()
    })
    // Poll the real native IPC reply on the Node side. A renderer predicate
    // returning a Promise is not proof the actual run finished; coordinator
    // timestamps are synthetic wave times, not process wall clocks.
    const completed=await (async()=>{
      const deadline=performance.now()+30_000
      let last:{status:string;tasks:Array<Record<string,unknown>>}|null=null
      while(performance.now()<deadline){
        const remaining=deadline-performance.now()
        let timer:ReturnType<typeof setTimeout>|undefined
        try{
          last=await Promise.race([page.evaluate(async id=>{
            const api=window.ghostBot!,{runs}=await api.listTeamRuns(id)
            if(runs.length!==1)return null
            const run=runs[0]!
            const {tasks}=await api.listTeamRunTasks(String(run.id))
            return {status:String(run.status),tasks:tasks.filter(task=>task.planKey!=='__root__')}
          },teamId),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Native plan state poll timed out')),remaining)})])
        }finally{clearTimeout(timer)}
        if(last){
          const active=last.tasks.filter(task=>['running','awaiting_approval','cancelling'].includes(String(task.status)))
          assert.equal(new Set(active.map(task=>task.assignedBotId)).size,active.length,'Same member child tasks overlap')
          if(last.status==='completed'){
            assert.ok(last.tasks.every(task=>task.status==='completed'))
            return last.tasks
          }
          if(['failed','partial_failure','cancelled','uncertain'].includes(last.status))
            throw Error('Normal generated run ended '+last.status+': '+JSON.stringify(last.tasks.map(task=>({key:task.planKey,status:task.status}))))
        }
        await delay(100)
      }
      throw Error('Normal generated run did not complete: '+JSON.stringify(last?.tasks.map(task=>({key:task.planKey,status:task.status}))))
    })()
    assert.equal(completed.length,3)
    assert.equal(completed.find(task=>task.planKey==='Review_tests')?.maxAttempts,2)
    assert.ok(completed.filter(task=>task.planKey!=='Review_tests').every(task=>task.maxAttempts===1))
    assert.ok(completed.every(task=>task.status==='completed'),JSON.stringify(completed.map(task=>({key:task.planKey,status:task.status}))))
    const workers=completed.filter(task=>task.planKey!=='lead_synthesis')
    assert.equal(workers.length,2)
    assert.equal(workers[0]!.assignedBotId,workers[1]!.assignedBotId)
    // Coordinator task timestamps use synthetic waves, not actual wall clock.
    // The native active-state poll and package dispatcher barrier prove serialization instead.
    await goal().fill('Inspect code task outcome')
    await page.getByRole('button',{name:'Write plan',exact:true}).click()
    await plan().getByText(/Offline mock plan from 2 bounded code files/).waitFor()
    await plan().getByRole('button',{name:'Add step',exact:true}).click()
    await rows().nth(2).waitFor()
    await plan().getByRole('textbox',{name:'What part 1 asks',exact:true}).fill('fail')
    await plan().getByRole('textbox',{name:'What part 2 asks',exact:true}).fill('Inspect the fixture')
    await run().click()
    await handoffShot(page,'A7','PlanError',dark,async()=>{
      await taskList.getByText(/^Failed(?: ·|$)/).first().waitFor()
      await taskList.getByText(/^Done(?: ·|$)/).first().waitFor()
      await taskList.getByText('Blocked',{exact:true}).first().waitFor()
      assert.equal(await runs(),2)
      const outcome=await page.evaluate(async id=>{
        const api=window.ghostBot!,{runs}=await api.listTeamRuns(id)
        const failedRun=runs.find(run=>run.goal==='Inspect code task outcome')
        if(!failedRun)return []
        return (await api.listTeamRunTasks(String(failedRun.id))).tasks.filter(task=>task.planKey!=='__root__').map(task=>({key:task.planKey,status:task.status}))
      },teamId)
      assert.deepEqual(outcome.map(task=>task.status).sort(),['blocked','completed','failed'],JSON.stringify(outcome))
      await taskList.scrollIntoViewIfNeeded()
    })
  } finally { await app?.close();await rm(root,{recursive:true,force:true}) }
})
