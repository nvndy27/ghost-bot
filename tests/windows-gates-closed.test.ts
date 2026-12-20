import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// Source-level guard: #122 must not open provider, shell or project routes by accident.
// It does not replace the hosted Windows run; it only fails when a gate is edited.
const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

test('the Windows offline preview keeps provider adapters, risky routes and non-mock runtime closed', async () => {
  const daemon = await read('apps/daemon/src/index.ts')
  const server = await read('apps/daemon/src/server.ts')
  assert.match(daemon, /process\.platform === 'win32' && \([^)]*runtimeMode !== 'mock'/s)
  assert.match(daemon, /GHOST_SECRET_STORE_MODE !== 'unavailable'/)
  assert.match(server, /if \(process\.platform !== 'win32'\) this\.registerPersistentProviderAdapters\(\)/)
  const blocked = /process\.platform === 'win32' &&\s*\/\^\\\/\(\?:([^)]*)\)/.exec(server)?.[1].split('|') ?? []
  for (const route of ['codex', 'antigravity', 'project-registry', 'terminal', 'workspace-terminal', 'computer-use', 'mcp', 'workspace'])
    assert.ok(blocked.includes(route), `Windows route /${route} must stay blocked`)
})

test('the signed-out Codex preflight never turns on a turn method or API-key status', async () => {
  const preflight = await read('packages/runtime-adapters/codex/windows-codex-auth.ts')
  assert.doesNotMatch(preflight, /['"]turn\/start['"]|apiKey/i)
})
