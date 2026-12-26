// Proposed release-only gate. Do not run before phase1 merge. Run only on a disposable
// GitHub-hosted Windows CI account, or Linux with a private mkdtemp profile.
// Usage: node scripts/verify-installed-upgrade.mjs <installed GhostBot.exe | current AppImage> [evidence.json]
// Local synthetic seed inspection (NOT app acceptance): node scripts/verify-installed-upgrade.mjs --seed-only
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const BASE = 'b401552d8cebc1877bf0a98915d890e370ae41eb'
const EXPECTED_VERSIONS = Array.from({length:18}, (_,i)=>i+1)
const windows = process.platform === 'win32'
const [target, evidencePath, installerPath, installerSha256] = process.argv.slice(2)
assert.ok(target, 'Pass an installed executable/AppImage or --seed-only')
assert.ok(process.versions.node.split('.')[0] === '24', 'Use the repository pinned Node 24')
const seedOnly = target === '--seed-only'
// The version being released: the package under test must be exactly this one.
const expectedVersion = JSON.parse(readFileSync(new URL('../apps/desktop/package.json', import.meta.url), 'utf8')).version
assert.match(expectedVersion, /^\d+\.\d+\.\d+$/)
async function sha256(path) { const hash=createHash('sha256'); for await (const chunk of createReadStream(path)) hash.update(chunk); return hash.digest('hex') }
if (!seedOnly && windows) {
  assert.equal(process.env.CI, 'true')
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'Refuse non-disposable Windows accounts')
}
if (!seedOnly && !windows) assert.equal(process.platform,'linux','Only Windows and Linux packaged acceptance supported')
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trimEnd()
assert.equal(git('rev-parse', BASE + '^{commit}'),BASE,'Exact baseline commit must exist locally; fetch only the pinned repository commit in CI if missing')
const appPackage = JSON.parse(git('show',BASE + ':apps/desktop/package.json'))
assert.equal(appPackage.version,'0.2.57')
const root = realpathSync(mkdtempSync(join(realpathSync(tmpdir()),'ghost-upgrade-0257-')))
const markerToken = randomUUID()
let ownedProfile = null
let app
try {
const source = join(root,'baseline-code')
mkdirSync(source,{mode:0o700})
for (const name of ['migrations.ts','seed.ts']) {
  const bytes=execFileSync('git',['show',BASE+':apps/daemon/src/db/'+name])
  writeFileSync(join(source,name),bytes,{mode:0o600})
}
const {runMigrations,MIGRATIONS}=await import(pathToFileURL(join(source,'migrations.ts')).href)
const {seedInitialBotsIfNeeded}=await import(pathToFileURL(join(source,'seed.ts')).href)
assert.deepEqual(MIGRATIONS.map(x=>x.version),EXPECTED_VERSIONS.slice(0,17))

const dbDir = (() => {
  if (seedOnly || !windows) {
    const dir = join(root,'data');mkdirSync(dir,{mode:0o700});return dir
  }
  // This app intentionally ignores GHOST_BOT_DATA_DIR on Windows. A fresh CI
  // account's actual OS Roaming profile is the only production-compatible path.
  // Never overwrite or change any existing Ghost Bot profile.
  const actual = execFileSync('powershell',['-NoProfile','-NonInteractive','-Command',
    '[Environment]::GetFolderPath([Environment+SpecialFolder]::ApplicationData)'],{encoding:'utf8'}).trim()
  assert.match(actual,/^[a-z]:\\/i,'Require local per-user appData')
  assert.ok(process.env.APPDATA)
  const parent=realpathSync.native(actual)
  assert.equal(parent.toLowerCase(),realpathSync.native(process.env.APPDATA).toLowerCase())
  const profile=join(parent,'ghost-bot-v02-dev')
  assert.ok(!existsSync(profile),'Refuse pre-existing Ghost Bot data; migration must run before fresh-app verification')
  mkdirSync(profile,{recursive:false})
  // mkdir cannot overwrite existing directory; marker binds cleanup to this run.
  ownedProfile=profile
  writeFileSync(join(profile,'.upgrade-fixture-owned'),markerToken,{flag:'wx'})
  const dir=join(profile,'data');mkdirSync(dir);return dir
})()
const dbFile=join(dbDir,'ghost-bot.sqlite')
const project=join(root,'workspace')
mkdirSync(project,{mode:0o700})
const at='2026-12-01T10:00:00.000Z'
const activeSession='upgrade-fixture-active', archivedSession='upgrade-fixture-archived'
const runId='upgrade-fixture-run', teamId='upgrade-fixture-group'
const groupTurn='9ae5c8b8-f96b-4c74-93d1-c807caa13e39'
const texts={
  activeUser:'Old 0.2.57 chat: nội dung cần giữ nguyên.',
  activeReply:'Old 0.2.57 reply: checked the synthetic workspace.',
  archived:'Lịch sử nâng cấp cũ: sửa lỗi đăng nhập.',
  group:'Cuộc họp nâng cấp cũ: tìm nội dung nhóm.',
  append:'New installed mock reply persistence probe.',
}
const oldSettings={
  general:{launchBehavior:'restore',diagnosticsOptIn:false},
  appearance:{theme:'light',reducedMotion:true,leftWidth:260,rightWidth:360,leftCollapsed:false,rightCollapsed:false,workspaceTab:'overview'},
  personalization:{defaultInstructions:'Synthetic 0.2.57 preference; keep this text.',responseStyle:'concise'},
  permissions:{defaultPermissionMode:'read-only'},
  privacy:{redactLogs:true,retentionDays:60},
  memory:{enabled:true,automaticRetrieval:false,includeUserWide:false,externalProviderConsent:false},
  knowledge:{enabled:true,automaticRetrieval:false,includeUserWide:false,externalProviderConsent:false},
  mcp:{enabled:false,externalProviderTransmissionConsent:false},
}
function integrity(db){
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  assert.equal(Object.values(db.prepare('PRAGMA integrity_check').get())[0],'ok')
}
function versions(db){return db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(r=>r.version)}
function seed() {
  assert.ok(!existsSync(dbFile))
  const db=new DatabaseSync(dbFile)
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;')
    assert.equal(runMigrations(db),17)
    const handle={sqlite:db,transaction(fn){db.exec('BEGIN IMMEDIATE');try{const value=fn();db.exec('COMMIT');return value}catch(e){db.exec('ROLLBACK');throw e}}}
    seedInitialBotsIfNeeded(handle)
    db.prepare("UPDATE agents SET workspace_path=?,permission_mode='read-only' WHERE id='chief'").run(project)
    handle.transaction(()=>{
      const session=db.prepare("INSERT INTO sessions(id,agent_id,account_id,runtime_id,title,created_at,updated_at,archived_at) VALUES (?,'chief','local','mock-offline',?,?,?,?)")
      session.run(activeSession,'Old 0.2.57 personal chat',at,at,null)
      session.run(archivedSession,'Old 0.2.57 archived chat',at,at,at)
      db.prepare("INSERT INTO runs(id,session_id,agent_id,idempotency_key,runtime_id,model_id,effort,permission_mode,config_snapshot_json,status,started_at,ended_at,created_at) VALUES (?,?,'chief','fixture-old','mock-offline','gpt-6.2-mock','medium','read-only',?,'completed',?,?,?)").run(runId,activeSession,JSON.stringify({runtimeId:'mock-offline',workspacePath:project,permissionMode:'read-only'}),at,at,at)
      const message=db.prepare("INSERT INTO messages(id,session_id,role,content_json,seq_order,status,created_at,updated_at,run_id) VALUES (?,?,?,?,?,'complete',?,?,?)")
      message.run('upgrade-old-user',activeSession,'user',JSON.stringify({text:texts.activeUser}),1,at,at,runId)
      message.run('upgrade-old-assistant',activeSession,'assistant',JSON.stringify({text:texts.activeReply}),2,at,at,runId)
      message.run('upgrade-old-archived',archivedSession,'user',JSON.stringify({text:texts.archived}),1,at,at,null)
      const setting=db.prepare('INSERT OR REPLACE INTO settings(key,value_json,updated_at) VALUES (?,?,?)')
      setting.run('ui.activeBotId',JSON.stringify('chief'),at)
      setting.run('ui.activeSessionByBot.v1',JSON.stringify({chief:activeSession}),at)
      setting.run('app.settings.v1',JSON.stringify(oldSettings),at)
      db.prepare("INSERT INTO teams(id,name,leader_agent_id,owner_id,lead_bot_id,member_bot_ids_json,created_at,updated_at) VALUES (?,'Old 0.2.57 group','chief','local-user','chief','[\"chief\"]',?,?)").run(teamId,at,at)
      db.prepare("INSERT INTO team_members(team_id,agent_id,role) VALUES (?,'chief','lead')").run(teamId)
      db.prepare("INSERT INTO team_discussion_turns(id,team_id,operation_id,prompt,replies_json,created_at,discussion_id) VALUES (?,?,?,?,?,?,NULL)").run(groupTurn,teamId,'12ad815f-64a6-44d1-92e9-91f9160b28d7',texts.group,JSON.stringify([{botId:'chief',routing:{runtimeId:'mock-offline',accountId:'local',modelId:'gpt-6.2-mock',effort:'medium'},revision:'baseline-fixture',text:'Old group reply.',round:1}]),at)
    })
    assert.deepEqual(versions(db),EXPECTED_VERSIONS.slice(0,17))
    integrity(db)
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {db.close()}
  if(!windows)chmodSync(dbFile,0o600)
}
function readSnapshot(expectedVersions){
  const db=new DatabaseSync(dbFile,{readOnly:true})
  try{
    assert.deepEqual(versions(db),expectedVersions)
    integrity(db)
    // Deliberately compare all original message fields and stable original session fields;
    // the active session's normal updated_at may change when new text is appended.
    return {
      sessions:db.prepare("SELECT id,agent_id,account_id,runtime_id,title,created_at,archived_at FROM sessions WHERE id IN (?,?) ORDER BY id").all(activeSession,archivedSession),
      messages:db.prepare("SELECT * FROM messages WHERE id IN ('upgrade-old-user','upgrade-old-assistant','upgrade-old-archived') ORDER BY id").all(),
      run:db.prepare('SELECT * FROM runs WHERE id=?').get(runId),
      groupTurn:db.prepare('SELECT * FROM team_discussion_turns WHERE id=?').get(groupTurn),
      settings:JSON.parse(db.prepare("SELECT value_json FROM settings WHERE key='app.settings.v1'").get().value_json),
    }
  }finally{db.close()}
}
function appEnvironment(){
  // Allow only OS launch essentials; no provider keys, auth paths or Electron sandbox overrides.
  const allowed=/^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|USERPROFILE|USERNAME|HOMEDRIVE|HOMEPATH|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|SYSTEMDRIVE|PROCESSOR_ARCHITECTURE|LANG|LC_ALL|DISPLAY|XAUTHORITY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)$/i
  const env=Object.fromEntries(Object.entries(process.env).filter(([key,value])=>allowed.test(key)&&typeof value==='string'))
  Object.assign(env,{GHOST_BOT_RUNTIME_MODE:'mock',GHOST_BOT_SMOKE_EXIT:'0',GHOST_SECRET_STORE_MODE:'unavailable'})
  if(!windows){
    for(const sub of ['home','config','cache'])mkdirSync(join(root,sub),{recursive:true,mode:0o700})
    Object.assign(env,{HOME:join(root,'home'),XDG_CONFIG_HOME:join(root,'config'),XDG_CACHE_HOME:join(root,'cache'),GHOST_BOT_DATA_DIR:dbDir,APPIMAGE_EXTRACT_AND_RUN:'1'})
  }
  return env
}
  seed()
  const before=readSnapshot(EXPECTED_VERSIONS.slice(0,17))
  assert.equal(before.sessions.length,2);assert.equal(before.messages.length,3)
  assert.deepEqual(before.settings,oldSettings);assert.ok(before.groupTurn&&before.run)
  if(seedOnly){
    console.log(JSON.stringify({seedOnly:true,baseline:BASE,versions:17,oldMessages:3,oldSessions:2,oldGroupTurns:1,actualAppLaunched:false}))
  }else{
    assert.ok(evidencePath, 'Explicit evidence path required for actual acceptance')
    const evidenceDir=dirname(resolve(evidencePath))
    mkdirSync(evidenceDir,{recursive:true,mode:0o700})
    const executablePath=realpathSync(resolve(target))
    const executableSha256=await sha256(executablePath)
    let installer
    if(windows){
      assert.equal(basename(executablePath).toLowerCase(),'ghostbot.exe','Must be extracted installed GhostBot.exe, not installer')
      assert.ok(installerPath && installerSha256, 'Require exact NSIS path + preinstall digest')
      installer=realpathSync(resolve(installerPath))
      assert.equal(basename(installer),`GhostBot-Windows-${expectedVersion}-x64-Setup.exe`)
      assert.match(installerSha256,/^[0-9a-f]{64}$/)
      assert.equal(await sha256(installer),installerSha256)
    }else{
      assert.equal(basename(executablePath),`GhostBot-v02-development-${expectedVersion}-x86_64.AppImage`)
      assert.ok(!installerPath && !installerSha256)
    }
    const { _electron:electron }=await import('playwright-core')
    const env=appEnvironment()
    async function launch(){
      app=await electron.launch({executablePath,args:[],env,chromiumSandbox:true,timeout:60_000})
      const page=await app.firstWindow();page.setDefaultTimeout(20_000)
      await page.getByRole('textbox',{name:'Message Chief of Staff',exact:true}).waitFor()
      const facts=await app.evaluate(({app:appMain,BrowserWindow})=>{
        const web=BrowserWindow.getAllWindows()[0]?.webContents
        const pref=web?.getLastWebPreferences()
        return {packaged:appMain.isPackaged,version:appMain.getVersion(),userData:appMain.getPath('userData'),disabled:appMain.commandLine.hasSwitch('no-sandbox'),
          sandbox:pref?.sandbox,isolated:pref?.contextIsolation,node:pref?.nodeIntegration,rendererPid:web?.getOSProcessId()}
      })
      assert.equal(facts.packaged,true);assert.equal(facts.version,expectedVersion);assert.equal(facts.disabled,false)
      assert.equal(facts.sandbox,true);assert.equal(facts.isolated,true);assert.equal(facts.node,false)
      const actual=realpathSync(facts.userData),expected=realpathSync(windows?join(ownedProfile,'electron'):join(dbDir,'v02-profile','electron'))
      assert.equal(windows?actual.toLowerCase():actual,windows?expected.toLowerCase():expected)
      if(!windows){
        const status=readFileSync('/proc/'+facts.rendererPid+'/status','utf8')
        assert.match(status,/^Seccomp:\s+2$/m);assert.match(status,/^NoNewPrivs:\s+1$/m)
      }
      const health=await page.evaluate(()=>window.ghostBot.getDaemonHealth())
      assert.equal(health.ok,true);assert.equal(health.runtimeMode,'mock')
      const csp=await page.evaluate(()=>document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')??'')
      assert.match(csp,/default-src 'self'/)
      return page
    }
    let newPair
    async function readPair(page){
      return page.evaluate(async ({sessionId,text})=>{
        const {messages}=await window.ghostBot.listMessages({sessionId,limit:100})
        const index=messages.findIndex(m=>m.role==='user'&&m.text===text)
        if(index<0)return null
        const user=messages[index],assistant=messages.slice(index+1).find(m=>m.role==='assistant'&&m.status==='complete'&&m.text.trim())
        return assistant?{user:{id:user.id,text:user.text,status:user.status},assistant:{id:assistant.id,text:assistant.text,status:assistant.status}}:null
      },{sessionId:activeSession,text:texts.append})
    }
    async function verifyApp(page,appended){
      await page.getByText(texts.activeUser,{exact:true}).waitFor()
      await page.getByText(texts.activeReply,{exact:true}).waitFor()
      assert.deepEqual(await page.evaluate(()=>window.ghostBot.getSettings()),oldSettings)
      assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'light')
      const sessions=await page.evaluate(()=>window.ghostBot.listSessions({agentId:'chief'}))
      assert.equal(sessions.activeSessionId,activeSession)
      const archived=await page.evaluate(()=>window.ghostBot.listSessions({agentId:'chief',archived:true}))
      assert.ok(archived.sessions.some(s=>s.id===archivedSession))
      const group=await page.evaluate(id=>window.ghostBot.listTeamDiscussion({teamId:id}),teamId)
      assert.ok(group.turns.some(t=>t.id===groupTurn&&t.text===texts.group))
      // Prove that migration 18 backfilled the pre-existing local search index.
      const archiveHits=await page.evaluate(()=>window.ghostBot.searchChatMessages({query:'lich su nang cap cu'}))
      assert.ok(archiveHits.results.some(x=>x.messageId==='upgrade-old-archived'&&x.archived===true))
      const groupHits=await page.evaluate(()=>window.ghostBot.searchChatMessages({query:'cuoc hop nang cap cu'}))
      assert.ok(groupHits.results.some(x=>x.messageId===groupTurn&&x.kind==='group'))
      if(appended){
        await page.getByText(texts.append,{exact:true}).waitFor()
        assert.deepEqual(await readPair(page),newPair,'Exact new user and completed assistant pair must survive restart')
      }
    }
    try{
      const page=await launch()
      await verifyApp(page,false)
      const box=page.getByRole('textbox',{name:'Message Chief of Staff',exact:true})
      await box.fill(texts.append);await box.press('Enter')
      const deadline=Date.now()+30_000
      do {
        newPair=await readPair(page)
        if(newPair)break
        if(Date.now()>=deadline)break
        await new Promise(resolve=>setTimeout(resolve,Math.min(100,deadline-Date.now())))
      }while(Date.now()<deadline)
      assert.ok(newPair?.assistant.text.trim(),'Expected completed mock assistant reply')
      await page.getByRole('button',{name:'Send message',exact:true}).waitFor()
      await page.waitForFunction(()=>document.querySelectorAll('.gb-assistant-turn .gb-streaming-cursor').length===0)
      await page.screenshot({path:join(evidenceDir,'upgrade-launch-1.png')})
    }finally{if(app){await app.close();app=undefined}}
    assert.deepEqual(readSnapshot(EXPECTED_VERSIONS),before)
    try{
      const page=await launch();await verifyApp(page,true);await page.screenshot({path:join(evidenceDir,'upgrade-launch-2.png')})
    }finally{if(app){await app.close();app=undefined}}
    assert.deepEqual(readSnapshot(EXPECTED_VERSIONS),before)
    assert.equal(await sha256(executablePath),executableSha256,'Executable changed during acceptance')
    if(windows)assert.equal(await sha256(installer),installerSha256,'Installer changed during acceptance')
    const evidence={ok:true,baseline:BASE,baselineVersion:'0.2.57',appVersion:expectedVersion,executableSha256,
      ...(windows?{installerSha256}:{}),newUserId:newPair.user.id,newAssistantId:newPair.assistant.id,assistantPersisted:true,testedSource:git('rev-parse','HEAD'),
      versions:EXPECTED_VERSIONS,oldMessagesPreserved:3,oldSessionsPreserved:2,oldGroupTurnsPreserved:1,
      settingsPreserved:true,localSearchBackfill:true,nativeMockLaunches:2,chromiumSandbox:true,
      newMockChatPersisted:true,scope:'synthetic baseline database opened by actual packaged new app; not old-installer binary replacement'}
    console.log(JSON.stringify(evidence))
    if(evidencePath)writeFileSync(resolve(evidencePath),JSON.stringify(evidence,null,2)+'\n')
  }
}finally{
  try{if(app)await app.close()}finally{
    try{
      if(ownedProfile&&existsSync(ownedProfile)){
        assert.ok(!lstatSync(ownedProfile).isSymbolicLink())
        assert.equal(realpathSync.native(ownedProfile).toLowerCase(),ownedProfile.toLowerCase())
        const marker=join(ownedProfile,'.upgrade-fixture-owned')
        assert.ok(lstatSync(marker).isFile()&&!lstatSync(marker).isSymbolicLink())
        assert.equal(readFileSync(marker,'utf8'),markerToken)
        rmSync(ownedProfile,{recursive:true,force:true,maxRetries:5})
      }
    }finally{rmSync(root,{recursive:true,force:true,maxRetries:5})}
  }
}
