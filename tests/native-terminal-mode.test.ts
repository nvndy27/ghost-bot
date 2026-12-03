import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nativeTerminalDaemonProfileAllowed, nativeTerminalModeAllowed } from '../packages/shared-types/native-terminal-policy.ts'

test('ordinary terminal needs explicit additional approval; legacy approval is review-only', () => {
  assert.equal(nativeTerminalModeAllowed('daily', null), false)
  assert.equal(nativeTerminalModeAllowed('daily', { dailyProfile: false }), false)
  assert.equal(nativeTerminalModeAllowed('review', { dailyProfile: false }), true)
  assert.equal(nativeTerminalModeAllowed('daily', { dailyProfile: true }), true)
  assert.equal(nativeTerminalModeAllowed(undefined, { dailyProfile: true }), false)
})

const daily = { mode: 'daily', approved: { dailyProfile: true }, unixSocket: true, portConfigured: false,
  fixture: false, runtime: 'codex', isolatedData: false, secretsUnavailable: false } as const

test('daemon daily terminal fails closed for fixtures, ports, missing approval or wrong profile', () => {
  assert.equal(nativeTerminalDaemonProfileAllowed(daily), true)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...daily, secretsUnavailable: true }), true)
  for (const bad of [{ approved: null }, { approved: { dailyProfile: false } }, { unixSocket: false },
    { portConfigured: true }, { fixture: true }, { runtime: 'mock' as const }, { isolatedData: true },
    { mode: 'unknown' }, { mode: 'review' }]) {
    assert.equal(nativeTerminalDaemonProfileAllowed({ ...daily, ...bad }), false, JSON.stringify(bad))
  }
})

test('daemon still requires isolated data, disabled secrets and mock runtime for review', () => {
  const review = { ...daily, mode: 'review', approved: { dailyProfile: false }, runtime: 'mock',
    isolatedData: true, secretsUnavailable: true } as const
  assert.equal(nativeTerminalDaemonProfileAllowed(review), true)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, runtime: 'codex' }), false)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, isolatedData: false }), false)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, secretsUnavailable: false }), false)
  assert.equal(nativeTerminalDaemonProfileAllowed({ ...review, fixture: true }), false)
})
