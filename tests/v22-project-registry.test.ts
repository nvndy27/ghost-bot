import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, readlink, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { MIGRATIONS, runMigrations } from '../apps/daemon/src/db/migrations.ts'
import { identify, pinDirectory } from '../apps/daemon/src/projects/directory.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'
import { snapshotPinnedGit } from '../apps/daemon/src/workspace/git-snapshot.ts'
import { registerProjectHandlers } from '../apps/desktop/electron/project-registry.ts'

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v22-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'project')
  const data = join(root, 'data')
  await mkdir(path)
  let db = await openGhostBotDatabase(data)
  let clock = 0
  let registry = new ProjectRegistry(db, () => clock)
  t.after(() => { registry.stop(); db.close() })
  return {
    root, path, data,
    get db() { return db },
    get registry() { return registry },
    advance(ms: number) { clock += ms },
    async restart() {
      registry.stop()
      db.close()
      db = await openGhostBotDatabase(data)
      registry = new ProjectRegistry(db, () => clock)
    },
  }
}

function git(cwd: string, ...args: string[]) {
  return execFileSync('/usr/bin/git', args, {
    cwd,
    env: {
      HOME: '/nonexistent', XDG_CONFIG_HOME: '/nonexistent', GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null', PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
      GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

async function integrity(root: string) {
  const hash = createHash('sha256')
  const paths = (await readdir(root, { recursive: true })).sort()
  for (const path of paths) {
    const absolute = join(root, path)
    const info = await lstat(absolute)
    hash.update(JSON.stringify([path, info.mode, info.mtimeMs]))
    if (info.isFile()) hash.update(await readFile(absolute))
  }
  return hash.digest('hex')
}

test('registry deduplicates canonical roots, preserves selection and rename, and removes only metadata', async (t) => {
  const f = await fixture(t)
  const a = await Promise.all([f.registry.register(f.path), f.registry.register(f.path)])
  const projectId = a[0].projectId
  assert.equal(a[1].projectId, projectId)
  assert.equal(a.filter((x) => x.duplicate).length, 1)
  assert.throws(() => f.registry.rename(projectId, '\n'), /too_small/)
  f.registry.rename(projectId, 'Renamed')
  f.registry.select(projectId)
  assert.deepEqual(await f.registry.inventory(projectId), { kind: 'non-git', worktreeId: null })
  await f.restart()
  const list = await f.registry.list()
  assert.equal(list.selectedProjectId, projectId)
  assert.equal(list.projects[0]?.name, 'Renamed')
  assert.equal(list.projects[0]?.trust, 'untrusted')
  f.registry.remove(projectId)
  assert.deepEqual(await f.registry.list(), { selectedProjectId: null, projects: [] })
  assert.equal((await lstat(f.path)).isDirectory(), true)
})

test('a registered folder that loses read permission is reported as denied, not missing', { skip: process.getuid?.() === 0 }, async t => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  t.after(() => chmod(f.path, 0o700).catch(() => undefined))
  await chmod(f.path, 0o000)
  const entry = (await f.registry.list()).projects.find(item => item.projectId === projectId)
  assert.equal(entry?.availability, 'denied')
  assert.equal(entry?.trust, 'unavailable')
})

test('unregistering a missing checkout retires outstanding launch authorities and does not touch the filesystem', async t => {
  const f = await fixture(t)
  await writeFile(join(f.path, 'keep'), 'project file')
  const { projectId } = await f.registry.register(f.path)
  const target = { projectId, worktreeId: null }
  await f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  const permit = await f.registry.prepareShellPolicy(target)
  const system = await f.registry.beginSystemTerminal(projectId)
  const parked = join(f.root, 'parked')
  await rename(f.path, parked)
  assert.equal((await f.registry.list()).projects[0]?.availability, 'missing')
  assert.deepEqual(f.registry.registration(projectId), { projectId, path: f.path })
  f.registry.remove(projectId)
  await assert.rejects(async () => f.registry.consumeSystemTerminal(system.id), /authorization/)
  await assert.rejects(async () => f.registry.consumeShellPolicy(permit, target), /authorization/)
  assert.equal(await readFile(join(parked, 'keep'), 'utf8'), 'project file')
  await rename(parked, f.path)
  const next = await f.registry.register(f.path)
  assert.notEqual(next.projectId, projectId)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'untrusted')
})

test('an observed worktree transition permanently invalidates trust for the old worktree', async (t) => {
  const f = await fixture(t)
  git(f.path, 'init', '-q', '-b', 'main', '--object-format=sha1')
  const { projectId } = await f.registry.register(f.path)
  const inventory = await f.registry.inventory(projectId)
  assert(inventory.kind === 'git')
  const target = { projectId, worktreeId: inventory.worktreeId }
  await f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  const metadata = join(f.path, '.git')
  const parked = join(f.root, 'parked-metadata')
  await rename(metadata, parked)
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  await rename(parked, metadata)
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'invalidated')
})

test('a list read while another request invalidates trust, as after a git init, keeps the project', async (t) => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  await f.registry.confirmConsent((await f.registry.beginConsent({ projectId, worktreeId: null })).id, 'remembered')
  git(f.path, 'init', '-q')
  type Inside = { trustState(row: unknown, ...rest: unknown[]): Promise<string>; rotate(row: unknown, state: string): void }
  const inside = f.registry as unknown as Inside
  const read = inside.trustState.bind(f.registry)
  let first = true
  inside.trustState = (row, ...rest) => {
    const pending = read(row, ...rest)
    if (first) { first = false; inside.rotate(row, 'invalidated') } // the other request, while this one reads the folder
    return pending
  }
  assert.deepEqual((await f.registry.list()).projects.map(item => [item.projectId, item.trust]), [[projectId, 'invalidated']])
})

