import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readlink, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'

const measure = async (work) => {
  const start = performance.now()
  const result = await work()
  return { result, ms: performance.now() - start }
}
const median = (data) => {
  const ordered = data.toSorted((a, b) => a - b)
  return ordered[Math.floor(ordered.length / 2)]
}
const descriptors = async () => {
  const targets = await Promise.all((await readdir('/proc/self/fd')).map((fd) =>
    readlink('/proc/self/fd/' + fd).catch(() => null)))
  return targets.filter(Boolean)
}
const git = (cwd, ...args) => execFileSync('/usr/bin/git', args, {
  cwd, stdio: ['ignore', 'ignore', 'pipe'],
  env: {
    HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', PATH: '/usr/bin:/bin',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  },
})

const output = []
for (const size of [1, 10, 50]) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v22-perf-'))
  let db
  let registry
  try {
    const data = join(root, 'data')
    const paths = Array.from({ length: size }, (_, n) => join(root, 'project-' + n))
    await Promise.all(paths.map((path) => mkdir(path)))
    git(paths[0], 'init', '-q', '-b', 'main', '--object-format=sha1')
    await writeFile(join(paths[0], 'tracked'), 'fixture\n')
    git(paths[0], 'add', 'tracked')
    git(paths[0], 'commit', '-qm', 'fixture')
    git(paths[0], 'worktree', 'add', '-qd', join(root, 'sibling'), 'HEAD')
    const startup = await measure(() => openGhostBotDatabase(data))
    db = startup.result
    registry = new ProjectRegistry(db)
    const before = await descriptors()
    const registrations = []
    const duplicates = []
    let projectId
    for (const path of paths) {
      const registration = await measure(() => registry.register(path))
      projectId ??= registration.result.projectId
      registrations.push(registration.ms)
      const duplicate = await measure(() => registry.register(path))
      assert.equal(duplicate.result.duplicate, true)
      duplicates.push(duplicate.ms)
    }
    const list = await measure(() => registry.list())
    assert.equal(list.result.projects.length, size)
    const inventory = await measure(() => registry.inventory(projectId))
    assert.equal(inventory.result.kind, 'git')
    assert.equal(inventory.result.worktrees.length, 2)
    const target = { projectId, worktreeId: inventory.result.worktreeId }
    const status = await measure(() => registry.inspect({ ...target, operationId: randomUUID() }))
    assert.equal(status.result.kind, 'status')
    const warmed = await descriptors()
    for (let i = 0; i < 5; i++) {
      assert.equal((await registry.inspect({ ...target, operationId: randomUUID() })).kind, 'status')
    }
    await registry.confirmConsent((await registry.beginConsent(target)).id, 'remembered')
    const trust = []
    for (let n = 0; n < 10; n++) {
      trust.push((await measure(async () => registry.consumeShellPolicy(await registry.prepareShellPolicy(target), target))).ms)
    }
    const requests = [registry.list(), registry.list()]
    assert.throws(() => registry.list(), /busy/)
    const concurrent = await measure(() => Promise.all(requests))
    assert.equal(concurrent.result[0].projects.length, size)
    const revoke = await measure(() => registry.revoke(projectId))
    await assert.rejects(registry.prepareShellPolicy(target), /authorization/)
    const after = await descriptors()
    registry.stop()
    db.close()
    const reopen = await measure(() => openGhostBotDatabase(data))
    db = reopen.result
    output.push({
      projects: size, coldDatabaseMs: startup.ms, reopenDatabaseMs: reopen.ms,
      registrationMedianMs: median(registrations), duplicateMedianMs: median(duplicates),
      listMs: list.ms, worktreeDiscoveryMs: inventory.ms, gitStatusMs: status.ms,
      trustPrepareAndConsumeMedianMs: median(trust), revokeMs: revoke.ms,
      twoConcurrentListsMs: concurrent.ms, thirdRejected: true, fdDelta: after.length - before.length,
      warmFdDelta: after.length - warmed.length,
      firstAddedFdTypes: [...new Set(warmed.filter((target) => !before.includes(target))
        .map((target) => target === '/dev/null' ? '/dev/null' : target.split(':')[0].startsWith('/') ? 'file' : target.split(':')[0]))],
    })
  } finally {
    registry?.stop()
    db?.close()
    await rm(root, { recursive: true, force: true })
  }
}
console.log(JSON.stringify(output, null, 2))
