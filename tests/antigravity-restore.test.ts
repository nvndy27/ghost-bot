import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { AntigravityRestore, mayRestoreAntigravity, rememberAntigravityConnection } from '../apps/daemon/src/runtime/antigravity-restore.ts'

test('remembers only a connection bit in this profile across database restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-agy-restore-'))
  try {
    const first = await openGhostBotDatabase(dir)
    try {
      assert.equal(mayRestoreAntigravity(first), false)
      rememberAntigravityConnection(first)
    } finally { first.sqlite.close() }
    const second = await openGhostBotDatabase(dir)
    try {
      assert.equal(mayRestoreAntigravity(second), true)
      const row = second.sqlite.prepare("SELECT value_json FROM settings WHERE key = 'provider.antigravity.reconnect.v1'").get()
      assert.equal(row?.value_json, 'true')
    } finally { second.sqlite.close() }
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('never probes before opt-in, joins parallel callers, and does not auto-retry a failed metadata result', async () => {
  let enabled = false
  let calls = 0
  let release!: (result: string) => void
  const restore = new AntigravityRestore<string>(() => enabled, () => {
    calls++
    return new Promise(resolve => { release = resolve })
  })
  assert.equal(await restore.restore(() => 'offline'), 'offline')
  assert.equal(calls, 0)
  enabled = true
  const a = restore.restore(() => 'offline')
  const b = restore.restore(() => 'offline')
  assert.equal(calls, 1)
  release('sign-in-required')
  assert.deepEqual(await Promise.all([a, b]), ['sign-in-required', 'sign-in-required'])
  assert.equal(await restore.restore(() => 'sign-in-required'), 'sign-in-required')
  assert.equal(calls, 1)
})

test('explicit connection consumes the automatic startup attempt', async () => {
  const restore = new AntigravityRestore<string>(() => true, async () => assert.fail('unexpected second probe'))
  restore.markExplicitConnection()
  assert.equal(await restore.restore(() => 'connected'), 'connected')
})