test('an in-flight project list does not return trust revoked while a later row was pending', async (t) => {
  const f = await fixture(t)
  const first = await f.registry.register(f.path)
  const target = { projectId: first.projectId, worktreeId: null }
  await f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  const later = join(f.root, 'z-later')
  await mkdir(later)
  await f.registry.register(later)
  const entered = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const registry = f.registry as unknown as {
    availability(row: { path: string }, signal: AbortSignal): Promise<'available'>
  }
  const original = registry.availability.bind(registry)
  t.mock.method(registry, 'availability', async (row: { path: string }, signal: AbortSignal) => {
    if (row.path === later) {
      entered.resolve()
      await resume.promise
    }
    return await original(row, signal)
  })
  const listing = f.registry.list()
  await entered.promise
  f.registry.revoke(target.projectId)
  resume.resolve()
  const observed = (await listing).projects.find((project) => project.projectId === target.projectId)
  assert(observed)
  assert.notEqual(observed.trust, 'remembered')
  assert.equal((await f.registry.list()).projects[0]?.trust, 'revoked')
})

test('opening a database that fails migration releases the SQLite file handles', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-v22r-migration-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'ghost-bot.sqlite')
  const before = new DatabaseSync(path)
  try {
    before.exec('CREATE TABLE workspace_shell_trust(conflict TEXT)')
  } finally {
    before.close()
  }
  await assert.rejects(openGhostBotDatabase(root), /already exists/)
  const targets = await Promise.all((await readdir('/proc/self/fd')).map((fd) =>
    readlink('/proc/self/fd/' + fd).catch(() => '')))
  assert.equal(targets.some((target) => target.startsWith(path)), false)
  const after = new DatabaseSync(path, { readOnly: true })
  try {
    assert.equal(after.prepare('SELECT max(version) AS v FROM schema_migrations').get()?.v, 14)
    assert.equal(after.prepare("SELECT name FROM sqlite_master WHERE name='workspace_projects'").get(), undefined)
  } finally {
    after.close()
  }
})

test('a cancelled listing discards its late worktree observation without rotating trust', async (t) => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  const target = { projectId, worktreeId: null }
  await f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  const entered = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const registry = f.registry as unknown as { worktree(): Promise<string> }
  const hook = t.mock.method(registry, 'worktree', async () => {
    entered.resolve()
    await resume.promise
    return 'f'.repeat(64)
  })
  const caller = new AbortController()
  const result = assert.rejects(f.registry.list(caller.signal), { name: 'AbortError' })
  await entered.promise
  caller.abort()
  await result
  resume.resolve()
  await setImmediate()
  hook.mock.restore()
  assert.equal((await f.registry.list()).projects[0]?.trust, 'remembered')
})

test('session and remembered trust, denial, restart, expiry, corruption and revocation', async (t) => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  const target = { projectId, worktreeId: null }
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  const abandoned = await f.registry.beginConsent(target)
  f.registry.cancelConsent(abandoned.id)
  assert.throws(() => f.registry.confirmConsent(abandoned.id, 'remembered'), /authorization/i)
  let receipt = await f.registry.beginConsent(target)
  await f.registry.confirmConsent(receipt.id, 'session')
  assert.equal((await f.registry.list()).projects[0]?.trust, 'session')
  const sessionPermit = await f.registry.prepareShellPolicy(target)
  const facts = await f.registry.consumeShellPolicy(sessionPermit, target)
  assert.equal(facts.scope, 'human-shell')
  assert.equal(facts.canonicalPath, f.path)
  for (const field of ['birth', 'mount', 'mountEpoch', 'inode', 'device'] as const) assert(facts.identity[field])
  assert.throws(() => f.registry.consumeShellPolicy(sessionPermit, target), /authorization/i)
  await f.restart()
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  receipt = await f.registry.beginConsent(target)
  await f.registry.confirmConsent(receipt.id, 'remembered')
  const expired = await f.registry.prepareShellPolicy(target)
  f.advance(10_001)
  assert.throws(() => f.registry.consumeShellPolicy(expired, target), /authorization/i)
  const priorEpoch = await f.registry.prepareShellPolicy(target)
  await f.restart()
  assert.throws(() => f.registry.consumeShellPolicy(priorEpoch, target), /authorization/i)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'remembered')
  f.db.sqlite.prepare("UPDATE workspace_shell_trust SET binding = ? WHERE project_id = ?").run('0'.repeat(64), projectId)
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  f.db.sqlite.prepare("UPDATE workspace_shell_trust SET generation = 'invalid' WHERE project_id = ?").run(projectId)
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'revalidation-required')
  const newTrust = await f.registry.beginConsent(target)
  await f.registry.confirmConsent(newTrust.id, 'remembered')
  const stale = await f.registry.prepareShellPolicy(target)
  const staleConsent = await f.registry.beginConsent(target)
  f.registry.revoke(projectId)
  assert.throws(() => f.registry.consumeShellPolicy(stale, target), /authorization/i)
  assert.throws(() => f.registry.confirmConsent(staleConsent.id, 'remembered'), /authorization/i)
  const inFlight = f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  f.registry.revoke(projectId)
  await assert.rejects(inFlight, /no longer current/)
  await f.restart()
  assert.equal((await f.registry.list()).projects[0]?.trust, 'revoked')
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
})

