import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveShellPreference } from '../apps/desktop/electron/terminal-shell-preference.ts'
import { ShellPreference, ShellProfile } from '../packages/shared-types/terminal-fixture.ts'

test('maps the login shell to a built-in profile without treating it as a command', () => {
  assert.equal(resolveShellPreference('system', '/usr/bin/fish'), 'fish')
  assert.equal(resolveShellPreference('system', '/bin/fish'), 'fish')
  for (const entry of ['/usr/bin/zsh', '/tmp/fish', '/usr/bin/fish -l', '/bin/bash', null]) {
    assert.equal(resolveShellPreference('system', entry), 'bash')
  }
  assert.equal(resolveShellPreference('bash', '/usr/bin/fish'), 'bash')
  assert.equal(resolveShellPreference('fish', '/bin/bash'), 'fish')
  assert.equal(ShellPreference.safeParse('system').success, true)
  assert.equal(ShellProfile.safeParse('system').success, false)
})
