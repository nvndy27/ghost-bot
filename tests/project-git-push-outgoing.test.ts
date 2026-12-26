import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readOutgoing } from '../apps/daemon/src/projects/git-push.ts'

const signal = new AbortController().signal
const git = (cwd: string, ...args: string[]) => execFileSync('git',
  ['-C', cwd, '-c', 'core.hooksPath=' + join(cwd, 'no-hooks'), '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

// #267: a branch the remote does not have yet lists only what the remote default branch lacks.
test('commits to publish leave out what the remote already has', async () => {
  const repo = await mkdtemp(join(tmpdir(), 'ghost-push-outgoing-'))
  try {
    git(repo, 'init', '--initial-branch=main')
    git(repo, 'commit', '--allow-empty', '-m', 'base one')
    git(repo, 'commit', '--allow-empty', '-m', 'base two')
    const main = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'checkout', '-b', 'feature')
    git(repo, 'commit', '--allow-empty', '-m', 'feature one')
    const pushed = git(repo, 'rev-parse', 'HEAD')
    git(repo, 'commit', '--allow-empty', '-m', 'feature two')
    const head = git(repo, 'rev-parse', 'HEAD')

    assert.deepEqual(await readOutgoing(repo, head, { head: null, defaultHead: main }, signal),
      { count: 2, subjects: ['feature two', 'feature one'] }, 'new branch: only its own commits')
    assert.deepEqual(await readOutgoing(repo, head, { head: pushed, defaultHead: main }, signal),
      { count: 1, subjects: ['feature two'] }, 'existing branch: after its remote tip')
    assert.equal(await readOutgoing(repo, head, { head: null, defaultHead: 'f'.repeat(40) }, signal), null,
      'a remote default tip missing here gives no list rather than a wrong count')
    assert.equal(await readOutgoing(repo, head, { head: null, defaultHead: null }, signal), null,
      'no remote default tip: unknown, never the whole history')
    assert.equal(await readOutgoing(repo, head, { head: null, defaultHead: 'not-a-commit' }, signal), null,
      'a remote default tip that is not a commit id: unknown')
    assert.equal(await readOutgoing(repo, head, { head: 'HEAD~5', defaultHead: main }, signal), null,
      'a remote branch tip that is not a commit id: unknown')
  } finally {
    await rm(repo, { recursive: true, force: true })
  }
})