test('directory rename, symlink substitution, replacement and stored mount mismatch fail closed', async (t) => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  const target = { projectId, worktreeId: null }
  const trust = async () => f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  await trust()
  const moved = join(f.root, 'moved')
  await rename(f.path, moved)
  assert.equal((await f.registry.list()).projects[0]?.availability, 'missing')
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  await symlink(moved, f.path)
  await assert.rejects(f.registry.register(f.path), /unavailable/i)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'invalidated')
  await rm(f.path)
  await mkdir(f.path)
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  assert.deepEqual(await f.registry.register(f.path), { projectId, duplicate: false })
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  await trust()
  f.db.sqlite.prepare("UPDATE workspace_projects SET mount = '999999999' WHERE id = ?").run(projectId)
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
})

test('a pinned descriptor whose directory moved cannot attest to its original canonical path', async (t) => {
  const f = await fixture(t)
  const fd = await pinDirectory(f.path, AbortSignal.timeout(5000))
  try {
    const before = await identify(fd, f.path)
    await rename(f.path, join(f.root, 'relocated'))
    await mkdir(f.path)
    assert.equal((await identify(fd)).inode, before.inode)
    await assert.rejects(identify(fd, f.path), { code: 'PROJECT_DIRECTORY_CHANGED' })
  } finally {
    await fd.close()
  }
})

test('a stored boot-epoch mismatch denies remembered trust even for the same canonical directory', async (t) => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  const target = { projectId, worktreeId: null }
  await f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'remembered')
  const epoch = f.db.sqlite.prepare('SELECT mountEpoch FROM workspace_projects WHERE id = ?').get(projectId)?.mountEpoch
  assert.equal(typeof epoch, 'string')
  const previousBoot = randomUUID() + ':' + String(epoch).split(':')[1]
  f.db.sqlite.prepare('UPDATE workspace_projects SET mountEpoch = ? WHERE id = ?').run(previousBoot, projectId)
  await f.restart()
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
  const list = await f.registry.list()
  assert.equal(list.projects[0]?.availability, 'changed')
  assert.equal(list.projects[0]?.trust, 'invalidated')
})

test('a timed-out consent releases the caller, keeps a stalled lane bounded, and cannot commit late', async (t) => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  const target = { projectId, worktreeId: null }
  const challenge = await f.registry.beginConsent(target)
  const entered = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const registry = f.registry as unknown as { availability(): Promise<'available'> }
  const hook = t.mock.method(registry, 'availability', async () => {
    entered.resolve()
    await resume.promise
    released.resolve()
    return 'available'
  })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = f.registry.confirmConsent(challenge.id, 'remembered')
  const result = assert.rejects(pending, /unavailable/i)
  await entered.promise
  t.mock.timers.tick(5000)
  await result
  const second = f.registry.list()
  assert.throws(() => f.registry.list(), /busy/i)
  resume.resolve()
  await released.promise
  await second
  hook.mock.restore()
  assert.throws(() => f.registry.confirmConsent(challenge.id, 'remembered'), /authorization/i)
  await assert.rejects(f.registry.prepareShellPolicy(target), /authorization/i)
})

test('Git status and linked identity use registered metadata without granting a sibling shell authority', async (t) => {
  const f = await fixture(t)
  git(f.path, 'init', '-q', '-b', 'main', '--object-format=sha1')
  await writeFile(join(f.path, 'tracked'), 'initial\n')
  git(f.path, 'add', '--', 'tracked')
  git(f.path, 'commit', '-qm', 'fixture')
  const linked = join(f.root, 'linked')
  git(f.path, 'worktree', 'add', '-qd', linked, 'HEAD')
  git(f.path, 'worktree', 'lock', linked)
  const { projectId } = await f.registry.register(f.path)
  const inventory = await f.registry.inventory(projectId)
  assert.equal(inventory.kind, 'git')
  if (inventory.kind !== 'git') throw new Error('Expected Git inventory')
  const sibling = inventory.worktrees.find((tree) => tree.kind === 'linked')
  assert(sibling)
  assert.equal(sibling.availability, 'not-registered')
  assert.equal(sibling.projectId, null)
  assert.equal(sibling.detached, true)
  assert.equal(sibling.locked, true)
  const primary = { projectId, worktreeId: inventory.worktreeId }
  await f.registry.confirmConsent((await f.registry.beginConsent(primary)).id, 'remembered')
  const { projectId: linkedId } = await f.registry.register(linked)
  const secondary = { projectId: linkedId, worktreeId: sibling.worktreeId }
  const linkedInventory = await f.registry.inventory(linkedId)
  assert.equal(linkedInventory.kind === 'git' && linkedInventory.repositoryId, inventory.repositoryId)
  await assert.rejects(f.registry.prepareShellPolicy(secondary), /authorization/i)
  await assert.rejects(f.registry.beginConsent({ ...primary, worktreeId: secondary.worktreeId }), /authorization/i)
  const permit = await f.registry.prepareShellPolicy(primary)
  assert.throws(() => f.registry.consumeShellPolicy(permit, secondary), /authorization/i)
  await f.registry.confirmConsent((await f.registry.beginConsent(secondary)).id, 'session')
  const linkedPermit = await f.registry.prepareShellPolicy(secondary)
  assert.throws(() => f.registry.consumeShellPolicy(linkedPermit, { ...secondary, worktreeId: primary.worktreeId }), /authorization/i)
  await writeFile(join(linked, 'tracked'), 'changed\n')
  await writeFile(join(linked, '.env'), 'SYNTHETIC_V22_FILE_CANARY\n')
  // Unknown repository options, includes and alternates must stay outside the read-only snapshot.
  await writeFile(join(f.path, '.git', 'config'), '[core]\nrepositoryformatversion = 0\n[include]\npath = /nonexistent/fixture-config\n')
  await writeFile(join(f.path, '.git', 'objects', 'info', 'alternates'), '/nonexistent/fixture-objects\n')
  const before = await integrity(f.path)
  const beforeLinked = await integrity(linked)
  const input = { ...secondary, operationId: randomUUID() }
  assert.deepEqual(await f.registry.inspect(input), {
    kind: 'status', branch: null, staged: 0, unstaged: 1, untracked: 0, truncated: false,
  })
  assert.deepEqual(await f.registry.inspect({ ...primary, operationId: randomUUID() }), {
    kind: 'status', branch: 'main', staged: 0, unstaged: 0, untracked: 0, truncated: false,
  })
  assert.equal(await integrity(f.path), before)
  assert.equal(await integrity(linked), beforeLinked)
  const operation = f.registry.inspect(input)
  assert.equal(f.registry.cancelInspection({ ...input, projectId }), false)
  assert.equal(f.registry.cancelInspection(input), true)
  await assert.rejects(operation, /no longer current/)
  await rename(linked, join(f.root, 'renamed-linked'))
  const after = await f.registry.inventory(projectId)
  assert.equal(after.kind === 'git' && after.worktrees.find((tree) => tree.kind === 'linked')?.availability, 'missing')
})

