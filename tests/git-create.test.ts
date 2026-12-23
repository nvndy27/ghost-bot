import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { addWorktree, createRepository, githubOwner, githubRepository, listBranches, removableWorktree } from '../apps/desktop/electron/git-create.ts'

test('a new project gets a repository and a worktree beside it, without running its hooks', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ghost-git-create-')))
  const saved = { ...process.env }
  Object.assign(process.env, { GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.invalid' })
  try {
    const repo = await createRepository(root, 'shop')
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' })
    git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.invalid')
    git('commit', '-q', '--allow-empty', '-m', 'base')
    await writeFile(join(repo, '.git/hooks/post-checkout'), `#!/bin/sh\ntouch ${join(root, 'hook-ran')}\n`, { mode: 0o755 })
    const folder = await addWorktree(repo, 'feat/pay', 'main')
    assert.equal(folder, join(root, 'shop-feat-pay'))
    assert.ok((await listBranches(repo)).includes('feat/pay'))
    await assert.rejects(access(join(root, 'hook-ran')))
    await assert.rejects(addWorktree(repo, '-x'))
    await assert.rejects(addWorktree(repo, 'ok', 'no-such-branch'))
    await assert.rejects(createRepository(root, 'shop'))
    // A Vietnamese branch keeps its name in the folder.
    const second = await addWorktree(repo, 'tính-năng', 'main')
    assert.equal(second, join(root, 'shop-tính-năng'))
    // Removal refuses the main folder and uncommitted work, and keeps the branch.
    await assert.rejects(removableWorktree(repo), /main folder/)
    await writeFile(join(second, 'draft.txt'), 'x')
    await assert.rejects(removableWorktree(second), /uncommitted/)
    await rm(join(second, 'draft.txt'))
    await (await removableWorktree(second))()
    await assert.rejects(access(second))
    assert.ok((await listBranches(repo)).includes('tính-năng'))
  } finally {
    process.env = saved
    await rm(root, { recursive: true, force: true })
  }
})

test('only a GitHub repository address can be downloaded', () => {
  const wanted = { url: 'https://github.com/me/shop.git', name: 'shop' }
  for (const address of ['https://github.com/me/shop', 'https://github.com/me/shop.git', ' me/shop/ ']) assert.deepEqual(githubRepository(address), wanted)
  for (const address of ['https://gitlab.com/me/shop', 'https://github.com.evil.test/me/shop', 'file:///c/shop', 'ext::sh -c x',
    '--upload-pack=x', 'me/..', 'https://github.com/me/shop/tree/main', 'git@github.com:me/shop.git']) assert.equal(githubRepository(address), null)
})

test('only a GitHub origin names an owner', () => {
  assert.equal(githubOwner('https://github.com/nvndy27/ghost-bot.git'), 'nvndy27')
  assert.equal(githubOwner('git@github.com:Q-Anh2610/repo.git\n'), 'Q-Anh2610')
  assert.equal(githubOwner('https://token@github.com/me/x'), 'me')
  assert.equal(githubOwner('https://gitlab.com/me/x'), null)
  assert.equal(githubOwner('https://github.com.evil.test/me/x'), null)
})
