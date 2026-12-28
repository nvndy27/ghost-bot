import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readBranch } from '../apps/desktop/src/state/projectBranch.ts'

const inventory = (branch: string | null, detached = false) => ({ kind: 'git', worktreeId: 'w', worktrees: [
  { worktreeId: 'other', branch: 'feature' }, { worktreeId: 'w', branch, detached }] })
const bridge = (read: () => Promise<unknown>) => { Object.assign(globalThis, { window: { ghostBot: { listProjectWorktrees: read,
  inspectProjectGit: () => Promise.reject(new Error('the branch must not wait for a read of every file')) } } }) }

test('the branch comes from the worktree list alone, also in a repository too large to read in time', async () => {
  bridge(async () => inventory('main'))
  assert.equal(await readBranch('big'), 'main')
  bridge(async () => inventory(null, true))
  assert.equal(await readBranch('loose'), 'Detached HEAD')
  bridge(async () => ({ kind: 'non-git', worktreeId: null }))
  assert.equal(await readBranch('plain'), null)
})

test('a busy moment is waited out, and a failure is asked again instead of being kept', async () => {
  let turn = 0
  bridge(async () => { if (++turn < 5) throw new Error('Project inspection is busy. Try again shortly.'); return inventory('main') })
  assert.equal(await readBranch('busy'), 'main')
  bridge(async () => { throw new Error('gone') })
  assert.equal(await readBranch('failing'), null)
  bridge(async () => inventory('back'))
  assert.equal(await readBranch('failing'), 'back')
})