test('bad Git pointer is classified without reaching its target', async (t) => {
  const f = await fixture(t)
  await writeFile(join(f.path, '.git'), 'gitdir: /nonexistent/unapproved/.git/worktrees/a\n')
  const { projectId } = await f.registry.register(f.path)
  assert.deepEqual(await f.registry.inventory(projectId), { kind: 'unsupported' })
  await assert.rejects(f.registry.beginConsent({ projectId, worktreeId: null }), /authorization/i)
})

test('private Git snapshot omits repository-controlled configuration, helpers, alternates and sensitive names', async (t) => {
  const f = await fixture(t)
  const metadata = join(f.path, '.git')
  git(f.path, 'init', '-q', '-b', 'main', '--object-format=sha1')
  await writeFile(join(f.path, 'tracked'), 'original')
  git(f.path, 'add', 'tracked')
  git(f.path, 'commit', '-qm', 'fixture')
  await writeFile(join(f.path, 'tracked'), 'changed')
  await writeFile(join(f.path, '.gitattributes'), 'tracked filter=fixture diff=fixture\n')
  await writeFile(join(metadata, 'config'), [
    '[core]', '\tfsmonitor = /nonexistent/fixture-monitor', '\thooksPath = /nonexistent/fixture-hooks',
    '[include]', '\tpath = /nonexistent/fixture-config',
    '[filter "fixture"]', '\tclean = /nonexistent/fixture-filter', '\trequired = true',
    '[diff "fixture"]', '\ttextconv = /nonexistent/fixture-textconv',
    '[credential]', '\thelper = /nonexistent/fixture-credential-helper', '',
  ].join('\n'))
  await mkdir(join(metadata, 'hooks'), { recursive: true })
  await writeFile(join(metadata, 'hooks', 'post-index-change'), 'inert fixture marker')
  await mkdir(join(metadata, 'objects', 'info'), { recursive: true })
  await writeFile(join(metadata, 'objects', 'info', 'alternates'), '/nonexistent/fixture-objects\n')
  await mkdir(join(metadata, 'refs', 'replace'), { recursive: true })
  await writeFile(join(metadata, 'refs', 'replace', 'marker'), 'inert fixture marker')
  await writeFile(join(f.path, 'credentials.json'), 'synthetic-v22r-marker')
  await writeFile(join(f.path, 'setup.exe'), '')
  await truncate(join(f.path, 'setup.exe'), 130 * 1024 * 1024)
  const original = await integrity(f.path)
  const snapshot = await mkdtemp(join(f.root, 'snapshot-'))
  const signal = AbortSignal.timeout(5000)
  const root = await pinDirectory(f.path, signal)
  const common = await pinDirectory(metadata, signal)
  try {
    const omitted = await snapshotPinnedGit(root, common, common, snapshot, signal)
    assert(omitted.has('credentials.json'))
    assert(omitted.has('setup.exe'), 'one large file is left out; the rest is still read')
    for (const entry of ['hooks', 'objects/info', 'refs/replace']) {
      await assert.rejects(lstat(join(snapshot, '.git', entry)), { code: 'ENOENT' })
    }
    assert.equal(await readFile(join(snapshot, '.git', 'config'), 'utf8'),
      '[core]\nrepositoryformatversion = 0\nbare = false\nfilemode = true\n')
  } finally {
    await common.close()
    await root.close()
  }
  const { projectId } = await f.registry.register(f.path)
  const inventory = await f.registry.inventory(projectId)
  assert(inventory.kind === 'git')
  assert.deepEqual(await f.registry.inspect({ projectId, worktreeId: inventory.worktreeId, operationId: randomUUID() }), {
    kind: 'status', branch: 'main', staged: 0, unstaged: 1, untracked: 1, truncated: false,
  })
  assert.equal(await integrity(f.path), original)
})

