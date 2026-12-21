import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readDirectoryIdentity } from '../apps/daemon/src/projects/directory.ts'
import { applyLocalGit, inspectLocalGit } from '../apps/daemon/src/projects/git-local-write.ts'

const signal = new AbortController().signal
const git = (cwd: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', cwd, ...args], {
  encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid' },
}).toString()

test('project Git publishes only explicitly staged content and preserves external locks', async t => {
  if (process.platform !== 'linux') return t.skip('Linux project containment required')
  const path = await mkdtemp(join(tmpdir(), 'ghost-git-write-test-'))
  const root = { path, projectId: 'test', identity: await readDirectoryIdentity(path, signal) }
  const lookup = (wanted: string) => wanted === path ? root : undefined
  const see = () => inspectLocalGit(root, lookup, signal)
  try {
    git(path, 'init', '-q', '-b', 'main')
    git(path, 'config', 'user.name', 'Managed Git Test')
    git(path, 'config', 'user.email', 'test@example.invalid')
    git(path, 'commit', '-qm', 'baseline', '--allow-empty')
    const linked = join(path, '..', path.split('/').pop()! + '-linked')
    git(path, 'worktree', 'add', '-q', '-b', 'side-review', linked)
    t.after(async () => { await rm(linked, { recursive: true, force: true }) })
    const otherHead = git(linked, 'rev-parse', 'HEAD')
    const other = { path: linked, projectId: 'linked', identity: await readDirectoryIdentity(linked, signal) }
    // Not enrolled: its main repository's project cannot vouch for it.
    await assert.rejects(inspectLocalGit(other, () => undefined, signal), /supported local checkout/)
    await writeFile(join(path, 'one.txt'), 'private test\n')
    await writeFile(join(path, 'other.txt'), 'keep untracked\n')
    await writeFile(join(path, '.env'), 'never stage\n')
    const hooks = join(path, '.git', 'hooks')
    await writeFile(join(hooks, 'pre-commit'), '#!/bin/sh\ntouch hook-executed\nexit 1\n', { mode: 0o755 })
    await writeFile(join(path, '.git', 'info', 'exclude'), 'local-scratch.txt\n')
    await writeFile(join(path, 'local-scratch.txt'), 'ignored by checkout\n')
    const initial = await see()
    assert.deepEqual(initial.files.map(({ path }) => path), ['one.txt', 'other.txt'])
    assert.match(initial.revision, /^[a-f0-9]{64}$/)
    assert.equal(initial.branch, 'main')
    assert.equal(initial.head, git(path, 'rev-parse', 'HEAD').trim())
    await assert.rejects(applyLocalGit(root, lookup, initial.revision, { kind: 'stage', path: '.env' }, signal), /cannot be edited/)
    await writeFile(join(path, 'one.txt'), 'newer contents\n')
    await assert.rejects(applyLocalGit(root, lookup, initial.revision, { kind: 'stage', path: 'one.txt' }, signal), /changed/)
    await applyLocalGit(root, lookup, (await see()).revision, { kind: 'stage', path: 'one.txt' }, signal)
    await applyLocalGit(root, lookup, (await see()).revision, { kind: 'stage-all' }, signal)
    const everything = await see()
    assert.deepEqual(everything.files.filter(file => file.staged).map(file => [file.path, file.change]).sort(),
      [['one.txt', 'added'], ['other.txt', 'added']])
    assert.equal(git(path, 'diff', '--cached', '--name-only').includes('.env'), false, 'stage all must skip protected files')
    await applyLocalGit(root, lookup, everything.revision, { kind: 'unstage', path: 'other.txt' }, signal)
    assert.equal(git(path, 'diff', '--cached', '--name-only'), 'one.txt\n')
    await applyLocalGit(root, lookup, (await see()).revision, { kind: 'unstage', path: 'one.txt' }, signal)
    assert.equal(git(path, 'diff', '--cached', '--name-only'), '')
    await applyLocalGit(root, lookup, (await see()).revision, { kind: 'stage', path: 'one.txt' }, signal)
    const staged = await see()
    await writeFile(join(path, '.git', 'index.lock'), 'external lock', { flag: 'wx' })
    await assert.rejects(applyLocalGit(root, lookup, staged.revision, { kind: 'commit', message: 'must not publish' }, signal), /already editing/)
    assert.equal(await readFile(join(path, '.git', 'index.lock'), 'utf8'), 'external lock')
    await rm(join(path, '.git', 'index.lock'))
    await assert.rejects(applyLocalGit(root, lookup, (await see()).revision, { kind: 'commit', message: 'must preserve hook policy' }, signal), /uses Git hooks/)
    assert.equal(git(path, 'rev-parse', 'HEAD').trim(), initial.head)
    await rm(join(hooks, 'pre-commit'))
    await applyLocalGit(root, lookup, (await see()).revision, { kind: 'commit', message: 'Save one change\n\nBody preserved' }, signal)
    assert.equal(git(path, 'show', '--format=%an%n%B', '--name-only', 'HEAD'), 'Managed Git Test\nSave one change\n\nBody preserved\n\n\none.txt\n')
    assert.equal(git(path, 'show', 'HEAD:one.txt'), 'newer contents\n')
    await assert.rejects(readFile(join(path, 'hook-executed')), { code: 'ENOENT' })
    assert.notEqual((await see()).head, initial.head)
    assert.equal(git(linked, 'rev-parse', 'HEAD'), otherHead)
    assert.equal(git(linked, 'status', '--porcelain'), '')
    assert.equal((await see()).files.some(file => file.path === 'other.txt' && !file.staged), true)
    await symlink(join(path, '.env'), join(path, 'shortcut'))
    await assert.rejects(applyLocalGit(root, lookup, (await see()).revision, { kind: 'stage', path: 'shortcut' }, signal), /cannot be edited/)
    await mkdir(join(path, 'release'))
    await writeFile(join(path, 'release', 'build.txt'), 'generated artifact\n')
    assert.equal((await see()).files.some(file => file.path.startsWith('release/')), false)
    git(path, 'add', 'release/build.txt')
    await assert.rejects(see(), /supported local checkout/)
    git(path, 'reset', 'HEAD', '--', 'release/build.txt')
    await rename(join(path, '.git'), join(path, 'old-metadata'))
    await mkdir(join(path, '.git'))
    await assert.rejects(see(), /supported local checkout/)
  } finally {
    await rm(path, { recursive: true, force: true })
  }
})

