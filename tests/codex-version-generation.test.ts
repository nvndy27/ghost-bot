import { strict as assert } from 'node:assert'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { CodexMetadataClient } from '../apps/daemon/src/runtime/registry.ts'
import { RuntimeRegistry, detectCodexVersion } from '../apps/daemon/src/runtime/registry.ts'

// Both versions count as checked on this OS, so the registry opens a client on every platform.
const verified = join(mkdtempSync(join(tmpdir(), 'ghost-bot-codex-verified-')), 'codex-verified.json')
writeFileSync(verified, JSON.stringify(['0.172.0', '0.173.0'].map(version => ({ version, platform: process.platform }))))
process.env.GHOST_BOT_CODEX_VERIFIED_FILE = verified

// mock Codex client: signed in, counts closes, can fail its queries and report a running turn.
function fakeClient() {
  const state = { closed: 0, fail: false, running: false }
  const client: CodexMetadataClient & { hasActiveRuns(): boolean } = {
    async getAccountSummary() {
      if (state.fail) throw new Error('account/read timed out')
      return { accountPresent: true, accountType: 'chatgpt', email: 'u@example.invalid', planType: 'plus', workspaceName: null, requiresOpenaiAuth: true }
    },
    async listModels() { return [] },
    async getUsage() { return null },
    async close() { state.closed += 1 },
    hasActiveRuns: () => state.running,
  }
  return { client, state }
}

function registry(versions: (string | null | undefined)[]) {
  const fake = fakeClient()
  let i = 0
  const reg = new RuntimeRegistry({
    runtimeMode: 'codex',
    codexClientFactory: () => fake.client,
    refreshCooldownMs: 0,
    codexVersionProbe: async () => versions[Math.min(i++, versions.length - 1)],
  })
  return { reg, fake }
}

test('a codex that is missing is null, one that does not answer in time is undefined', async () => {
  assert.equal(await detectCodexVersion('ghost-bot-no-such-codex-cli'), null)
  // node needs far more than 1 ms to start, so the probe times out.
  assert.equal(await detectCodexVersion(process.execPath, 1), undefined)
})

test('a slow version check keeps the known version and generation', async () => {
  const { reg, fake } = registry(['0.172.0', undefined])
  await reg.getSnapshot(true)
  const gen = reg.getGeneration()
  const snap = await reg.getSnapshot(true)
  assert.equal(snap.codexVersion, '0.172.0')
  assert.equal(snap.status, 'available')
  assert.equal(reg.getGeneration(), gen)
  assert.equal(fake.state.closed, 0)
})

test('a new Codex version changes only the Codex generation', async () => {
  const { reg } = registry(['0.172.0', '0.173.0'])
  await reg.getSnapshot(true)
  const claude = reg.getGenerationFor('claude-plan')
  const agy = reg.getGenerationFor('antigravity')
  const codex = reg.getGenerationFor('codex')
  await reg.getSnapshot(true)
  assert.notEqual(reg.getGenerationFor('codex'), codex)
  assert.equal(reg.getGenerationFor('claude-plan'), claude)
  assert.equal(reg.getGenerationFor('antigravity'), agy)
})

test('a Codex client that is answering is not closed by a failed refresh or a version change', async () => {
  const { reg, fake } = registry(['0.172.0', '0.173.0'])
  await reg.getSnapshot(true)
  fake.state.running = true
  fake.state.fail = true
  await reg.getSnapshot(true)
  assert.equal(fake.state.closed, 0)
  fake.state.fail = false
  const gen = reg.getGeneration()
  await reg.getSnapshot(true)
  assert.equal(fake.state.closed, 0)
  assert.equal(reg.getGeneration(), gen, 'the running turn keeps its generation')
  // Once idle, the deferred check runs and the new version takes over.
  fake.state.running = false
  const snap = await reg.getSnapshot(true)
  assert.equal(snap.codexVersion, '0.173.0')
  assert.equal(fake.state.closed, 1)
})