test('Git refuses linked metadata files and oversized snapshots without reading outside fixture scope', async (t) => {
  const f = await fixture(t)
  git(f.path, 'init', '-q', '-b', 'main', '--object-format=sha1')
  const { projectId } = await f.registry.register(f.path)
  const inventory = await f.registry.inventory(projectId)
  assert(inventory.kind === 'git')
  const head = join(f.path, '.git', 'HEAD')
  const unrelated = join(f.root, 'unrelated')
  await rename(head, unrelated)
  await symlink(unrelated, head)
  assert.deepEqual(await f.registry.inventory(projectId), { kind: 'unsupported' })
  await rm(head)
  await link(unrelated, head)
  assert.deepEqual(await f.registry.inventory(projectId), { kind: 'unsupported' })
  await rm(unrelated)
  const large = join(f.path, 'large.bin')
  await writeFile(large, '')
  await truncate(large, 113 * 1024 * 1024)
  const inspect = () => f.registry.inspect({ projectId, worktreeId: inventory.worktreeId, operationId: randomUUID() })
  assert.equal((await inspect()).kind, 'status', 'one large file is left out')
  // Many that are each small enough still go over the limit together.
  for (let i = 0; i < 5; i++) { await writeFile(large + i, ''); await truncate(large + i, 23 * 1024 * 1024) }
  assert.deepEqual(await inspect(), { kind: 'unavailable', reason: 'snapshot-budget' })
  assert.equal((await lstat(large)).size, 113 * 1024 * 1024)
})

test('migration 0015 is additive and rolls back an interrupted migration and registry transaction', async (t) => {
  const f = await fixture(t)
  const old = new DatabaseSync(':memory:')
  try {
    old.exec('CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    const prior = old.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)')
    for (const m of MIGRATIONS.filter((m) => m.version <= 14)) {
      old.exec(m.sql)
      prior.run(m.version, m.name, 'fixture')
    }
    old.exec("CREATE TABLE workspace_shell_trust(conflict TEXT);")
    assert.throws(() => runMigrations(old), /already exists/)
    assert.equal(old.prepare("SELECT name FROM sqlite_master WHERE name='workspace_projects'").get(), undefined)
    assert.equal(old.prepare('SELECT MAX(version) AS n FROM schema_migrations').get()?.n, 14)
    old.exec('DROP TABLE workspace_shell_trust')
    assert.equal(runMigrations(old), MIGRATIONS.filter((m) => m.version > 14).length)
    assert.equal(runMigrations(old), 0)
  } finally { old.close() }
  const { projectId } = await f.registry.register(f.path)
  const challenge = await f.registry.beginConsent({ projectId, worktreeId: null })
  const before = f.db.sqlite.prepare('SELECT generation FROM workspace_projects WHERE id = ?').get(projectId)
  f.db.sqlite.exec("CREATE TRIGGER test_interrupted BEFORE INSERT ON workspace_shell_trust BEGIN SELECT RAISE(ABORT,'fixture failure'); END;")
  await assert.rejects(f.registry.confirmConsent(challenge.id, 'remembered'), /fixture failure/)
  assert.deepEqual(f.db.sqlite.prepare('SELECT generation FROM workspace_projects WHERE id = ?').get(projectId), before)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'untrusted')
  for (const suffix of ['', '-wal', '-shm']) assert.equal((await lstat(f.db.dbPath + suffix)).mode & 0o777, 0o600)
})

test('Main requires native chooser and consent results and rejects a forged or stale renderer grant', async () => {
  const channels = new Map<string, (event: never, payload: unknown) => Promise<unknown>>()
  const calls: string[] = []
  const id = randomUUID()
  const challengeId = randomUUID()
  let allow = true
  let epoch = 0
  let selection: string[] = []
  let decision = 0
  let navigateDuringDialog = false
  const outcomes: Array<'session' | 'remembered'> = []
  registerProjectHandlers({
    handle: (key, handler) => channels.set(key, handler),
    authorized: () => allow,
    epoch: () => epoch,
    window: () => ({ isDestroyed: () => false, isFocused: () => true }) as never,
    choose: async () => ({ canceled: selection.length === 0, filePaths: selection }),
    consent: async (_win, path) => {
      assert.equal(path, '/disposable')
      if (navigateDuringDialog) epoch++
      return { response: decision, checkboxChecked: false }
    },
    query: async (path, schema, opts) => {
      calls.push(path)
      if (path.endsWith('/register-selected')) {
        assert.deepEqual(opts.body, { path: '/disposable' })
        return schema.parse({ projectId: id, duplicate: false })
      }
      if (path.endsWith('/challenge')) return schema.parse({ id: challengeId, path: '/disposable', scope: 'human-shell', name: 'Disposable' })
      if (path.endsWith('/confirm')) {
        const body = opts.body as { id: string; mode: 'session' | 'remembered' }
        assert.equal(body.id, challengeId)
        outcomes.push(body.mode)
      }
      return schema.parse(null)
    },
  })
  const call = (key: string, payload: unknown) => channels.get('ghost:project-registry:' + key)!(undefined as never, payload)
  const target = { projectId: id, worktreeId: null }
  await assert.rejects(call('add', { path: '/disposable' }))
  await assert.rejects(call('authorize-shell', { ...target, mode: 'remembered' }))
  allow = false
  await assert.rejects(call('authorize-shell', target), /Unauthorized/)
  allow = true
  assert.deepEqual(calls, [])
  assert.equal(await call('add', {}), null)
  assert.deepEqual(calls, [])
  selection = ['/disposable']
  assert.equal((await call('add', {}) as { projectId: string }).projectId, id)
  assert.equal(await call('authorize-shell', target), false)
  decision = 2
  navigateDuringDialog = true
  await assert.rejects(call('authorize-shell', target), /stale/)
  assert.deepEqual(outcomes, [])
  navigateDuringDialog = false
  decision = 1
  assert.equal(await call('authorize-shell', target), true)
  decision = 2
  assert.equal(await call('authorize-shell', target), true)
  assert.deepEqual(outcomes, ['session', 'remembered'])
  assert.equal(channels.has('ghost:project-registry:trust/confirm'), false)
  assert.equal(channels.has('ghost:project-registry:launch'), false)
})

