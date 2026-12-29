import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keepForPerson, PAUSE_FIRST, personOnly } from '../apps/desktop/electron/person-only.ts'
import { IPC_CHANNELS } from '../packages/shared-types/ipc.ts'

test('a bot that uses Ghost Bot cannot approve, raise a permission, sign in or let a program run', () => {
  const kept = Object.values(IPC_CHANNELS).filter(channel => personOnly(channel, {}))
  for (const channel of ['ghost:runs:resolve-approval', 'ghost:terminal:commands:resolve', 'ghost:mcp:servers:register', 'ghost:mcp:servers:secrets:set',
    'ghost:claude:credential:set', 'ghost:gemini:auth:set', 'ghost:skills:approve-trust', 'ghost:computer-use:approval-resolve']) assert.ok(kept.includes(channel as never), channel)
  for (const channel of ['ghost:permissions:set', 'ghost:accounts:sign-in', 'ghost:project-registry:authorize-shell']) assert.ok(personOnly(channel, {}), channel)
  assert.equal(personOnly('ghost:bots:update', { id: 'b', patch: { permission: 'full-access' } }), true)
  assert.equal(personOnly('ghost:bots:create', { name: 'x', permission: 'auto' }), true)
  assert.equal(personOnly('ghost:settings:update', { permissions: { defaultPermissionMode: 'auto' } }), true)
  assert.equal(personOnly('ghost:desktop-control:command', { command: 'step', decision: 'allow-once' }), true)
})

test('what a bot is asked to do in Ghost Bot goes on working', () => {
  for (const channel of ['ghost:runs:start', 'ghost:sessions:create', 'ghost:project-registry:select', 'ghost:accounts:list', 'ghost:mcp:servers:list', 'ghost:workspace:read-file']) {
    assert.equal(personOnly(channel, {}), false, channel)
  }
  assert.equal(personOnly('ghost:bots:update', { id: 'b', patch: { name: 'New name' } }), false)
  assert.equal(personOnly('ghost:bots:create', { name: 'x', permission: 'ask-approval' }), false)
  assert.equal(personOnly('ghost:settings:update', { appearance: { theme: 'dark' } }), false)
  assert.equal(personOnly('ghost:desktop-control:command', { command: 'stop' }), false)
})

test('only while the bot is in that window', async () => {
  const handlers = new Map<string, (event: never, ...args: unknown[]) => unknown>()
  const ipc = { handle: (channel: string, listener: never) => { handlers.set(channel, listener) } }
  let busy = true
  keepForPerson(ipc as never, () => busy)
  ipc.handle('ghost:permissions:set', ((_event: unknown, value: unknown) => value) as never)
  const set = () => handlers.get('ghost:permissions:set')!({} as never, 'ask')
  assert.throws(set, { message: PAUSE_FIRST })
  busy = false
  assert.equal(set(), 'ask')
})
