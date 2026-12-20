import assert from 'node:assert/strict'
import test from 'node:test'
import { antigravityTerminalArgs, antigravityTerminalEnv } from '../apps/desktop/electron/antigravity-terminal.ts'
import { subscriptionRoutes } from '../apps/desktop/src/components/accounts/subscriptionRoutes.ts'

test('Antigravity handoff passes only literal argv, no project prompt or shell', () => {
  const args = antigravityTerminalArgs('/tmp/a path', '/home/user/.local/bin/agy')
  assert.equal(args[3], '/tmp/a path')
  assert.deepEqual(args.slice(args.indexOf('--') + 1), [
    '/home/user/.local/bin/agy', '--sandbox', '--mode', 'plan',
  ])
})

test('Antigravity handoff retains desktop sign-in but strips billing and Ghost Bot credentials', () => {
  const env = antigravityTerminalEnv({
    WAYLAND_DISPLAY: 'wayland-1',
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1/bus',
    GEMINI_API_KEY: 'fake',
    GOOGLE_API_KEY: 'fake',
    AGY_ADC_AUTH: 'true',
    GOOGLE_APPLICATION_CREDENTIALS: '/secret',
    GOOGLE_CLOUD_PROJECT: 'fake',
    GHOST_BOT_DAEMON_TOKEN: 'fake',
    LD_PRELOAD: '/untrusted',
    NODE_OPTIONS: '--require /untrusted',
  }, '/home/user')
  assert.deepEqual(env, {
    WAYLAND_DISPLAY: 'wayland-1',
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1/bus',
    HOME: '/home/user',
    PATH: '/home/user/.local/bin:/usr/local/bin:/usr/bin:/bin',
  })
})

test('subscription setup routes use official personal account commands and send Claude plans to Ghost Terminal', () => {
  assert.equal(subscriptionRoutes[0].signIn, 'claude auth login --claudeai')
  assert.equal(subscriptionRoutes[1].signIn, 'agy acp --login')
  assert.match(subscriptionRoutes[0].detail, /official Claude Code CLI\. In Ghost Terminal/)
})
