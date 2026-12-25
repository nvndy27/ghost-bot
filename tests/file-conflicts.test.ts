import assert from 'node:assert/strict'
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
  ledger.finish(b.runId); assert.equal(ledger.inspect([main]).conflicts.length, 0)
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
