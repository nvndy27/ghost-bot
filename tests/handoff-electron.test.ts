import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdir,mkdtemp,readFile,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchWorkspaceElectron } from './helpers/workspace-electron.ts'
import { handoffShot,handoffViewport,handoffViewports } from './helpers/conflict-handoff-shots.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'

async function poll<T>(read:()=>Promise<T>,accept:(value:T)=>boolean):Promise<T>{
  const deadline=performance.now()+15000
  for(;;){
    const value=await read();if(accept(value))return value
    if(performance.now()>=deadline)throw Error('Handoff IPC evidence did not become current')
    await new Promise(r=>setTimeout(r,100))
  }
}

test('A4 built app: exact source, authorized worktrees, cancel, mock summary, unsent draft, backlink and reload',{timeout:120000},async()=>{
  const root=await mkdtemp(join(tmpdir(),'handoff-e2e-')),profile=join(root,'profile'),work=join(root,'work'),linked=join(root,'linked'),other=join(root,'other')
  let app:Awaited<ReturnType<typeof launchWorkspaceElectron>>|undefined
  try{
    await Promise.all([mkdir(work),mkdir(other)])
    const git=(cwd:string,...args:string[])=>execFileSync('/usr/bin/git',args,{cwd,env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_AUTHOR_NAME:'Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid'}}).toString()
    git(work,'init','-qb','main');await writeFile(join(work,'changed.txt'),'old\n');await writeFile(join(work,'excluded.txt'),'old\n');git(work,'add','.');git(work,'commit','-qm','baseline');git(work,'worktree','add','-qb','handoff-target',linked)
    await writeFile(join(work,'changed.txt'),'changed\n');await writeFile(join(work,'excluded.txt'),'excluded\n');await writeFile(join(work,'.env'),'SYNTHETIC_SECRET=never-transfer\n')
    const initialGit=git(work,'status','--porcelain=v1')
    const db=await openGhostBotDatabase(profile)
    try{
      seedInitialBotsIfNeeded(db);const now=new Date().toISOString()
      for(const [id,path,runtime,model] of [['developer',work,'mock-offline','codex-mock'],['chief',work,'codex','gpt-5-codex'],['researcher',linked,'claude-plan','claude-sonnet-4-5']])db.sqlite.prepare("UPDATE agents SET runtime_id=?,model_id=?,permission_mode='read-only',workspace_path=? WHERE id=?").run(runtime!,model!,path!,id!)
      for(const [id,title] of [['handoff-src','Handoff Source'],['handoff-empty','Handoff Empty'],['handoff-other','Handoff Other']])db.sqlite.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES (?,'developer','local','mock-offline',?,?,?)").run(id!,title!,now,now)
      db.sqlite.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at) VALUES ('handoff-codex-source','chief','local','codex','Offline Codex Source',?,?)").run(now,now)
      const msg=db.sqlite.prepare('INSERT INTO messages(id,session_id,role,content_json,created_at,seq_order) VALUES (?,?,?,?,?,?)')
      msg.run('handoff-goal','handoff-src','user',JSON.stringify({text:'Sửa lỗi đăng nhập, password=synthetic-test-password'}),now,1)
      msg.run('handoff-claim','handoff-src','assistant',JSON.stringify({text:'Claimed invented-file.ts without evidence'}),now,2)
      msg.run('handoff-cross-goal','handoff-codex-source','user',JSON.stringify({text:'Offline cross-provider goal'}),now,1)
      msg.run('handoff-unrelated','handoff-other','user',JSON.stringify({text:'unrelated-private-marker'}),now,1)
    }finally{db.close()}
    app=await launchWorkspaceElectron(profile,{chromiumSandbox:true})
    const page=await app.firstWindow();page.setDefaultTimeout(15000)
    await page.getByRole('textbox',{name:/Message /}).waitFor()
    // Setup only: grant the fixture's directories through one exact native consent per call.
    const authorize=async(id:string,path:string)=>{
      await app!.evaluate(({dialog},path)=>{
        const original=dialog.showMessageBox
        dialog.showMessageBox=async(...args:Parameters<typeof dialog.showMessageBox>)=>{
          dialog.showMessageBox=original
          const options=args[1]
          if(options.title!=='Allow read access?'||options.message!=='Let this bot read its folder?'||options.detail!==path)throw Error('Unexpected native consent')
          return {response:1,checkboxChecked:false}
        }
      },path)
      assert.equal(await page.evaluate(id=>window.ghostBot!.authorizeWorkspaceRead(id),id),true)
      const scope=await page.evaluate(id=>window.ghostBot!.resolveWorkspaceContext({botId:id}),id)
      assert.ok(scope.authorized&&scope.workspaceId&&scope.authGeneration)
    }
    await authorize('developer',work);await authorize('researcher',linked);await authorize('chief',work)
    // The bot Git route deliberately refuses .git pointer files. Enroll both actual checkouts
    // through the existing folder chooser; no shell trust or additional run permission is granted.
    const register=async(path:string)=>{
      await app!.evaluate(({dialog},path)=>{
        const original=dialog.showOpenDialog
        dialog.showOpenDialog=async(...args:Parameters<typeof dialog.showOpenDialog>)=>{
          dialog.showOpenDialog=original
          if(args[1]?.title!=='Register a Project Directory')throw Error('Unexpected project chooser')
          return {canceled:false,filePaths:[path]}
        }
      },path)
      const project=await page.evaluate(()=>window.ghostBot!.addProject());assert.ok(project?.projectId);return project.projectId
    }
    await register(work);const linkedProject=await register(linked)
    const inventory=await poll(()=>page.evaluate(async id=>{
      try{return await window.ghostBot!.listProjectWorktrees(id)}catch(error){if(error instanceof Error&&error.message.includes('Project inspection is busy. Try again shortly.'))return null;throw error}
    },linkedProject),value=>value?.kind==='git')
    assert.ok(inventory?.kind==='git')
    assert.ok(inventory.worktrees.some(tree=>tree.projectId===linkedProject&&tree.path===linked&&tree.worktreeId===inventory.worktreeId&&tree.branch==='handoff-target'&&tree.availability==='available'))
    async function openSource(sessionId:string,botId='developer',name='Developer'){
      await page.evaluate(async ({botId,sessionId})=>{await window.ghostBot!.setActiveSession({agentId:botId,sessionId});await window.ghostBot!.setActiveBot(botId)},{botId,sessionId})
      await page.reload();await page.getByRole('textbox',{name:'Message '+name}).waitFor()
      await poll(()=>page.evaluate(async botId=>({bot:(await window.ghostBot!.listBots()).activeBotId,session:(await window.ghostBot!.listSessions({agentId:botId})).activeSessionId}),botId),v=>v.bot===botId&&v.session===sessionId)
    }
    const dialog=page.getByRole('dialog',{name:'Hand off'})
    const open=async()=>{await page.getByRole('button',{name:'Chat actions'}).click();await page.getByRole('menuitem',{name:'Hand off'}).click();await dialog.waitFor();await dialog.getByText('Reading local chat and Git…').waitFor({state:'hidden'})}
    const discard=async()=>{await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await dialog.getByRole('button',{name:'Discard',exact:true}).click();await dialog.waitFor({state:'detached'})}
    const choose=async()=>{
      await dialog.getByRole('combobox',{name:'Recipient'}).selectOption('researcher')
      try{await dialog.getByText('Worktree: main → handoff-target',{exact:true}).waitFor()}
      catch(error){const observed=await dialog.locator('small').filter({hasText:/^Worktree:/}).allTextContents();const scope=await page.evaluate(async()=>{const c=await window.ghostBot!.resolveWorkspaceContext({botId:'researcher'});return {authorized:c.authorized,ownerId:c.ownerId,canonicalRoot:c.canonicalRoot,workspaceId:c.workspaceId}});throw Error('Expected exact registered worktree label; observed '+JSON.stringify({observed,scope}),{cause:error})}
    }
    const main=handoffViewports[0]
    await openSource('handoff-empty');await handoffViewport(app,page,main);await open()
    await handoffShot(page,'A4','HandoffEmpty',main,async()=>{await dialog.getByText('This chat has no messages yet. Write the goal yourself.').waitFor();assert.equal(await dialog.getByRole('textbox',{name:'Goal'}).inputValue(),'');assert.equal(await dialog.getByRole('button',{name:'Hand off',exact:true}).isDisabled(),true)})
    await dialog.getByRole('button',{name:'Close',exact:true}).click();await dialog.waitFor({state:'detached'})
    await openSource('handoff-src')
    const before=await page.evaluate(async()=>{const b=window.ghostBot!;return {target:(await b.listSessions({agentId:'researcher'})).total,source:(await b.listMessages({sessionId:'handoff-src'})).messages.map(m=>m.id)}})
    for(const view of handoffViewports){
      await handoffViewport(app,page,view);await open()
      const goal=dialog.getByRole('textbox',{name:'Goal'});assert.match(await goal.inputValue(),/Sửa lỗi đăng nhập/);assert.doesNotMatch(await goal.inputValue(),/synthetic-test-password|unrelated-private-marker/)
      assert.equal(await dialog.getByRole('textbox',{name:'Done'}).inputValue(),'');assert.equal(await dialog.getByRole('checkbox',{name:'changed.txt'}).isChecked(),true);await dialog.getByRole('checkbox',{name:'excluded.txt'}).uncheck()
      assert.equal(await dialog.getByRole('checkbox',{name:'.env'}).count(),0);await choose()
      await handoffShot(page,'A4','HandoffMain',view,async()=>{const box=await dialog.boundingBox();assert.ok(box&&Math.abs(box.width-640)<=1&&box.y>=0&&box.y+box.height<=view.height)
        const dimensions=await dialog.evaluate(el=>({header:el.querySelector('header')!.getBoundingClientRect().height,footer:el.querySelector('footer')!.getBoundingClientRect().height,overflow:getComputedStyle(el.querySelector('.gb-handoff-body')!).overflowY}))
        assert.ok(Math.abs(dimensions.header-56)<=1&&Math.abs(dimensions.footer-56)<=1);assert.equal(dimensions.overflow,'auto')
        await poll(()=>dialog.getByRole('button',{name:'Hand off',exact:true}).isEnabled(),Boolean)})
      await discard()
    }
    assert.deepEqual(await page.evaluate(async()=>{const b=window.ghostBot!;return {target:(await b.listSessions({agentId:'researcher'})).total,source:(await b.listMessages({sessionId:'handoff-src'})).messages.map(m=>m.id)}}),before)
    await handoffViewport(app,page,main);await open();await dialog.getByRole('textbox',{name:'Goal'}).fill('Manual exact goal');await dialog.getByRole('button',{name:'Mock summary · Developer'}).click()
    await handoffShot(page,'A4','HandoffRunning',main,async()=>{await dialog.getByText('Writing handoff…').waitFor()})
    if(process.env.GHOST_SHOTS)assert.equal(await dialog.getByText('Writing handoff…').isVisible(),true,'Running must remain visible through actual capture')
    await dialog.getByText('Writing handoff…').waitFor({state:'hidden'});assert.equal(await dialog.getByRole('textbox',{name:'Goal'}).inputValue(),'Manual exact goal');assert.match(await dialog.getByRole('textbox',{name:'Still blocked'}).inputValue(),/Mock summary/)
    await dialog.getByRole('checkbox',{name:'excluded.txt'}).uncheck();await choose()
    // Change a real recipient's workspace after selection: the actual submit must refuse instead of copying stale authority.
    await page.evaluate(async path=>{await window.ghostBot!.updateBot({id:'researcher',patch:{workspacePath:path}})},other)
    await dialog.getByRole('button',{name:'Hand off',exact:true}).click()
    await handoffShot(page,'A4','HandoffError',main,async()=>{await dialog.getByRole('alert').filter({hasText:'Could not hand off'}).waitFor()})
    assert.equal(await dialog.getByRole('textbox',{name:'Goal'}).inputValue(),'Manual exact goal');await discard()
    assert.equal(await page.evaluate(async()=> (await window.ghostBot!.listSessions({agentId:'researcher'})).total),before.target)
    await page.evaluate(async path=>{await window.ghostBot!.updateBot({id:'researcher',patch:{workspacePath:path}})},linked)
    assert.equal(await page.evaluate(()=>window.ghostBot!.authorizeWorkspaceRead('researcher')),true)
    assert.ok((await page.evaluate(()=>window.ghostBot!.resolveWorkspaceContext({botId:'researcher'}))).authorized)
    await open();await dialog.getByRole('textbox',{name:'Goal'}).fill('Sửa lỗi đăng nhập');await dialog.getByRole('checkbox',{name:'excluded.txt'}).uncheck();await choose()
    await dialog.getByRole('button',{name:'Hand off',exact:true}).click();await dialog.waitFor({state:'detached'})
    const target=await poll(()=>page.evaluate(async()=>{const x=await window.ghostBot!.listSessions({agentId:'researcher'});return {total:x.total,id:x.activeSessionId}}),v=>v.total===before.target+1&&Boolean(v.id))
    assert.ok(target.id);const composer=page.getByRole('textbox',{name:'Message Researcher'});await composer.waitFor()
    const text=await composer.inputValue();assert.match(text,/Sửa lỗi đăng nhập/);assert.match(text,/changed\.txt/);assert.match(text,/main → handoff-target/);assert.doesNotMatch(text,/excluded\.txt|invented-file\.ts|synthetic-test-password|\.env/)
    assert.deepEqual(await page.evaluate(async id=>(await window.ghostBot!.listMessages({sessionId:id})).messages,target.id),[])
    // The restored bot's composer may mount while its exact session is still hydrating.
    // Verify the durable exact draft BEFORE reloading and wait for the actual restored value,
    // not just a visible textbox. The bounded poll cannot pass an empty or different draft.
    assert.equal(await page.evaluate(id=>JSON.parse(localStorage.getItem('ghost-chat-drafts')??'{}')['session:'+id],target.id),text)
    await page.reload();await composer.waitFor()
    const restored=await poll(async()=>({draft:await composer.inputValue(),active:(await page.evaluate(()=>window.ghostBot!.listSessions({agentId:'researcher'}))).activeSessionId}),v=>v.draft===text&&v.active===target.id)
    assert.deepEqual(restored,{draft:text,active:target.id})
    await openSource('handoff-src');const backlink=page.getByRole('button',{name:'Open handoff with Researcher'});await backlink.waitFor();await backlink.click();await composer.waitFor();assert.equal(await composer.inputValue(),text)
    // Two distinct saved provider identities; neither executes. The source cannot request a live summary.
    await openSource('handoff-codex-source','chief','Chief of Staff');await open()
    assert.equal(await dialog.getByRole('textbox',{name:'Goal'}).inputValue(),'Offline cross-provider goal')
    assert.equal(await dialog.getByRole('button',{name:'Mock summary · Chief of Staff'}).isDisabled(),true)
    await choose();await dialog.getByRole('button',{name:'Hand off',exact:true}).click();await dialog.waitFor({state:'detached'})
    const cross=await poll(()=>page.evaluate(async()=>{const b=window.ghostBot!,list=await b.listSessions({agentId:'researcher'});return {total:list.total,id:list.activeSessionId}}),v=>v.total===before.target+2&&Boolean(v.id)&&v.id!==target.id)
    assert.ok(cross.id);await composer.waitFor();assert.match(await composer.inputValue(),/Offline cross-provider goal/)
    const runtimeFacts=await page.evaluate(async id=>{const b=window.ghostBot!,source=await b.listMessages({sessionId:'handoff-codex-source',searchVisibleOnly:true}),target=await b.listMessages({sessionId:id,searchVisibleOnly:true});return {source:source.session.runtimeId,target:target.session.runtimeId,messages:target.messages}},cross.id)
    assert.deepEqual(runtimeFacts,{source:'codex',target:'claude-plan',messages:[]})
    const verify=await openGhostBotDatabase(profile)
    try{assert.equal(verify.sqlite.prepare('SELECT count(*) AS n FROM runs WHERE session_id=?').get(target.id)?.n,0);assert.equal(verify.sqlite.prepare('SELECT count(*) AS n FROM runs WHERE session_id=?').get('handoff-src')?.n,1);assert.equal(verify.sqlite.prepare('SELECT count(*) AS n FROM approvals').get()?.n,0);assert.equal(verify.sqlite.prepare('SELECT count(*) AS n FROM runs WHERE session_id IN (?,?)').get('handoff-codex-source',cross.id)?.n,0)}finally{verify.close()}
    assert.equal(git(work,'status','--porcelain=v1'),initialGit);assert.equal(await readFile(join(work,'changed.txt'),'utf8'),'changed\n');assert.equal(await readFile(join(work,'excluded.txt'),'utf8'),'excluded\n')
  }finally{await app?.close();await rm(root,{recursive:true,force:true})}
})
