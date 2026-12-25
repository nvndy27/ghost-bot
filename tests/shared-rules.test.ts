import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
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
test('the repository’s exact canonical referral wrapper counts as synced, but added divergent prose does not',()=>{
  const wrapper=readFileSync(new URL('../CLAUDE.md',import.meta.url),'utf8')
  for(const value of [wrapper,'\uFEFF'+wrapper.replace(/\r?\n/g,'\r\n')]){
    const plan=planSharedRules('# Agent-owned notes',value,'New shared policy')
    assert.equal(plan[1]?.after,value)
    assert.notEqual(plan[0]?.after,'# Agent-owned notes')
    const divergent=value+'\nUse a different permission policy.\n'
    assert.notEqual(planSharedRules('',divergent,'New shared policy')[1]?.after,divergent)
  }
})
test('two different unmanaged bodies retain every external byte in both previewed files',()=>{
  const a='\uFEFF# Human-owned A\r\n'+start+'\r\nold A\r\n'+end+'\r\nUnmanaged A\n'
  const c='# Human-owned C\n'+start+'\nold C\n'+end+'\nUnmanaged C'
  const plan=planSharedRules(a,c,'New')
  assert.equal(plan[0]?.after,a.replace('old A\r\n','New\r\n'))
  assert.equal(plan[1]?.after,c.replace('old C\n','New\n'))
  assert.equal(plan[0]?.before,a);assert.equal(plan[1]?.before,c)
})
test('reject malformed duplicate or injected markers',()=>{
  for(const broken of [start, end, start+'\n'+start+'\n'+end, end+'\n'+start])assert.throws(()=>planSharedRules(broken,'','Test'))
  assert.throws(()=>planSharedRules('','',start))
  assert.throws(()=>planSharedRules('','','\ud800'))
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
  const targetStale=await registry.previewSharedRules(projectId,'Viết thử')
  await writeFile(agents,original+'External A edit\n')
  await assert.rejects(registry.writeSharedRules(targetStale.id),/Preview the new diff/)
  assert.equal(await readFile(agents,'utf8'),original+'External A edit\n')
  assert.equal(await readFile(claude,'utf8'),pointer)
  await writeFile(agents,original)
  const cancelled=await registry.previewSharedRules(projectId,'Viết thử');registry.cancelSharedRules(cancelled.id)
  await assert.rejects(async()=>registry.writeSharedRules(cancelled.id))
  assert.equal(await readFile(agents,'utf8'),original)
  const good=await registry.previewSharedRules(projectId,'Viết thử')
  assert.equal(good.canWrite,true);assert.equal(await registry.writeSharedRules(good.id),'saved')
  assert.equal(await readFile(agents,'utf8'),original+start+'\r\nViết thử\r\n'+end+'\r\n')
  assert.equal(await readFile(claude,'utf8'),pointer)
  await assert.rejects(async()=>registry.writeSharedRules(good.id))
  await unlink(claude);await symlink(agents,claude);await assert.rejects(registry.previewSharedRules(projectId,'New'))
})

test('post-publication counterpart drift is reported uncertain and neither file is overwritten or retried',async(t)=>{
  const {mkdtemp,mkdir,writeFile,readFile,rm}=await import('node:fs/promises')
  const {join}=await import('node:path')
  const {tmpdir}=await import('node:os')
  const {openGhostBotDatabase}=await import('../apps/daemon/src/db/client.ts')
  const {ProjectRegistry}=await import('../apps/daemon/src/projects/registry.ts')
  const root=await mkdtemp(join(tmpdir(),'ghost-rules-drift-')),project=join(root,'project')
  await mkdir(project)
  const agents=join(project,'AGENTS.md'),claude=join(project,'CLAUDE.md')
  const original='# Human A\r\n',pointer='Read AGENTS.md.\n',external='External change after publication\n'
  await writeFile(agents,original);await writeFile(claude,pointer)
  const db=await openGhostBotDatabase(join(root,'data'))
  const registry=new ProjectRegistry(db,undefined,undefined,{afterWrite:()=>writeFile(claude,external)})
  t.after(async()=>{registry.stop();db.close();await rm(root,{recursive:true,force:true})})
  const {projectId}=await registry.register(project)
  const preview=await registry.previewSharedRules(projectId,'Shared content')
  await assert.rejects(registry.writeSharedRules(preview.id),/Write outcome uncertain/)
  assert.equal(await readFile(agents,'utf8'),preview.files[0]!.after)
  assert.equal(await readFile(claude,'utf8'),external)
  await assert.rejects(async()=>registry.writeSharedRules(preview.id))
  const fresh=await registry.previewSharedRules(projectId,'Shared content')
  assert.equal(fresh.files[0]!.before,preview.files[0]!.after)
  assert.equal(fresh.files[1]!.before,external)
})
