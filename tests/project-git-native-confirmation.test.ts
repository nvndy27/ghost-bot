import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { registerProjectHandlers } from '../apps/desktop/electron/project-registry.ts'

test('push consumes a daemon ticket only after native confirmation on the same navigation', async () => {
  const handlers = new Map<string, (event: never, body: unknown) => Promise<unknown>>()
  const ticket = {
    id: randomUUID(), folder: '/disposable', operation: 'push', branch: 'feature/local', head: 'a'.repeat(40),
    remote: 'https://github.com/example/disposable.git', remoteHead: 'b'.repeat(40), description: 'Exact checked ref',
  }
  const calls: string[] = []
  let epoch = 0
  let approve = false
  let navigate = false
  registerProjectHandlers({
    handle: (key, listener) => handlers.set(key, listener),
    authorized: () => true, epoch: () => epoch,
    window: () => ({ isDestroyed: () => false, isFocused: () => true }) as never,
    choose: async () => ({ canceled: true, filePaths: [] }),
    consent: async () => ({ response: 0, checkboxChecked: false }),
    confirmGitWrite: async (_window, plan) => {
      assert.deepEqual(plan, ticket)
      if (navigate) epoch++
      return { response: approve ? 1 : 0, checkboxChecked: false }
    },
    query: async (path, schema, options) => {
      const name = path.split('/').at(-1)!
      calls.push(name)
      if (name === 'prepare-write') return schema.parse(ticket)
      assert.deepEqual(options.body, { id: ticket.id })
      return schema.parse(name === 'apply-write' ? 'done' : null)
    },
  })
  const call = (body: unknown) => handlers.get('ghost:project-registry:git:write')!(undefined as never, body)
  const input = { projectId: randomUUID(), worktreeId: 'c'.repeat(64), action: { kind: 'push' } }
  await assert.rejects(call({ ...input, action: { kind: 'push', remote: 'https://unapproved.invalid' } }))
  assert.deepEqual(calls, [])
  assert.equal(await call(input), 'cancelled')
  assert.deepEqual(calls.splice(0), ['prepare-write', 'cancel-write'])
  approve = true
  navigate = true
  await assert.rejects(call(input), /stale/)
  assert.deepEqual(calls.splice(0), ['prepare-write', 'cancel-write'])
  navigate = false
  assert.equal(await call(input), 'done')
  assert.deepEqual(calls, ['prepare-write', 'apply-write', 'cancel-write'])
})

test('staging or unstaging one file applies its ticket without the native box', async () => {
  const handlers = new Map<string, (event: never, body: unknown) => Promise<unknown>>()
  const calls: string[] = []
  let asked = 0
  registerProjectHandlers({
    handle: (key, listener) => handlers.set(key, listener),
    authorized: () => true, epoch: () => 0,
    window: () => ({ isDestroyed: () => false, isFocused: () => true }) as never,
    choose: async () => ({ canceled: true, filePaths: [] }),
    consent: async () => ({ response: 0, checkboxChecked: false }),
    confirmGitWrite: async () => { asked++; return { response: 0, checkboxChecked: false } },
    query: async (path, schema, options) => {
      const name = path.split('/').at(-1)!
      calls.push(name)
      const kind = (options.body as { action?: { kind: string } }).action?.kind ?? 'stage'
      if (name === 'prepare-write') return schema.parse({ id: randomUUID(), folder: '/disposable', operation: kind, branch: null, head: null, description: 'One file' })
      return schema.parse(name === 'apply-write' ? 'done' : null)
    },
  })
  const call = (body: unknown) => handlers.get('ghost:project-registry:git:write')!(undefined as never, body)
  const base = { projectId: randomUUID(), worktreeId: 'c'.repeat(64) }
  for (const kind of ['stage', 'unstage']) {
    assert.equal(await call({ ...base, action: { kind, path: 'src/a.ts', revision: 'd'.repeat(64) } }), 'done')
  }
  assert.equal(asked, 0)
  assert.deepEqual(calls, ['prepare-write', 'apply-write', 'cancel-write', 'prepare-write', 'apply-write', 'cancel-write'])
})

test('add opens the chooser in the registered folder named by id, never a renderer path', async () => {
  const handlers = new Map<string, (event: never, body: unknown) => Promise<unknown>>()
  const projectId = randomUUID()
  const opened: unknown[] = []
  registerProjectHandlers({
    handle: (key, listener) => handlers.set(key, listener),
    authorized: () => true, epoch: () => 0,
    window: () => ({ isDestroyed: () => false, isFocused: () => true }) as never,
    choose: async (_window, path, purpose) => { opened.push([path, purpose]); return { canceled: true, filePaths: [] } },
    consent: async () => ({ response: 0, checkboxChecked: false }),
    query: async () => ({ projects: [{ projectId, path: '/disposable/parent' }] }) as never,
  })
  const add = (body: unknown) => handlers.get('ghost:project-registry:add')!(undefined as never, body)
  await add({ near: projectId })
  await add({})
  await assert.rejects(add({ path: '/etc' }))
  assert.deepEqual(opened, [['/disposable/parent', 'add'], [undefined, 'add']])
})

test('opening a worktree waits for a turn while panels are being read, and gives up on any other refusal', async () => {
  const handlers = new Map<string, (event: never, body: unknown) => Promise<unknown>>()
  const [projectId, opened, worktreeId] = [randomUUID(), randomUUID(), 'c'.repeat(64)]
  const calls: string[] = []
  let refusals = ['Project inspection is busy. Try again shortly.', 'Project inspection is busy. Try again shortly.']
  registerProjectHandlers({
    handle: (key, listener) => handlers.set(key, listener),
    authorized: () => true, epoch: () => 0,
    window: () => null,
    choose: async () => ({ canceled: true, filePaths: [] }),
    consent: async () => ({ response: 0, checkboxChecked: false }),
    query: async (path, schema) => {
      calls.push(path.split('/').at(-1)!)
      const refusal = refusals.shift()
      if (refusal) throw new Error(refusal)
      return schema.parse(path.endsWith('worktrees')
        ? { kind: 'git', repositoryId: 'd'.repeat(64), worktreeId, worktrees: [{ worktreeId, kind: 'linked', path: '/disposable', branch: 'main', detached: false, locked: false,
          availability: 'not-registered', projectId: null }] }
        : { projectId: opened, duplicate: false })
    },
  })
  const open = () => handlers.get('ghost:project-registry:open-worktree')!(undefined as never, { projectId, worktreeId })
  assert.deepEqual(await open(), { projectId: opened, duplicate: false })
  assert.deepEqual(calls.splice(0), ['worktrees', 'worktrees', 'worktrees', 'register-selected'])
  refusals = ['Project is not registered.']
  await assert.rejects(open(), /not registered/)
  assert.deepEqual(calls, ['worktrees'])
})