test('project removal is bound to native confirmation and fails closed if cleanup is uncertain', async () => {
  const channels = new Map<string, (event: never, payload: unknown) => Promise<unknown>>()
  const key = { projectId: randomUUID() }
  let epoch = 0, decision = 0, stale = false, clean = true, removed = false
  registerProjectHandlers({
    handle: (channel, handler) => channels.set(channel, handler),
    authorized: () => true,
    epoch: () => epoch,
    window: () => ({ isDestroyed: () => false, isFocused: () => true }) as never,
    choose: async () => ({ canceled: true, filePaths: [] }),
    consent: async () => ({ response: 0, checkboxChecked: false }),
    removal: {
      confirm: async (_window, path) => {
        assert.equal(path, '/missing-project')
        if (stale) epoch++
        return { response: decision, checkboxChecked: false }
      },
      stopSessions: async (id, remove) => {
        assert.equal(id, key.projectId)
        if (!clean) throw new Error('cleanup unconfirmed')
        await remove()
      },
    },
    query: async (path, schema, options) => {
      assert.deepEqual(options.body, key)
      if (path.endsWith('/registration')) return schema.parse({ ...key, path: '/missing-project' })
      assert.equal(path, '/project-registry/remove')
      removed = true
      return schema.parse(null)
    },
  })
  const remove = channels.get('ghost:project-registry:remove')!
  assert.equal(await remove(undefined as never, key), false)
  assert.equal(removed, false)
  await assert.rejects(remove(undefined as never, { ...key, path: '/other', confirmed: true }))
  decision = 1
  stale = true
  await assert.rejects(remove(undefined as never, key), /stale/)
  stale = false
  clean = false
  await assert.rejects(remove(undefined as never, key), /cleanup unconfirmed/)
  assert.equal(removed, false)
  clean = true
  assert.equal(await remove(undefined as never, key), true)
  assert.equal(removed, true)
})

test('Terminal commit history is bounded, exact-ref compared, read-only and worktree-scoped', async t => {
  const f = await fixture(t)
  git(f.path, 'init', '-q', '-b', 'main', '--object-format=sha1')
  const { projectId } = await f.registry.register(f.path)
  const inv = await f.registry.inventory(projectId)
  assert.equal(inv.kind, 'git')
  const worktreeId = inv.worktreeId
  const request = () => ({ projectId, worktreeId, operationId: randomUUID() })
  const historyRequest = () => ({ ...request(), view: { kind: 'history' as const } })
  const empty = await f.registry.inspect(historyRequest())
  assert.deepEqual(empty, { kind: 'history', branch: 'main', head: null, commits: [], truncated: false, comparison: null })

  await writeFile(join(f.path, 'tracked.txt'), 'one\n')
  git(f.path, 'add', '--', 'tracked.txt')
  git(f.path, 'commit', '-qm', 'Initial commit')
  const initial = git(f.path, 'rev-parse', 'HEAD').toString().trim()
  git(f.path, 'update-ref', 'refs/remotes/origin/main', initial)
  await writeFile(join(f.path, 'tracked.txt'), 'two\n')
  await writeFile(join(f.path, '.env'), 'fixture-secret\n')
  git(f.path, 'add', '--', 'tracked.txt', '.env')
  git(f.path, 'commit', '-qm', 'Update tracked file', '-m', 'Second paragraph for detail.')
  const head = git(f.path, 'rev-parse', 'HEAD').toString().trim()
  const before = await integrity(f.path)
  const listing = await f.registry.inspect(historyRequest())
  assert.equal(listing.kind, 'history')
  assert.equal(listing.head, head)
  assert.deepEqual(listing.commits.map(c => c.subject), ['Update tracked file', 'Initial commit'])
  assert.deepEqual(listing.comparison, { ref: 'origin/main', ahead: 1, behind: 0 })
  const detail = await f.registry.inspect({ ...request(), view: { kind: 'commit', id: head } })
  assert.equal(detail.kind, 'commit')
  assert.match(detail.message, /Second paragraph/)
  assert.deepEqual(detail.files, [{ path: 'tracked.txt', status: 'M' }])
  assert.deepEqual(await f.registry.inspect({ ...request(), view: { kind: 'commit', id: '0'.repeat(40) } }), { kind: 'unavailable' })
  assert.equal(await integrity(f.path), before)

  const checkout = join(f.root, 'linked-history')
  git(f.path, 'worktree', 'add', '-q', '--detach', checkout, initial)
  const linked = await f.registry.register(checkout)
  const linkedInv = await f.registry.inventory(linked.projectId)
  assert.equal(linkedInv.kind, 'git')
  const detached = await f.registry.inspect({ projectId: linked.projectId, worktreeId: linkedInv.worktreeId,
    operationId: randomUUID(), view: { kind: 'history' } })
  assert.equal(detached.kind, 'history')
  assert.equal(detached.branch, null)
  assert.equal(detached.head, initial)
  assert.deepEqual(detached.commits.map(c => c.id), [initial])
  assert.equal(detached.comparison, null)
})

