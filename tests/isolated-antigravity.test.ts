import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {AntigravityAcpAdapter} from '../packages/runtime-adapters/antigravity/antigravity-acp.ts'
import {accountHome,writeAccounts,readAccounts} from '../packages/shared-types/accounts.ts'

test('isolated Antigravity mock transport proves selected account, separate ACP session, no tools, one prompt and confirmed cleanup',{skip:process.platform!=='linux'},async()=>{
  const root=await mkdtemp(join(tmpdir(),'ghost-isolated-agy-')),command=join(root,'agy-fixture'),log=join(root,'prompts.jsonl')
  const previous=process.env.GHOST_BOT_ACCOUNTS_DIR
  process.env.GHOST_BOT_ACCOUNTS_DIR=root
  const id='1234abce',home=accountHome(root,'antigravity',id)
  await mkdir(join(home,'.gemini','antigravity-cli'),{recursive:true})
  // This is fake fixture text, never an actual credential or provider account.
  const token=join(home,'.gemini','antigravity-cli','antigravity-oauth-token-unified')
  await writeFile(token,'fixture@example.invalid')
  const accounts=readAccounts(root);accounts.antigravity={active:id,added:[{id,label:'Fixture'}]};writeAccounts(root,accounts)
  await writeFile(command,`#!${process.execPath}
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),rl=require('node:readline')
const argv=process.argv.slice(2),isolated=argv.includes('--no-server'),home=process.env.HOME
const readIdentity=(folder)=>fs.readFileSync(path.join(folder,'antigravity-cli','antigravity-oauth-token-unified'),'utf8')
if(argv[0]==='--version'){console.log('1.6.1');process.exit(0)}
if(argv.includes('login')){assert.ok(isolated);assert.equal(process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE,'true');console.log('Signed in as '+readIdentity(path.join(home,'.gemini')));process.exit(0)}
const profile=argv[argv.indexOf('--gemini-dir')+1],settings=JSON.parse(fs.readFileSync(path.join(profile,'antigravity-cli','settings.json')))
assert.equal(settings.useG1Credits,false)
if(isolated){assert.equal(settings.sharedServer,'off');assert.equal(settings.historySize,0);assert.equal(settings.allowNonWorkspaceAccess,false);assert.equal(settings.toolPermission,'strict');assert.ok(settings.permissions.deny.includes('read_file(*)'));assert.ok(settings.permissions.deny.includes('write_file(*)'));assert.ok(settings.permissions.deny.includes('command(*)'));assert.ok(settings.permissions.deny.includes('mcp(*)'));assert.equal(readIdentity(profile),'fixture@example.invalid');assert.equal(process.env.GEMINI_API_KEY,undefined)}
let mode='default',effort='medium'
const session='fixture-'+process.pid
const opts=()=>[{id:'model',currentValue:'fixture-model',options:[{value:'fixture-model'}]},{id:'mode',currentValue:mode},{id:'thought_level',currentValue:effort,options:[{value:'low'},{value:'medium'}]}]
const send=x=>console.log(JSON.stringify({jsonrpc:'2.0',...x}))
rl.createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line),p=m.params,reply=result=>send({id:m.id,result})
 if(m.method==='initialize'){assert.deepEqual(p.clientCapabilities,{fs:{readTextFile:false,writeTextFile:false},terminal:false});reply({protocolVersion:1,authMethods:[{id:'oauth-personal'}]})}
 else if(m.method==='session/new'){assert.deepEqual(p.mcpServers,[]);assert.ok(p.cwd.endsWith('empty-workspace'));reply({sessionId:session,_meta:{antigravity:{tier:{id:'g1-pro-tier'}}},configOptions:opts()})}
 else if(m.method==='session/set_config_option'){if(p.configId==='mode')mode=p.value;if(p.configId==='thought_level')effort=p.value;reply({configOptions:opts()})}
 else if(m.method==='session/prompt'){
  assert.ok(isolated);assert.equal(mode,'plan');assert.equal(effort,'medium');assert.equal(p.prompt.length,1);assert.equal(p.prompt[0].type,'text')
  fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({session,text:p.prompt[0].text})+'\\n')
  if(p.prompt[0].text==='tool'){send({id:'tool-request',method:'session/request_permission',params:{sessionId:session}});return}
  send({method:'session/update',params:{sessionId:session,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'{"answer":"ok"}'}}}})
  reply({stopReason:'end_turn'})
 }
})
`,{mode:0o700})
  const adapter=new AntigravityAcpAdapter(command,true,home)
  const sent=async()=>JSON.parse('['+(await readFile(log,'utf8').catch(()=>'' )).trim().split('\n').filter(Boolean).join(',')+']') as Array<{session:string;text:string}>
  try{
    assert.equal((await adapter.connect()).ready,true)
    const binding=await adapter.prepareIsolatedText('fixture-model','medium')
    assert.equal((await sent()).length,0,'metadata does not send a prompt')
    assert.equal(binding.accountFingerprint.includes('@'),false)
    const controller=new AbortController()
    await assert.rejects(adapter.runIsolatedText({...binding,accountFingerprint:'forged'},'never',controller.signal,()=>{}))
    await assert.rejects(adapter.runIsolatedText(binding,'never',controller.signal,()=>{throw Error('stale native consent')}))
    assert.equal((await sent()).length,0)
    assert.equal(await adapter.runIsolatedText(binding,'Read these bounded code facts',controller.signal,()=>{}),'{"answer":"ok"}')
    assert.equal(await adapter.runIsolatedText(binding,'Independently answer',controller.signal,()=>{}),'{"answer":"ok"}')
    assert.equal((await sent()).length,2)
    assert.notEqual((await sent())[0]!.session,(await sent())[1]!.session)
    assert.deepEqual((await sent()).map(x=>x.text),['Read these bounded code facts','Independently answer'])
    await assert.rejects(adapter.runIsolatedText(binding,'tool',controller.signal,()=>{}),/stopped/i)
    assert.equal((await sent()).length,3)
    await writeFile(token,'other@example.invalid')
    await assert.rejects(adapter.runIsolatedText(binding,'never',controller.signal,()=>{}))
    assert.equal((await sent()).length,3)
  }finally{
    await adapter.disconnect();if(previous===undefined)delete process.env.GHOST_BOT_ACCOUNTS_DIR;else process.env.GHOST_BOT_ACCOUNTS_DIR=previous
    await rm(root,{recursive:true,force:true})
  }
})

