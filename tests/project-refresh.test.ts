import test from 'node:test'
import assert from 'node:assert/strict'
import { refreshProjects } from '../apps/desktop/src/workspace/projectRegistryEvents.ts'

test('a busy daemon does not fail the project list; other errors still do', async () => {
  let calls = 0
  const bridge = (error: string) => ({ listProjects: async () => {
    if (calls++ < 2) throw new Error(error)
    return { projects: [], selectedProjectId: null }
  } }) as never
  await refreshProjects(bridge('Project inspection is busy. Try again shortly.'))
  assert.equal(calls, 3)
  calls = 0
  await assert.rejects(refreshProjects(bridge('Project identity is no longer current.')))
  assert.equal(calls, 1)
})

test('the worktree list is read again while the window shows, and only a change is reported', async (t) => {
  const { watchWorktrees } = await import('../apps/desktop/src/workspace/projectRegistryEvents.ts')
  t.mock.timers.enable({ apis: ['setInterval'] })
  let branch = 'main'
  let shown = true
  let reads = 0
  const seen: string[] = []
  const stop = watchWorktrees(async () => { reads++; if (branch === 'fail') throw new Error('busy'); return { branch } }, { branch: 'main' },
    value => seen.push(value.branch), 10_000, () => shown)
  const tick = async () => { t.mock.timers.tick(10_000); for (let i = 0; i < 5; i++) await Promise.resolve() }
  await tick()
  assert.deepEqual(seen, [])
  branch = 'feature'
  await tick()
  await tick()
  assert.deepEqual(seen, ['feature'])
  shown = false
  branch = 'other'
  await tick()
  assert.equal(reads, 3)
  shown = true
  branch = 'fail'
  await tick()
  assert.deepEqual(seen, ['feature'])
  stop()
  branch = 'last'
  await tick()
  assert.equal(reads, 4)
})

test('a read still running when the watch stops reports nothing', async (t) => {
  const { watchWorktrees } = await import('../apps/desktop/src/workspace/projectRegistryEvents.ts')
  t.mock.timers.enable({ apis: ['setInterval'] })
  let finish: (value: { branch: string }) => void = () => {}
  const seen: string[] = []
  const stop = watchWorktrees(() => new Promise<{ branch: string }>(resolve => { finish = resolve }), { branch: 'main' },
    value => seen.push(value.branch), 10_000, () => true)
  t.mock.timers.tick(10_000)
  stop()
  finish({ branch: 'old-project-branch' })
  for (let i = 0; i < 5; i++) await Promise.resolve()
  assert.deepEqual(seen, [])
})
