import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nativeTerminalDaemonProfileAllowed, readNativeTerminalInstall } from '../packages/shared-types/native-terminal-policy.ts'

const daily = { mode: 'daily', installed: true, unixSocket: true, portConfigured: false,
  fixture: false, runtime: 'codex', isolatedData: false, secretsUnavailable: false } as const

test('daemon daily terminal fails closed for fixtures, ports, missing package or wrong profile', () => {
  assert.equal(nativeTerminalDaemonProfileAllowed(daily), true)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...daily, secretsUnavailable: true }), true)
  for (const bad of [{ installed: false }, { unixSocket: false },
    { portConfigured: true }, { fixture: true }, { runtime: 'mock' as const }, { isolatedData: true },
    { mode: 'unknown' }, { mode: 'review' }]) {
    assert.equal(nativeTerminalDaemonProfileAllowed({ ...daily, ...bad }), false, JSON.stringify(bad))
  }
})

test('daemon still requires isolated data, disabled secrets and mock runtime for review', () => {
  const review = { ...daily, mode: 'review', runtime: 'mock',
    isolatedData: true, secretsUnavailable: true } as const
  assert.equal(nativeTerminalDaemonProfileAllowed(review), true)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, runtime: 'codex' }), false)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, isolatedData: false }), false)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, secretsUnavailable: false }), false)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, fixture: true }), false)
})

test('only the installed system package can start embedded shells', () => {
  assert.equal(readNativeTerminalInstall(), null)
})
