import assert from 'node:assert/strict'
import pathApi from 'node:path'
import { test } from 'node:test'
import { FileConflictLedger } from '../apps/daemon/src/projects/file-conflicts.ts'
import { completedFileWrites } from '../packages/runtime-adapters/codex/file-writes.ts'

const actor = (id: string, workspace: string) => ({ botId: id, runId: 'run-' + id, sessionId: 'chat-' + id, workspace })
const tree = (id: string, dirty: string[], repositoryId = 'repo') => ({ projectId: 'project-' + id, worktreeId: id, repositoryId, workspace: '/projects/' + id, dirty })
const apply = (path: string) => ({ type: 'fileChange', status: 'completed', changes: [{ path, kind: { type: 'update' }, diff: 'not returned' }] })

test('only completed structured file writes in the checkout are writer evidence', () => {
  for (const item of [{ ...apply('a'), type: 'commandExecution' }, { ...apply('a'), status: 'failed' },
    { ...apply('a'), error: { message: 'error' } }, apply('../a'), apply('/elsewhere/a'), apply('.git/config'), apply('a\nb')]) {
    assert.deepEqual(completedFileWrites(item, '/projects/main'), [])
  }
  assert.deepEqual(completedFileWrites(apply('/projects/main/src/app.ts'), '/projects/main'), ['src/app.ts'])
  assert.deepEqual(completedFileWrites(apply('src/app.ts'), '/projects/main'), ['src/app.ts'])
})

test('two writers get one stable, symmetric conflict, cleared on finish or clean; never infer from reads', () => {
  const ledger = new FileConflictLedger()
  const main = tree('main', ['src/app.ts']); const a = actor('a', main.workspace); const b = actor('b', main.workspace)
  ledger.record(a, ['src/app.ts'])
  assert.equal(ledger.inspect([main]).conflicts.length, 0)
  ledger.record(b, ['src/app.ts', 'src/app.ts'])
  const result = ledger.inspect([main]); assert.deepEqual(result, ledger.inspect([main]))
  assert.equal(result.conflicts.length, 1); assert.equal(result.conflicts[0]?.differentWorktrees, false)
  assert.deepEqual(result.conflicts[0]?.writers.map(x => [x.botId, x.sessionId, x.runId]), [['a','chat-a','run-a'],['b','chat-b','run-b']])
  ledger.finish(b.runId, false, 1000)
  assert.deepEqual(ledger.inspect([main], undefined, 60_000).conflicts[0]?.writers.map(x => [x.botId, x.finished]), [['a',undefined],['b',true]], 'still said for a minute')
  assert.equal(ledger.inspect([main], undefined, 62_000).conflicts.length, 0)
  ledger.record(b, ['src/app.ts']); assert.equal(ledger.inspect([{ ...main, dirty: [] }]).conflicts.length, 0)
  assert.equal(ledger.inspect([main]).conflicts.length, 0, 'a later unrelated edit must not revive cleared claims')
})

test('separate linked worktrees compare repository-relative names, never mix copies or attribute unknown changes', () => {
  const ledger = new FileConflictLedger(); const main = tree('main', ['a', 'only-main']); const topic = tree('topic', ['a']); const other = tree('copy', ['a'], 'different-repo')
  ledger.record(actor('a', main.workspace), ['a']); ledger.record(actor('b', topic.workspace), ['a']); ledger.record(actor('c', other.workspace), ['a'])
  const { conflicts, unattributed } = ledger.inspect([main, topic, other]); assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0]?.differentWorktrees, true); assert.deepEqual(conflicts[0]?.writers.map(x => x.botId), ['a','b'])
  assert.deepEqual(unattributed, [{ projectId: main.projectId, worktreeId: 'main', path: 'only-main', kind: 'unattributed' }])
  ledger.record({ ...actor('a', main.workspace), runId: 'run-a2' }, ['only-main'])
  assert.equal(ledger.inspect([main]).conflicts.length, 0)
})