test('a linked worktree commits on its own branch when its main repository is a project too', async t => {
  if (process.platform !== 'linux') return t.skip('Linux project containment required')
  const path = await mkdtemp(join(tmpdir(), 'ghost-git-linked-test-'))
  const linked = path + '-linked'
  try {
    git(path, 'init', '-q', '-b', 'main')
    git(path, 'config', 'user.name', 'Linked Test')
    git(path, 'config', 'user.email', 'linked@example.invalid')
    git(path, 'commit', '-qm', 'baseline', '--allow-empty')
    git(path, 'worktree', 'add', '-q', '-b', 'side', linked)
    const main = { path, projectId: 'main', identity: await readDirectoryIdentity(path, signal) }
    const side = { path: linked, projectId: 'side', identity: await readDirectoryIdentity(linked, signal) }
    const lookup = (wanted: string) => wanted === path ? main : wanted === linked ? side : undefined
    const mainHead = git(path, 'rev-parse', 'HEAD')
    await writeFile(join(linked, 'feature.txt'), 'linked change\n')
    const before = await inspectLocalGit(side, lookup, signal)
    assert.equal(before.branch, 'side')
    assert.deepEqual(before.files.map(file => file.path), ['feature.txt'])
    await applyLocalGit(side, lookup, before.revision, { kind: 'stage', path: 'feature.txt' }, signal)
    assert.equal(git(linked, 'diff', '--cached', '--name-only'), 'feature.txt\n')
    assert.equal(git(path, 'diff', '--cached', '--name-only'), '', 'the main checkout index is untouched')
    const staged = (await inspectLocalGit(side, lookup, signal)).revision
    await writeFile(join(path, '.git', 'worktrees', linked.split('/').pop()!, 'index.lock'), 'external lock', { flag: 'wx' })
    await assert.rejects(applyLocalGit(side, lookup, staged, { kind: 'commit', message: 'x' }, signal), /already editing/)
    await rm(join(path, '.git', 'worktrees', linked.split('/').pop()!, 'index.lock'))
    await applyLocalGit(side, lookup, (await inspectLocalGit(side, lookup, signal)).revision, { kind: 'commit', message: 'Linked commit' }, signal)
    assert.equal(git(linked, 'log', '-1', '--format=%s %an'), 'Linked commit Linked Test\n')
    assert.equal(git(linked, 'show', 'HEAD:feature.txt'), 'linked change\n')
    assert.equal(git(path, 'rev-parse', 'HEAD'), mainHead, 'main keeps its branch head')
    assert.equal(git(linked, 'status', '--porcelain'), '')
    assert.equal(git(path, 'fsck', '--no-progress').trim(), '')
  } finally {
    await rm(linked, { recursive: true, force: true })
    await rm(path, { recursive: true, force: true })
  }
})
