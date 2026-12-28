import test from 'node:test'
import assert from 'node:assert/strict'
import { readAgain, readWorktrees, refreshProjects } from '../apps/desktop/src/workspace/projectRegistryEvents.ts'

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

test('at a start the worktree list waits while terminals keep the daemon busy; other errors still show at once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let calls = 0
  const from = Date.now()
  const read = async () => { calls++; if (Date.now() - from < 20_000) throw new Error('Project inspection is busy. Try again shortly.'); return 'list' }
  let list: string | undefined, failed: unknown
  const signal = new AbortController().signal
  void readWorktrees(read, signal).then(value => { list = value }, error => { failed = error })
  for (let at = 0; at < 300 && !list && !failed; at++) { t.mock.timers.tick(100); await new Promise(done => setImmediate(done)) }
  assert.deepEqual([list, failed], ['list', undefined])
  calls = 0
  await assert.rejects(readWorktrees(async () => { calls++; throw new Error('Project directory is unavailable or unsupported.') }, signal))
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

test('a file read while it is written is tried again, then given up; nothing is read for a closed view', async () => {
  let calls = 0
  const failing = (times: number) => async () => { if (calls++ < times) throw new Error('changed'); return 'diff' }
  assert.equal(await readAgain(failing(2), () => true, [1, 1]), 'diff')
  calls = 0
  await assert.rejects(readAgain(failing(9), () => true, [1, 1]), /changed/)
  assert.equal(calls, 3)
  calls = 0
  await assert.rejects(readAgain(failing(9), () => false, [1, 1]), /changed/)
  assert.equal(calls, 1)
})
