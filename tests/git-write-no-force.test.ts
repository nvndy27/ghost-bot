import assert from 'node:assert/strict'
import test from 'node:test'
import { GitWriteRequest } from '../packages/shared-types/project-registry.ts'

const base = { projectId: crypto.randomUUID(), worktreeId: 'a'.repeat(64) }

test('the Git write schema has no way to ask for a force push or a refspec', () => {
  for (const action of [
    { kind: 'push', force: true }, { kind: 'push', remote: 'origin' }, { kind: 'push', refspec: '+main:main' },
    { kind: 'force-push' }, { kind: 'push', 'force-with-lease': true },
  ]) assert.equal(GitWriteRequest.safeParse({ ...base, action }).success, false, JSON.stringify(action))
})

test('a plain push request is still accepted (control for the rejections above)', () => {
  assert.equal(GitWriteRequest.safeParse({ ...base, action: { kind: 'push' } }).success, true)
})
