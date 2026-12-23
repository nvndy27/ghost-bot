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