test('System terminal grant is one-shot, preserves trust boundaries and stops on identity changes', async t => {
  const f = await fixture(t)
  const first = await f.registry.register(f.path)
  const allowed = await f.registry.beginSystemTerminal(first.projectId)
  const directory = await f.registry.consumeSystemTerminal(allowed.id)
  assert.equal(directory.path, f.path)
  await assert.rejects(async () => f.registry.consumeSystemTerminal(allowed.id), /authorization/)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'untrusted')
  await assert.rejects(async () => f.registry.prepareShellPolicy({ projectId: first.projectId, worktreeId: null }), /authorization/)

  const old = await f.registry.beginSystemTerminal(first.projectId)
  await rename(f.path, join(f.root, 'previous'))
  await mkdir(f.path)
  await assert.rejects(async () => f.registry.consumeSystemTerminal(old.id), /authorization/)
  assert.equal((await f.registry.list()).projects[0]?.availability, 'changed')
  const repaired = await f.registry.register(f.path)
  assert.equal(repaired.projectId, first.projectId)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'invalidated')
  const replacement = await f.registry.beginSystemTerminal(first.projectId)
  const repairedIdentity = await f.registry.consumeSystemTerminal(replacement.id)
  assert.notEqual(repairedIdentity.inode, directory.inode)

  const cancellable = await f.registry.beginSystemTerminal(first.projectId)
  f.registry.cancelSystemTerminal(cancellable.id)
  await assert.rejects(async () => f.registry.consumeSystemTerminal(cancellable.id), /authorization/)
  const expiring = await f.registry.beginSystemTerminal(first.projectId)
  f.advance(90_001)
  await assert.rejects(async () => f.registry.consumeSystemTerminal(expiring.id), /authorization/)
})

test('manual file access follows registered roots and never grants shell or chat access', async (t) => {
  const f = await fixture(t)
  await mkdir(join(f.path, 'src'))
  await writeFile(join(f.path, 'src', 'readme.txt'), 'project one')
  await writeFile(join(f.path, '.env'), 'private')
  await writeFile(join(f.path, '.git'), 'gitdir: /not/registered')
  const outside = join(f.root, 'outside')
  await writeFile(outside, 'keep outside')
  await symlink(outside, join(f.path, 'follow'))
  await link(outside, join(f.path, 'hard'))
  const { projectId } = await f.registry.register(f.path)
  const { entries } = await f.registry.listFiles(projectId, '')
  assert.deepEqual(entries.map(item => item.name), ['src'])
  assert.equal((await f.registry.listFiles(projectId, 'src')).entries[0]?.relativePath, 'src/readme.txt')
  assert.equal((await f.registry.readFile(projectId, 'src/readme.txt')).content, 'project one')
  for (const path of ['../outside', outside, 'follow', 'hard', '.env', '.git']) {
    await assert.rejects(f.registry.readFile(projectId, path))
  }
  await assert.rejects(f.registry.listFiles(randomUUID(), ''), /not registered/)
  assert.equal((await f.registry.list()).projects[0]?.trust, 'untrusted')
  await assert.rejects(f.registry.prepareShellPolicy({ projectId, worktreeId: null }), /authorization/)
  assert.equal(await readFile(outside, 'utf8'), 'keep outside')
})

test('project save is one-use and bound to content, revision and directory identity', async (t) => {
  const f = await fixture(t)
  const relativePath = 'notes.txt'
  const file = join(f.path, relativePath)
  await writeFile(file, 'before')
  const { projectId } = await f.registry.register(f.path)
  const prepare = async (content: string) => {
    const { revision, generation } = await f.registry.readFile(projectId, relativePath)
    return f.registry.prepareFileSave({
      projectId, relativePath, expectedRevision: revision, generation,
      digest: createHash('sha256').update(content).digest('hex'),
    })
  }
  const cancelled = await prepare('cancelled')
  f.registry.cancelFileSave(cancelled.id)
  await assert.rejects(async () => f.registry.commitFileSave(cancelled.id, 'cancelled'))
  const binding = await prepare('expected payload')
  await assert.rejects(async () => f.registry.commitFileSave(binding.id, 'other payload'))
  await assert.rejects(async () => f.registry.commitFileSave(binding.id, 'expected payload'))
  assert.equal(await readFile(file, 'utf8'), 'before')

  const approved = await prepare('nội dung đã sửa\n')
  assert.equal(approved.root, f.path)
  const saved = await f.registry.commitFileSave(approved.id, 'nội dung đã sửa\n')
  assert.equal(saved.status, 'saved')
  assert.equal(saved.revision, (await f.registry.readFile(projectId, relativePath)).revision)
  assert.equal(await readFile(file, 'utf8'), 'nội dung đã sửa\n')
  await assert.rejects(async () => f.registry.commitFileSave(approved.id, 'nội dung đã sửa\n'))

  const conflicting = await prepare('my draft')
  await writeFile(file, 'edited outside')
  await assert.rejects(f.registry.commitFileSave(conflicting.id, 'my draft'), /modified on disk/)
  assert.equal(await readFile(file, 'utf8'), 'edited outside')

  const expired = await prepare('expired save')
  f.advance(100_000)
  await assert.rejects(async () => f.registry.commitFileSave(expired.id, 'expired save'))
  const wrongFolder = await prepare('must not land')
  await rename(f.path, join(f.root, 'old'))
  await mkdir(f.path)
  await writeFile(file, 'replacement folder')
  await assert.rejects(f.registry.commitFileSave(wrongFolder.id, 'must not land'))
  assert.equal(await readFile(file, 'utf8'), 'replacement folder')
  assert.equal(await readFile(join(f.root, 'old', relativePath), 'utf8'), 'edited outside')
})