test('isolated RPC never calls leader-only exit confirmed while a same-group fixture child remains',{skip:process.platform!=='linux'},async()=>{
  const {JsonRpcStdioClient}=await import('../packages/runtime-adapters/json-rpc-client.ts')
  const root=await mkdtemp(join(tmpdir(),'ghost-isolated-group-')),command=join(root,'rpc-fixture')
  await writeFile(command,`#!${process.execPath}
const {spawn}=require('node:child_process'),rl=require('node:readline')
const input=rl.createInterface({input:process.stdin})
input.on('line',line=>{
 const message=JSON.parse(line)
 const child=spawn(process.execPath,['-e','setTimeout(()=>{},1500)'],{stdio:'ignore'})
 child.unref()
 console.log(JSON.stringify({jsonrpc:'2.0',id:message.id,result:{ready:true}}))
})
`,{mode:0o700})
  const rpc=new JsonRpcStdioClient({command,cwd:root,env:{PATH:'/usr/bin:/bin'},isolatedProcessGroup:true,shutdownGraceMs:500})
  try{
    rpc.start()
    assert.deepEqual(await rpc.request('ready'),{ready:true})
    await assert.rejects(rpc.close(),/group remains|could not be verified/i)
  }finally{
    // The fixture child exits on its own; do not signal a potentially reused group.
    await new Promise(resolve=>setTimeout(resolve,1600))
    await rm(root,{recursive:true,force:true})
  }
})
