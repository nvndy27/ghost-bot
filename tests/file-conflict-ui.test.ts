import assert from 'node:assert/strict'
import { test } from 'node:test'
import { publicConflictView, keepBothKey, verifiedStop } from '../packages/shared-types/file-conflict-view.ts'
import { FileConflictResult } from '../packages/shared-types/project-registry.ts'

const p = '44444444-4444-4444-8444-444444444444', repo = 'a'.repeat(64)
const a = { projectId: p, worktreeId: repo, botId: 'alpha', sessionId: 'chat-a', runId: 'run-a' }
const b = { ...a, worktreeId: 'b'.repeat(64), botId: 'beta', sessionId: 'chat-b', runId: 'run-b' }
const f = { id: JSON.stringify([repo, 'src/a.ts']), repositoryId: repo, path: 'src/a.ts', differentWorktrees: true, writers: [a,b] }
const snap = { conflicts: [f], inUse: [f], unattributed: [], incomplete: false }

test('only the precise participating chat receives a card; group projection strips identities; keep-both resets for new runs', () => {
  assert.ok(FileConflictResult.safeParse(snap).success)
  for (const actor of [a,b]) assert.equal(publicConflictView(snap, { kind:'chat', botId:actor.botId, sessionId:actor.sessionId }).conflicts.length, 1)
  assert.deepEqual(publicConflictView(snap, { kind:'chat', botId:a.botId, sessionId:'other' }).conflicts, [])
  const group = publicConflictView(snap, {kind:'group',teamId:'g',teamRunId:'parent'})
  assert.equal(group.conflicts.length, 0); assert.equal(group.unattributed.length, 2)
  assert.equal(JSON.stringify(group).includes('run-a'), false); assert.equal(JSON.stringify(group).includes('chat-b'), false)
  assert.equal(keepBothKey(f), keepBothKey({...f, writers:[b,a]}))
  assert.notEqual(keepBothKey(f), keepBothKey({...f,writers:[a,{...b, runId:'next'}]}))
})

test('a fresh exact conflict and run identity are required before calling cancel; never select by bot name or stop both', async () => {
  const calls: string[] = []
  const inspect = async () => snap
  const run = async (id: string) => ({id, agentId:b.botId, sessionId:b.sessionId,status:'running'})
  await verifiedStop(f,b,inspect,run, async id=>{calls.push(id)})
  assert.deepEqual(calls,['run-b'])
  for (const stale of [async ()=>({...snap,conflicts:[]}), async ()=>({...snap,conflicts:[{...f,writers:[a,{...b,runId:'new'}]}]})]) {
    await assert.rejects(verifiedStop(f,b,stale,run, async id=>{calls.push(id)}))
  }
  await assert.rejects(verifiedStop(f,b,inspect,async id=>({...await run(id),agentId:'other'}),async id=>{calls.push(id)}))
  assert.deepEqual(calls,['run-b'])
})
