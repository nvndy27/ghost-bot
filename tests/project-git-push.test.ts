import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readDirectoryIdentity } from '../apps/daemon/src/projects/directory.ts'
import { createLocalPushFixture, inspectAnonymousGitHubFixture } from '../apps/daemon/src/projects/git-push.ts'

const signal = new AbortController().signal
const git = (cwd: string, ...args: string[]) => execFileSync('/usr/bin/git',
  ['-C', cwd, '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], {
    env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C' },
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

test('push publishes only the reviewed feature ref and rejects stale, protected, and hostile targets', { skip: process.platform !== 'linux' || !process.getuid?.() }, async t => {
  const base = await mkdtemp(join(tmpdir(), 'ghost-push-test-'))
  try {
    const checkout = join(base, 'repo')
    const bare = join(base, 'remote.git')
    git(base, 'init', '--initial-branch=main', '--object-format=sha1', checkout)
    git(base, 'init', '--bare', '--initial-branch=main', '--object-format=sha1', bare)
    git(checkout, 'commit', '--allow-empty', '-m', 'base')
    git(checkout, 'push', bare, 'refs/heads/main:refs/heads/main')
    git(checkout, 'remote', 'add', 'origin', 'https://github.com/example/project')
    const root = { path: checkout, projectId: 'test', identity: await readDirectoryIdentity(checkout, signal) }
    const engine = await createLocalPushFixture(bare)
    git(checkout, 'checkout', '-b', 'feature/safe')
    git(checkout, 'commit', '--allow-empty', '-m', 'feature')
    const expected = git(checkout, 'rev-parse', 'HEAD')
    git(checkout, 'tag', 'do-not-push')
    const first = await engine.inspect(root, signal).catch(error => {
      if (process.env.GHOST_BOT_REQUIRE_GIT_SANDBOX !== '1' && String(error).includes('isolated Git runtime')) {
        t.skip('Requires the isolated Linux Git runtime.')
        return null
      }
      throw error
    })
    if (!first) return
    assert.equal(first.remote, 'https://github.com/example/project.git')
    assert.equal(first.head, expected)
    assert.equal(first.remoteHead, null)
    assert.deepEqual(first.outgoing, { count: 1, subjects: ['feature'] }, 'the remote already has base on main (#267)')
    git(checkout, 'checkout', 'main')
    await assert.rejects(engine.inspect(root, signal), /feature branch/)
    git(checkout, 'checkout', 'feature/safe')

    await engine.apply(root, first.revision, signal)
    assert.equal(git(bare, 'rev-parse', 'refs/heads/feature/safe'), expected)
    assert.equal(git(bare, 'tag'), '')
    assert.equal(git(bare, 'log', '-1', '--format=%s', 'refs/heads/main'), 'base')
    await assert.rejects(engine.apply(root, first.revision, signal), /changed/)
    const updated = await engine.inspect(root, signal)
    git(checkout, 'commit', '--allow-empty', '-m', 'unreviewed')
    await assert.rejects(engine.apply(root, updated.revision, signal), /changed/)
    assert.equal(git(bare, 'rev-parse', 'refs/heads/feature/safe'), expected)

    // If the remote advances to a different ancestor between preview and the
    // push handshake, ordinary fast-forward checks alone would still allow it.
    const intermediate = git(checkout, 'rev-parse', 'HEAD')
    git(checkout, 'commit', '--allow-empty', '-m', 'reviewed tip after intermediate')
    const race = await createLocalPushFixture(bare, () => {
      git(checkout, 'push', bare, intermediate + ':refs/heads/feature/safe')
    })
    const approval = await race.inspect(root, signal)
    await assert.rejects(race.apply(root, approval.revision, signal), /refused or interrupted/)
    assert.equal(git(bare, 'rev-parse', 'refs/heads/feature/safe'), intermediate)

    git(bare, 'symbolic-ref', 'HEAD', 'refs/heads/feature/safe')
    await assert.rejects(engine.inspect(root, signal), /default branch/)
    git(bare, 'symbolic-ref', 'HEAD', 'refs/heads/main')
    const marker = join(base, 'hostile-hook-ran')
    const hookPath = join(checkout, '.git/hooks/pre-push')
    await writeFile(hookPath, '#!/bin/sh\ntouch ' + marker + '\nexit 1\n', { mode: 0o700 })
    await assert.rejects(engine.inspect(root, signal), /pre-push hook/)
    await rm(hookPath)
    git(checkout, 'config', 'core.hooksPath', '/tmp/elsewhere')
    await assert.rejects(engine.inspect(root, signal), /custom hook/)
    git(checkout, 'config', '--unset', 'core.hooksPath')
    git(checkout, 'config', 'include.path', '/tmp/never-read-my-configuration')
    await assert.rejects(engine.inspect(root, signal), /included Git configuration/)
    git(checkout, 'config', '--unset', 'include.path')
    git(checkout, 'remote', 'set-url', '--push', 'origin', 'https://github.com/other/project')
    await assert.rejects(engine.inspect(root, signal), /override/)
    git(checkout, 'config', '--unset', 'remote.origin.pushurl')
    git(checkout, 'remote', 'set-url', 'origin', 'file://' + bare)
    await assert.rejects(engine.inspect(root, signal), /HTTPS github.com/)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('opt-in anonymous GitHub HTTPS probe verifies the public remote HEAD without writing', {
  skip: process.env.GHOST_BOT_GIT_HTTPS_SMOKE !== '1',
}, async () => {
  const path = await mkdtemp(join(tmpdir(), 'ghost-push-test-'))
  try {
    git(path, 'init', '--initial-branch=fixture-ghost-bot-probe-only', '--object-format=sha1')
    git(path, 'commit', '--allow-empty', '-m', 'fixture no push')
    git(path, 'remote', 'add', 'origin', 'https://github.com/octocat/Hello-World')
    const root = { path, projectId: 'test', identity: await readDirectoryIdentity(path, signal) }
    const result = await inspectAnonymousGitHubFixture(root, signal)
    assert.equal(result.remote, 'https://github.com/octocat/Hello-World.git')
    assert.equal(result.branch, 'fixture-ghost-bot-probe-only')
    assert.equal(result.remoteHead, null)
  } finally {
    await rm(path, { recursive: true, force: true })
  }
})
