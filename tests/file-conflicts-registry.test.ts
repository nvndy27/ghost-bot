import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { fileConflicts } from '../apps/daemon/src/projects/file-conflicts.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'

test('registered linked checkouts: actual Git status confirms both writers and clears after a restore', async t => {
  if (process.platform !== 'linux') return t.skip('Linux Git fixture')
  const tmp = await mkdtemp(join(tmpdir(), 'ghost-conflict-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const main = join(tmp, 'main'); const link = join(tmp, 'linked')
  const db = await openGhostBotDatabase(join(tmp, 'data'))
  const registry = new ProjectRegistry(db); const ledger = fileConflicts(db)
  t.after(() => { registry.stop(); db.close() })
  const git = (path: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', path, ...args], {
    env: { HOME: tmp, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'test@example.invalid' },
  })
  await mkdir(main); git(main, 'init', '-q', '-b', 'main')
  await writeFile(join(main, 'file.txt'), 'baseline'); git(main, 'add', 'file.txt'); git(main, 'commit', '-qm', 'baseline')
  git(main, 'worktree', 'add', '-qb', 'linked', link)
  const a = await registry.register(main); const b = await registry.register(link)
  const inventory = await registry.inventory(a.projectId)
  assert.ok(inventory.kind === 'git')
  const target = { projectId: a.projectId, worktreeId: inventory.worktreeId }
  for (const [botId, path] of [['a',main], ['b',link]] as const) {
    const workspace = await registry.writerScope(path, new AbortController().signal); assert.ok(workspace)
    await writeFile(join(path, 'file.txt'), botId)
    ledger.record({ botId, sessionId: 'session-' + botId, runId: 'run-' + botId, workspace }, ['file.txt'])
  }
  await writeFile(join(main, 'shell-only.txt'), 'unknown writer')
  await writeFile(join(main, '.env'), 'fixture=excluded')
  const ready = await registry.inspectFileConflicts(target)
  assert.equal(ready.incomplete, false); assert.equal(ready.conflicts.length, 1)
  assert.equal(ready.conflicts[0]?.differentWorktrees, true)
  assert.deepEqual(ready.conflicts[0]?.writers.map(w => w.projectId), [a.projectId,b.projectId])
  assert.deepEqual(ready.unattributed.map(x => x.path), ['shell-only.txt'])
  const linked = inventory.worktrees.find(x => x.projectId === b.projectId)!
  assert.deepEqual(ready, await registry.inspectFileConflicts({ projectId: b.projectId, worktreeId: linked.worktreeId }))
  await assert.rejects(registry.inspectFileConflicts({ projectId: b.projectId, worktreeId: target.worktreeId }))
  // Substituting a symlink is neither evidence of a new writer nor of clean contents.
  await rename(join(link, 'file.txt'), join(tmp, 'held-content'))
  await symlink(join(tmp, 'held-content'), join(link, 'file.txt'))
  const partial = await registry.inspectFileConflicts(target)
  assert.equal(partial.incomplete, true)
  assert.deepEqual(partial.conflicts, [])
  await rm(join(link, 'file.txt')); await rename(join(tmp, 'held-content'), join(link, 'file.txt'))
  assert.equal((await registry.inspectFileConflicts(target)).conflicts.length, 1)
  git(link, 'restore', 'file.txt')
  assert.deepEqual((await registry.inspectFileConflicts(target)).conflicts, [])
  await writeFile(join(link, 'file.txt'), 'new shell edit')
  assert.deepEqual((await registry.inspectFileConflicts(target)).conflicts, [])
})

test('a registry replacement or .git replacement changes the writer scope without changing its directory', async t => {
  if (process.platform !== 'linux') return t.skip('Linux Git fixture')
  const tmp = await mkdtemp(join(tmpdir(), 'ghost-conflict-scope-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const path = join(tmp, 'checkout'); await mkdir(path)
  const db = await openGhostBotDatabase(join(tmp, 'data')); const registry = new ProjectRegistry(db)
  t.after(() => { registry.stop(); db.close() })
  const init = () => execFileSync('/usr/bin/git', ['-C', path, 'init', '-qb', 'main'], {
    env: { HOME: tmp, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  })
  init()
  const signal = new AbortController().signal
  assert.equal(await registry.writerScope(path, signal), null)
  const a = await registry.register(path); const before = await registry.writerScope(path, signal)
  assert.ok(before)
  await rename(join(path, '.git'), join(tmp, 'old-metadata')); init()
  const after = await registry.writerScope(path, signal)
  assert.ok(after); assert.notEqual(before, after)
  registry.remove(a.projectId); assert.equal(await registry.writerScope(path, signal), null)
  await registry.register(path); assert.notEqual(await registry.writerScope(path, signal), after)
})