test('inspecting a clean snapshot cannot discard later writes that arrived during inspection', () => {
  const ledger = new FileConflictLedger(); const main = tree('main', ['a'])
  const watermark = ledger.watermark()
  ledger.record(actor('a', main.workspace), ['a']); ledger.record(actor('b', main.workspace), ['a'])
  ledger.inspect([{ ...main, dirty: [] }], watermark)
  assert.equal(ledger.inspect([main]).conflicts.length, 1)
})

test('a writer that saves again during inspection stays in the conflict, and only a clean read clears it', () => {
  const ledger = new FileConflictLedger(); const main = tree('main', ['a'])
  ledger.record(actor('a', main.workspace), ['a']); ledger.record(actor('b', main.workspace), ['a'])
  const watermark = ledger.watermark()
  ledger.record(actor('b', main.workspace), ['a'])
  assert.deepEqual(ledger.inspect([main], watermark).conflicts[0]?.writers.map(w => w.botId), ['a', 'b'])
  // Clean before the second save: nobody is reported now, but that save still counts at the next read.
  ledger.inspect([{ ...main, dirty: [] }], watermark)
  assert.deepEqual(ledger.inspect([main]).inUse[0]?.writers.map(w => w.botId), ['b'])
})

test('non-native Windows drive, parent traversal, alternate streams, private metadata, and ambiguous rename destinations are not evidence', () => {
  const read = (name: string) => completedFileWrites(apply(name), 'C:\\project', pathApi.win32)
  assert.deepEqual(read('c:\\PROJECT\\src\\App.ts'), ['src/App.ts'])
  for (const name of ['D:\\project\\App.ts', '..\\outside.ts', 'C:relative', 'readme:stream', '.GIT/config', '\\\\server\\alias']) {
    assert.deepEqual(read(name), [])
  }
  assert.deepEqual(completedFileWrites({ ...apply('old'), changes: [
    { path: 'removed.ts', kind: { type: 'delete' } }, { path: 'old.ts', kind: { type: 'update', move_path: '../unknown' } },
    { path: 'bad.ts', kind: {} }, null,
  ] }, '/project'), ['removed.ts', 'old.ts'])
})

test('separate runs by one bot are not a collision; no stale data on restart or identity replacement', () => {
  const ledger = new FileConflictLedger(); const main = tree('main', ['a.ts'])
  ledger.record(actor('a', main.workspace), ['a.ts', '.env', '.GIT/config'])
  ledger.record({ ...actor('a', main.workspace), runId: 'run-a2' }, ['a.ts'])
  assert.equal(ledger.inspect([main]).conflicts.length, 0)
  ledger.record(actor('b', main.workspace), ['a.ts'])
  assert.equal(ledger.inspect([{ ...main, workspace: 'replacement' }]).conflicts.length, 0)
  assert.equal(new FileConflictLedger().inspect([main]).conflicts.length, 0)
})

test('a path omitted by safe inspection is unknown, not clean', () => {
  const ledger = new FileConflictLedger(); const main = tree('main', ['nested/file'])
  ledger.record(actor('a', main.workspace), ['nested/file']); ledger.record(actor('b', main.workspace), ['nested/file'])
  const partial = ledger.inspect([{ ...main, dirty: [], omitted: (path: string) => path.startsWith('nested/') }])
  assert.equal(partial.incomplete, true); assert.equal(partial.conflicts.length, 0)
  assert.equal(ledger.inspect([main]).conflicts.length, 1)
})

test('scope resolver is daemon-local and advisory; stopping an old registry cannot retire its replacement', async () => {
  const ledger = new FileConflictLedger(); const signal = new AbortController().signal
  const old = ledger.bindScopeReader(async () => 'one')
  const next = ledger.bindScopeReader(async () => 'two')
  old(); assert.equal(await ledger.resolveScope('path', signal), 'two')
  next(); assert.equal(await ledger.resolveScope('path', signal), null)
  ledger.bindScopeReader(() => { throw new Error('busy') })
  assert.equal(await ledger.resolveScope('path', signal), null)
})

