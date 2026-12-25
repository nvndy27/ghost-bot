import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// The RPM spec sets AutoReqProv: no, so nothing is added automatically. Code that runs /usr/bin/bwrap
// (Git, PDF and Computer Use sandboxes) and /usr/bin/node (sandboxed Computer Use workers) needs both
// declared by hand (#3). If bwrap is missing the code fails closed; the package must not hide that by omission.
const script = readFileSync(new URL('../apps/desktop/scripts/build-rpm.mjs', import.meta.url), 'utf8')

test('the RPM spec turns automatic dependency generation off, so declarations are the only source', () => {
  assert.match(script, /'AutoReqProv: no'/)
})

test('the RPM requires bubblewrap and the host node executable', () => {
  const base = script.split('\n').find(line => /'Requires: gtk3,/.test(line))
  assert.ok(base, 'base Requires line not found')
  const needs = base.replace(/^.*'Requires:\s*/, '').replace(/',?\s*$/, '').split(',').map(item => item.trim())
  assert.ok(needs.includes('bubblewrap'), 'bubblewrap must be required')
  assert.ok(needs.includes('/usr/bin/node'), '/usr/bin/node must be required')
})

function declared(kind: 'Requires' | 'Recommends') {
  return script.split('\n')
    .filter(line => new RegExp(`^\\s*'${kind}: `).test(line))
    .flatMap(line => line.replace(new RegExp(`^.*'${kind}:\\s*`), '').replace(/',?\s*$/, '').split(','))
    .map(item => item.trim())
}

test('the RPM requires the Git programs the sandboxed Git code runs', () => {
  const needs = declared('Requires')
  assert.ok(needs.includes('git-core'), 'git-core must be required')
  assert.ok(needs.includes('util-linux'), 'util-linux (prlimit) must be required')
})

test('the optional-feature programs are recommended, not required', () => {
  const wanted = ['poppler-utils', 'gh', 'libsecret', 'xdg-dbus-proxy']
  const recommends = declared('Recommends')
  const needs = declared('Requires')
  for (const name of wanted) {
    assert.ok(recommends.includes(name), `${name} must be recommended`)
    assert.ok(!needs.includes(name), `${name} must not be a hard requirement`)
  }
})

test('the code that needs those programs still names the paths the package provides and fails closed', () => {
  const browser = readFileSync(new URL('../packages/computer-use/src/browser/bwrap-browser-worker.ts', import.meta.url), 'utf8')
  assert.match(browser, /'\/usr\/bin\/node'/)
  assert.match(browser, /'\/usr\/bin\/bwrap'/)
  assert.match(browser, /BACKEND_FAILED/)
})

test('the RPM file and its spec take the version from package.json', () => {
  assert.match(script, /'Name: ghost-bot-v02-dev',\n\s*`Version: \$\{version\}`,/)
  assert.doesNotMatch(script, /\b0\.2\.\d+/, 'a version written here goes stale at the next release')
})
