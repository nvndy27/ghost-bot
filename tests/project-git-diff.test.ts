import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readDirectoryIdentity } from '../apps/daemon/src/projects/directory.ts'
import { inspectProjectStatus, projectWorktreeInventory } from '../apps/daemon/src/projects/git.ts'

const signal = new AbortController().signal
const git = (cwd: string, ...args: string[]) => execFileSync('/usr/bin/git', ['-C', cwd, ...args], {
  encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' },
})

test('Changes shows one file’s staged, unstaged and new-file diff from the read-only snapshot', async t => {
  if (process.platform !== 'linux') return t.skip('Linux Git sandbox required')
  const path = await mkdtemp(join(tmpdir(), 'ghost-git-diff-test-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  git(path, 'init', '-q', '-b', 'main')
  await writeFile(join(path, 'app.js'), 'one\ntwo\n')
  git(path, 'add', '.'); git(path, 'commit', '-qm', 'base')
  await writeFile(join(path, 'app.js'), 'one\nstaged\n'); git(path, 'add', 'app.js')
  await writeFile(join(path, 'app.js'), 'one\nstaged\nworking\n')
  await writeFile(join(path, 'new.txt'), 'hello\nworld\n')
  await writeFile(join(path, '.env'), 'SECRET=1\n')
  await symlink('/etc/hostname', join(path, 'link.txt'))
  const root = { path, projectId: 'p', identity: await readDirectoryIdentity(path, signal) }
  const lookup = (p: string) => p === path ? root : undefined
  const inventory = await projectWorktreeInventory(root, lookup, signal)
  assert.equal(inventory.kind, 'git')
  const id = inventory.kind === 'git' ? inventory.worktreeId : ''
  const diff = (path: string, staged: boolean) => inspectProjectStatus(root, lookup, id, signal, { kind: 'diff', path, staged })

  const staged = await diff('app.js', true)
  assert.equal(staged.kind, 'diff')
  assert.match(staged.kind === 'diff' ? staged.text : '', /-two\n\+staged/)
  const working = await diff('app.js', false)
  assert.match(working.kind === 'diff' ? working.text : '', /\+working/)
  assert.doesNotMatch(working.kind === 'diff' ? working.text : '', /-two/)
  const added = await diff('new.txt', false)
  assert.equal(added.kind === 'diff' ? added.text : '', 'new file new.txt\n@@ -0,0 +1,2 @@\n+hello\n+world')
  assert.deepEqual(await diff('.env', false), { kind: 'unavailable' })
  assert.deepEqual(await diff('../outside', false), { kind: 'unavailable' })
  const linked = await diff('link.txt', false)
  assert.doesNotMatch(JSON.stringify(linked), new RegExp(readFileSync('/etc/hostname', 'utf8').trim() || 'never-empty'))
  assert.equal(git(path, 'diff', '--cached', '--name-only'), 'app.js\n', 'inspection leaves the index alone')
})