test('snapshot disagreement means incomplete even with no named writer; never reveal ignored-only names', async () => {
  const { reconcileConflictPaths } = await import('../apps/daemon/src/projects/conflict-status.ts')
  const result = reconcileConflictPaths(new Set(['stable', 'vanished', 'held/nested']), new Set(['stable', 'local-ignore-only', 'held/nested']), new Set(['held']))
  assert.deepEqual(result.dirty, ['stable']); assert.equal(result.incomplete, true)
  for (const path of ['vanished', 'local-ignore-only', 'held/nested']) assert.equal(result.omitted(path), true)
  assert.equal(result.omitted('clean'), false)
  assert.equal(reconcileConflictPaths(new Set(['stable']), new Set(['stable']), new Set()).incomplete, false)
})

test('transient typed inspection contention retries writer identity, but abort, denial and replaced registry remain unknown', async () => {
  const { DaemonError } = await import('../apps/daemon/src/errors.ts')
  const ledger = new FileConflictLedger()
  let attempts = 0
  ledger.bindScopeReader(async () => {
    if (++attempts <= 2) throw new DaemonError('PROJECT_BUSY', 'Project inspection is busy.', { statusCode: 429 })
    return 'verified-scope'
  })
  assert.equal(await ledger.resolveScope('/registered', new AbortController().signal), 'verified-scope')
  assert.equal(attempts, 3)

  attempts = 0
  ledger.bindScopeReader(async () => {
    attempts++
    throw new DaemonError('PROJECT_AUTHORIZATION_DENIED', 'Stale identity.', { statusCode: 403 })
  })
  assert.equal(await ledger.resolveScope('/registered', new AbortController().signal), null)
  assert.equal(attempts, 1)

  const aborted = new AbortController()
  attempts = 0
  ledger.bindScopeReader(async () => {
    attempts++
    aborted.abort()
    throw new DaemonError('PROJECT_BUSY', 'Project inspection is busy.', { statusCode: 429 })
  })
  assert.equal(await ledger.resolveScope('/registered', aborted.signal), null)
  assert.equal(attempts, 1)

  let finishOld!: (scope: string) => void
  ledger.bindScopeReader(() => new Promise<string>(resolve => { finishOld = resolve }))
  const oldRead = ledger.resolveScope('/registered', new AbortController().signal)
  ledger.bindScopeReader(async () => 'replacement')
  finishOld('retired')
  assert.equal(await oldRead, null)
  assert.equal(await ledger.resolveScope('/registered', new AbortController().signal), 'replacement')
})

test('a finished bot counts only beside one that wrote the file while it worked', () => {
  const ledger = new FileConflictLedger(); const main = tree('main', ['a']); const a = actor('a', main.workspace); const b = actor('b', main.workspace)
  ledger.record(a, ['a']); ledger.finish(a.runId, false, 0)
  assert.deepEqual(ledger.inspect([main], undefined, 1).inUse, [], 'nobody works on it any more')
  assert.equal(ledger.inspect([main], undefined, 1).unattributed.length, 1)
  ledger.record(b, ['a'])
  assert.equal(ledger.inspect([main], undefined, 2).conflicts.length, 0, 'work taken over is no conflict')
  // Both at once, both done: nothing left to stop or warn about.
  const c = actor('c', main.workspace); ledger.record(c, ['a']); ledger.finish(b.runId, false, 3)
  assert.deepEqual(ledger.inspect([main], undefined, 4).conflicts[0]?.writers.map(x => x.botId), ['b', 'c'])
  ledger.finish(c.runId, false, 5); assert.equal(ledger.inspect([main], undefined, 6).conflicts.length, 0)
  const e = actor('e', main.workspace); const f = actor('f', main.workspace); ledger.record(e, ['a']); ledger.record(f, ['a']); ledger.finish(e.runId, true, 6)
  assert.equal(ledger.inspect([main], undefined, 6).conflicts.length, 0, 'stopped by the person: settled'); ledger.finish(f.runId, true, 6)
  // The same bot again in a new run is named once.
  ledger.record({ ...b, runId: 'run-b2' }, ['a']); ledger.record(actor('d', main.workspace), ['a'])
  assert.deepEqual(ledger.inspect([main], undefined, 7).conflicts[0]?.writers.map(x => x.botId).sort(), ['b', 'd'])
})