test('a large worktree inventory stays usable and prioritizes enrolled and selected checkouts', async t => {
  const f = await fixture(t)
  git(f.path, 'init', '-qb', 'main', '--object-format=sha1')
  git(f.path, 'commit', '--allow-empty', '-qm', 'base commit')
  const linked = join(f.root, 'zz-enrolled')
  const other = join(f.root, 'zz-other-enrolled')
  for (let index = 0; index < 66; index++) {
    git(f.path, 'worktree', 'add', '--quiet', '--detach', join(f.root, 'a-' + String(index).padStart(2, '0')))
  }
  git(f.path, 'worktree', 'add', '--quiet', '--detach', linked)
  git(f.path, 'worktree', 'add', '--quiet', '--detach', other)
  // An unrelated, malformed administrative entry must not hide the selected checkout.
  await mkdir(join(f.path, '.git', 'worktrees', 'broken-sibling'))
  await writeFile(join(f.path, '.git', 'worktrees', 'broken-sibling', 'gitdir'), 'not a valid pointer')
  const roots = await Promise.all([f.registry.register(f.path), f.registry.register(linked)])
  const [primary, selected] = roots
  const secondary = await f.registry.register(other)
  const before = await integrity(join(f.path, '.git'))
  const inv = await f.registry.inventory(primary!.projectId)
  assert(inv.kind === 'git' && inv.incomplete)
  assert.equal(inv.worktrees.length, 65)
  assert.deepEqual(inv.worktrees.slice(0, 3).map(item => item.projectId),
    [primary!.projectId, selected!.projectId, secondary.projectId])
  const current = await f.registry.inventory(selected!.projectId)
  assert(current.kind === 'git' && current.incomplete)
  assert.equal(current.worktrees[1]?.worktreeId, current.worktreeId)
  assert.equal(current.worktrees[1]?.projectId, selected!.projectId)
  const history = await f.registry.inspect({ projectId: selected!.projectId, worktreeId: current.worktreeId,
    operationId: randomUUID(), view: { kind: 'history' } })
  assert(history.kind === 'history')
  assert.equal(history.commits[0]?.subject, 'base commit')
  assert.equal(await integrity(join(f.path, '.git')), before)
  // The selected linked record still fails closed when its backlink changes.
  await writeFile(join(f.path, '.git', 'worktrees', 'zz-enrolled', 'gitdir'), other + '/.git\n')
  assert.deepEqual(await f.registry.inventory(selected!.projectId), { kind: 'unsupported' })
})

test('working changes skip generated folders and history keeps a bounded metadata budget', async t => {
  const f = await fixture(t)
  git(f.path, 'init', '-qb', 'main', '--object-format=sha1')
  git(f.path, 'commit', '--allow-empty', '-qm', 'metadata budget')
  const { projectId } = await f.registry.register(f.path)
  const inv = await f.registry.inventory(projectId)
  assert(inv.kind === 'git')
  // A normal Node checkout: thousands of ignored dependency files and a large object store.
  await mkdir(join(f.path, 'node_modules'))
  for (let i = 0; i < 9000; i++) await writeFile(join(f.path, 'node_modules', 'f' + i), '')
  const largeMetadata = join(f.path, '.git', 'objects', 'large-test-entry')
  await writeFile(largeMetadata, '')
  await truncate(largeMetadata, 65 * 1024 * 1024)
  const target = { projectId, worktreeId: inv.worktreeId }
  const status = await f.registry.inspect({ ...target, operationId: randomUUID() })
  assert.equal(status.kind, 'status')
  const history = await f.registry.inspect({ ...target, operationId: randomUUID(), view: { kind: 'history' } })
  assert(history.kind === 'history')
  assert.equal(history.commits[0]?.subject, 'metadata budget')
  await truncate(largeMetadata, 113 * 1024 * 1024)
  assert.deepEqual(await f.registry.inspect({ ...target, operationId: randomUUID(), view: { kind: 'history' } }),
    { kind: 'unavailable', reason: 'snapshot-budget' })
})

test('a click is admitted while background reads hold both read slots', async t => {
  const f = await fixture(t)
  const { projectId } = await f.registry.register(f.path)
  const target = { projectId, worktreeId: null }
  const active = (f.registry as unknown as { active: Set<AbortController> }).active
  const reads = [new AbortController(), new AbortController()]
  for (const read of reads) active.add(read)
  t.after(() => { for (const read of reads) active.delete(read) })
  assert.throws(() => f.registry.list(), /inspection is busy/)
  await f.registry.confirmConsent((await f.registry.beginConsent(target)).id, 'session')
  // Stage, Commit and Push: this folder has no Git, so they fail for that reason and not for a full queue.
  for (const action of [{ kind: 'stage-all' as const, revision: 'a'.repeat(64) }, { kind: 'push' as const }]) {
    await assert.rejects(Promise.resolve().then(() => f.registry.prepareGitWrite({ ...target, action })),
      (error: Error) => !/is busy/.test(error.message))
  }
  assert.equal((await f.registry.register(f.path)).duplicate, true)
  assert.equal((await f.registry.beginSystemTerminal(projectId)).path, f.path)
})

test('reading a project survives a change of its trust, and still ends when the project is removed', async (t) => {
  const f = await fixture(t)
  git(f.path, 'init', '-b', 'main')
  await writeFile(join(f.path, 'tracked'), 'one\n')
  git(f.path, 'add', 'tracked')
  git(f.path, 'commit', '-m', 'one')
  const { projectId } = await f.registry.register(f.path)
  const inventory = await f.registry.inventory(projectId)
  assert.ok(inventory.kind === 'git')
  const target = { projectId, worktreeId: inventory.worktreeId }

  const reading = f.registry.inventory(projectId)
  f.registry.revoke(projectId)
  assert.deepEqual(await reading, inventory)

  const status = f.registry.inspect({ ...target, operationId: randomUUID() })
  f.registry.revoke(projectId)
  assert.equal((await status).kind, 'status')

  const removed = f.registry.inventory(projectId)
  f.registry.remove(projectId)
  await assert.rejects(removed, /not registered/)
})
