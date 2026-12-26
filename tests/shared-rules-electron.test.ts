import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {test} from 'node:test'
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {launchWorkspaceElectron} from './helpers/workspace-electron.ts'
import {handoffShot,handoffViewport,handoffViewports} from './helpers/conflict-handoff-shots.ts'

test('A5 actual app: exact scoped preview, explicit confirmation, stale refusal and guarded independently confirmed writes', {timeout:120000},async()=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-rule-e2e-'))
  const project=join(root,'Dự án A5'),other=join(root,'Other project'),data=join(root,'data')
  await Promise.all([mkdir(project),mkdir(other),mkdir(data)])
  const start='<!-- ghost-bot rules: start -->',end='<!-- ghost-bot rules: end -->'
  const original='\uFEFF# Human rules\r\n'+start+'\r\nOld shared rule\r\n'+end+'\r\nKeep human footer\n'
  // Exact repository reference wrapper has coordination/docs referrals but no independent
  // policy. A changed wrapper must not silently be treated as the known reference.
  const pointer=await readFile(new URL('../CLAUDE.md',import.meta.url),'utf8')
  const agents=join(project,'AGENTS.md'),claude=join(project,'CLAUDE.md')
  const otherA='# Independent A\n'+start+'\nOld A\n'+end+'\nkeep A\n',otherC='\uFEFF# Independent C\r\n'+start+'\r\nOld C\r\n'+end+'\r\nkeep C'
  await Promise.all([writeFile(agents,original),writeFile(claude,pointer),writeFile(join(other,'AGENTS.md'),otherA),writeFile(join(other,'CLAUDE.md'),otherC)])
  const git=(...args:string[])=>execFileSync('/usr/bin/git',args,{cwd:project,env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_AUTHOR_NAME:'Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid'}}).toString().trim()
  git('init','-qb','main');git('add','AGENTS.md','CLAUDE.md');git('commit','-qm','fixture')
  const head=git('rev-parse','HEAD')
  let app:Awaited<ReturnType<typeof launchWorkspaceElectron>>|undefined
  try{
    app=await launchWorkspaceElectron(data,{chromiumSandbox:true})
    const page=await app.firstWindow();page.setDefaultTimeout(10000)
    await page.getByRole('textbox',{name:/^Message /}).waitFor()
    const addProject=async(folder:string)=>{
      await app!.evaluate(({dialog,BrowserWindow},folder)=>{
        BrowserWindow.getAllWindows()[0]!.focus()
        const original=dialog.showOpenDialog
        dialog.showOpenDialog=async(...args:Parameters<typeof dialog.showOpenDialog>)=>{
          dialog.showOpenDialog=original
          const options=args[1]
          if(options.title!=='Register a Project Directory'||!options.properties?.includes('openDirectory'))throw Error('Unexpected folder chooser')
          return {canceled:false,filePaths:[folder]}
        }
      },folder)
      const item=await page.evaluate(()=>window.ghostBot!.addProject())
      assert.ok(item?.projectId)
      return item.projectId
    }
    const projectId=await addProject(project),otherId=await addProject(other)
    const settings=page.getByRole('dialog',{name:'Settings',exact:true})
    const open=async()=>{
      await page.keyboard.press('Control+,');await settings.waitFor()
      await settings.getByRole('button',{name:'Shared rules',exact:true}).click()
      await settings.getByRole('combobox',{name:'Project'}).selectOption(projectId)
    }
    const editor=settings.getByRole('textbox',{name:'Project rules'})
    const preview=settings.getByRole('button',{name:'Preview diff'})
    const write=settings.getByRole('button',{name:/^Write (AGENTS|CLAUDE)\.md$/})
    const files=settings.getByRole('tablist',{name:'Rule files'})
    const panel=settings.getByRole('tabpanel')
    const picker=settings.getByRole('combobox',{name:'Project'})
    let discardCount=0
    const answerDiscard=(answer:boolean)=>{
      page.once('dialog',async d=>{
        assert.equal(d.type(),'confirm');assert.equal(d.message(),'Discard unwritten project rules?')
        discardCount++
        if(answer)await d.accept();else await d.dismiss()
      })
    }
    const closeDirty=async()=>{
      const prior=discardCount;answerDiscard(true);await page.keyboard.press('Escape');await settings.waitFor({state:'detached'});assert.equal(discardCount,prior+1)
    }
    const nativeChoice=async(response:0|1,hold=false,folder=project,selected='AGENTS.md')=>{
      await app!.evaluate(({dialog,BrowserWindow},{root,response,hold,selected})=>{
        BrowserWindow.getAllWindows()[0]!.focus()
        const original=dialog.showMessageBox
        dialog.showMessageBox=async(...args:Parameters<typeof dialog.showMessageBox>)=>{
          dialog.showMessageBox=original
          const options=args[1]
          if(options.message!==`Write the previewed rules to ${selected}?`||options.detail!==root+'\n'+selected+' (update only)\n'+(selected==='AGENTS.md'?'CLAUDE.md':'AGENTS.md')+' (not written)\nNo Git commit or provider call is made.'||
            JSON.stringify(options.buttons)!==JSON.stringify(['Cancel','Write'])||options.defaultId!==0||options.cancelId!==0)throw Error('Unexpected native rules consent')
          if(hold)return new Promise(resolve=>{
            ;(globalThis as typeof globalThis&{releaseRulesConsent?:()=>void}).releaseRulesConsent=()=>{
              delete (globalThis as typeof globalThis&{releaseRulesConsent?:()=>void}).releaseRulesConsent
              resolve({response,checkboxChecked:false})
            }
          })
          return {response,checkboxChecked:false}
        }
      },{root:folder,response,hold,selected})
    }
    const main=handoffViewports[0]
    await handoffViewport(app,page,main);await open()
    await handoffShot(page,'A5','RulesEmpty',main,async()=>{
      assert.equal(await editor.inputValue(),'');await settings.getByText('No rules drafted.').waitFor()
      assert.equal(await files.count(),0)
    })
    await settings.getByRole('button',{name:'Close settings',exact:true}).click()
    await settings.waitFor({state:'detached'})
    for(const view of handoffViewports){
      await handoffViewport(app,page,view);await open()
      await editor.fill('Viết thử\nKeep local work intact')
      await editor.press('Tab');assert.equal(await preview.evaluate(el=>document.activeElement===el),true)
      await preview.click();await files.getByRole('tab',{name:'AGENTS.md'}).waitFor()
      await panel.getByText(/Viết thử/).waitFor()
      await handoffShot(page,'A5','RulesMain',view,async()=>{
        assert.equal(await write.isEnabled(),true)
        const dim=await settings.evaluate(el=>{
          const modal=el.querySelector('.gb-settings-modal')!.getBoundingClientRect()
          const text=el.querySelector('.gb-shared-rules textarea')!.getBoundingClientRect()
          const diff=el.querySelector('.gb-rules-diff')!
          return {width:modal.width,height:modal.height,editor:text.height,diff:diff.getBoundingClientRect().height,overflow:getComputedStyle(diff).overflowY}
        })
        assert.ok(dim.width<=940&&dim.height<=700&&dim.width<=view.width&&dim.height<=view.height)
        if(view.width===1440)assert.ok(Math.abs(dim.width-940)<=1&&Math.abs(dim.height-700)<=1)
        assert.ok(Math.abs(dim.editor-128)<=1&&Math.abs(dim.diff-236)<=1,JSON.stringify(dim));assert.equal(dim.overflow,'auto')
      })
      await files.getByRole('tab',{name:'AGENTS.md'}).focus();await page.keyboard.press('ArrowRight')
      await panel.getByText('Already matches.').waitFor()
      assert.equal(await files.getByRole('tab',{name:'CLAUDE.md'}).evaluate(el=>document.activeElement===el),true)
      await page.keyboard.press('ArrowLeft');await panel.getByText(/Viết thử/).waitFor()
      assert.equal(await readFile(agents,'utf8'),original);assert.equal(await readFile(claude,'utf8'),pointer)
      await closeDirty()
    }
    await handoffViewport(app,page,main);await open()
    // Reject switching projects with a dirty draft; explicit discard clears it and old preview.
    await editor.fill('Draft for this project');await preview.click();await files.waitFor()
    answerDiscard(false);await picker.selectOption(otherId);assert.equal(await picker.inputValue(),projectId)
    assert.equal(await editor.inputValue(),'Draft for this project')
    answerDiscard(true);await picker.selectOption(otherId);assert.equal(await editor.inputValue(),'')
    assert.equal(await files.count(),0)
    await editor.fill('New shared content');await preview.click();await files.waitFor()
    assert.equal(await write.isEnabled(),true);await settings.getByText(/Write applies only to AGENTS.md/).waitFor()
    await panel.getByText(/New shared content/).waitFor()
    await files.getByRole('tab',{name:'CLAUDE.md'}).click();await panel.getByText(/New shared content/).waitFor()
    assert.equal(await readFile(join(other,'AGENTS.md'),'utf8'),otherA);assert.equal(await readFile(join(other,'CLAUDE.md'),'utf8'),otherC)
    await files.getByRole('tab',{name:'AGENTS.md'}).click()
    await nativeChoice(1,false,other,'AGENTS.md');await write.click()
    await settings.getByText('AGENTS.md saved. CLAUDE.md still differs. Preview again before writing it.').waitFor()
    assert.equal(await readFile(join(other,'AGENTS.md'),'utf8'),otherA.replace('Old A\n','New shared content\n'))
    assert.equal(await readFile(join(other,'CLAUDE.md'),'utf8'),otherC)
    assert.equal(await files.count(),0)
    await preview.click();await files.waitFor()
    await files.getByRole('tab',{name:'CLAUDE.md'}).click();await panel.getByText(/New shared content/).waitFor()
    await nativeChoice(0,false,other,'CLAUDE.md');await write.click()
    await settings.getByText('Write cancelled. CLAUDE.md was not written. Earlier saves remain unchanged.').waitFor()
    assert.equal(await readFile(join(other,'CLAUDE.md'),'utf8'),otherC)
    await preview.click();await files.waitFor()
    await files.getByRole('tab',{name:'CLAUDE.md'}).click()
    await nativeChoice(1,false,other,'CLAUDE.md');await write.click()
    await settings.getByText('CLAUDE.md saved. Both managed rule sections match.').waitFor()
    assert.equal(await readFile(join(other,'CLAUDE.md'),'utf8'),otherC.replace('Old C\r\n','New shared content\r\n'))
    assert.equal(await readFile(join(other,'AGENTS.md'),'utf8'),otherA.replace('Old A\n','New shared content\n'))
    await picker.selectOption(projectId);assert.equal(await editor.inputValue(),'')
    await editor.fill('Viết thử');await preview.click();await files.waitFor()
    await nativeChoice(0,true);await write.click()
    await handoffShot(page,'A5','RulesRunning',main,async()=>{
      await settings.getByRole('status').filter({hasText:'Write pending…'}).waitFor()
      assert.equal(await write.isDisabled(),true);assert.equal(await editor.isDisabled(),true)
    })
    assert.equal(await readFile(agents,'utf8'),original);assert.equal(await readFile(claude,'utf8'),pointer)
    await app.evaluate(()=>{const release=(globalThis as typeof globalThis&{releaseRulesConsent?:()=>void}).releaseRulesConsent;if(!release)throw Error('Native consent not pending');release()})
    await settings.getByText('Write cancelled. AGENTS.md was not written. Earlier saves remain unchanged.').waitFor()
    assert.equal(await files.count(),0);assert.equal(await readFile(agents,'utf8'),original);assert.equal(await readFile(claude,'utf8'),pointer)
    await preview.click();await files.waitFor()
    await nativeChoice(1);await editor.focus();await page.keyboard.press('Control+Enter')
    await settings.getByText('AGENTS.md saved. Both managed rule sections match.').waitFor()
    const after=original.replace('Old shared rule\r\n','Viết thử\r\n')
    assert.equal(await readFile(agents,'utf8'),after);assert.equal(await readFile(claude,'utf8'),pointer)
    assert.equal(git('rev-parse','HEAD'),head);assert.equal(git('status','--porcelain=v1'),'M AGENTS.md')
    // Stale counterpart and stale target both refuse native-confirmed write.
    await editor.fill('Second');await preview.click();await files.waitFor()
    const externalC='Independent external rules'
    await writeFile(claude,externalC);await nativeChoice(1);await write.click()
    await handoffShot(page,'A5','RulesError',main,async()=>{
      await settings.getByText(/changed on disk/i).waitFor()
      await settings.getByText(/Write applies only to AGENTS.md/).waitFor()
      assert.equal(await write.isEnabled(),true)
    })
    assert.equal(await readFile(agents,'utf8'),after);assert.equal(await readFile(claude,'utf8'),externalC)
    await writeFile(claude,pointer);await preview.click();await files.waitFor()
    const externalA=after+'External A change\n'
    await writeFile(agents,externalA);await nativeChoice(1);await write.click()
    await settings.getByText(/changed on disk/i).waitFor()
    assert.equal(await readFile(agents,'utf8'),externalA);assert.equal(await readFile(claude,'utf8'),pointer)
    assert.equal(git('rev-parse','HEAD'),head)
    await closeDirty()
  } finally {
    await app?.evaluate(()=>{(globalThis as typeof globalThis&{releaseRulesConsent?:()=>void}).releaseRulesConsent?.()}).catch(()=>{})
    await app?.close().catch(()=>{});await rm(root,{recursive:true,force:true})
  }
})
