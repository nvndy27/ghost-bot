import assert from 'node:assert/strict'
import test from 'node:test'
import { planSharedRules } from '../apps/daemon/src/projects/shared-rules.ts'
const start='<!-- ghost-bot rules: start -->', end='<!-- ghost-bot rules: end -->'
test('shared rules replace only managed bytes preserving BOM, LF/CRLF and trailing bytes',()=>{
  const a='\uFEFF# My rules\r\n'+start+'\r\nold\r\n'+end+'\r\nCustom\n'
  const c='Another\n'+start+'\nold\n'+end+'\nKeep me'
  const plan=planSharedRules(a,c,'Viết thử\nNext')
  assert.equal(plan[0]?.after,'\uFEFF# My rules\r\n'+start+'\r\nViết thử\r\nNext\r\n'+end+'\r\nCustom\n')
  assert.equal(plan[1]?.after,'Another\n'+start+'\nViết thử\nNext\n'+end+'\nKeep me')
})
test('reference to canonical AGENTS is already matched; absent file gets explicit new block',()=>{
  const c='# Context\nRead `AGENTS.md` in full; it is the canonical project rulebook.\n'
  const plan=planSharedRules(null,c,'Test')
  assert.equal(plan[0]?.after,start+'\nTest\n'+end+'\n')
  assert.equal(plan[1]?.after,c)
  assert.notEqual(planSharedRules('','Read AGENTS.md.\nAlways use Java.','Test')[1]?.after,'Read AGENTS.md.\nAlways use Java.')
})
test('reject malformed duplicate or injected markers',()=>{
  for(const broken of [start, end, start+'\n'+start+'\n'+end, end+'\n'+start])assert.throws(()=>planSharedRules(broken,'','Test'))
  assert.throws(()=>planSharedRules('','',start))
})
test('registered project preview rejects stale, repeated, multi-file and symlink writes; single pointer write preserves bytes',async(t)=>{
  const {mkdtemp,mkdir,writeFile,readFile,symlink,unlink,rm}=await import('node:fs/promises')
  const {join}=await import('node:path')
  const {tmpdir}=await import('node:os')
  const {openGhostBotDatabase}=await import('../apps/daemon/src/db/client.ts')
  const {ProjectRegistry}=await import('../apps/daemon/src/projects/registry.ts')
  const root=await mkdtemp(join(tmpdir(),'ghost-shared-rules-'))
  const db=await openGhostBotDatabase(join(root,'data')),registry=new ProjectRegistry(db)
  t.after(async()=>{registry.stop();db.close();await rm(root,{recursive:true,force:true})})
  const project=join(root,'project');await mkdir(project)
  const {projectId}=await registry.register(project)
  const agents=join(project,'AGENTS.md'),claude=join(project,'CLAUDE.md')
  const original='\uFEFF# Original\r\n',pointer='Read AGENTS.md in full.\n'
  await writeFile(agents,original);await writeFile(claude,'Unrelated\n')
  const multi=await registry.previewSharedRules(projectId,'New')
  assert.equal(multi.canWrite,false)
  await assert.rejects(registry.writeSharedRules(multi.id),/Nothing was written/)
  assert.equal(await readFile(agents,'utf8'),original);assert.equal(await readFile(claude,'utf8'),'Unrelated\n')
  await writeFile(claude,pointer)
  const stale=await registry.previewSharedRules(projectId,'New')
  await writeFile(claude,pointer+'External edit\n')
  await assert.rejects(registry.writeSharedRules(stale.id),/Preview the new diff/)
  assert.equal(await readFile(agents,'utf8'),original)
  await writeFile(claude,pointer)
  const good=await registry.previewSharedRules(projectId,'Viết thử')
  assert.equal(good.canWrite,true);assert.equal(await registry.writeSharedRules(good.id),'saved')
  assert.equal(await readFile(agents,'utf8'),original+start+'\r\nViết thử\r\n'+end+'\r\n')
  assert.equal(await readFile(claude,'utf8'),pointer)
  await assert.rejects(async()=>registry.writeSharedRules(good.id))
  await unlink(claude);await symlink(agents,claude);await assert.rejects(registry.previewSharedRules(projectId,'New'))
})
