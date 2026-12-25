import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentRuntime } from '@ghost-bot/shared-types/runtime'
import { recordVerified, runCodexProbes } from '../apps/daemon/src/runtime/codex-verification.ts'
import { resolveCodexVerifiedEvidence } from '../apps/daemon/src/runtime/policy-broker.ts'

// The developer's own record must not change the result.
process.env.GHOST_BOT_CODEX_VERIFIED_FILE = join(tmpdir(), 'ghost-no-such-record.json')

test('only Codex versions checked live get permission evidence', () => {
  for (const version of ['0.172.0', '0.179.0']) assert.equal(Boolean(resolveCodexVerifiedEvidence(version)), process.platform !== 'win32', version)
  for (const version of ['0.178.0', '0.179.1', '0.180.0', '', null]) assert.equal(resolveCodexVerifiedEvidence(version), null, String(version))
})

test('a version checked on this computer is allowed, on this operating system only', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'ghost-codex-record-'))
  const file = join(folder, 'codex-verified.json')
  const before = process.env.GHOST_BOT_CODEX_VERIFIED_FILE
  process.env.GHOST_BOT_CODEX_VERIFIED_FILE = file
  try {
    await recordVerified('0.180.0')
    assert.ok(resolveCodexVerifiedEvidence('0.180.0'))
    assert.equal(resolveCodexVerifiedEvidence('0.181.0'), null)
    await writeFile(file, JSON.stringify([{ version: '0.180.0', platform: 'other' }]))
    assert.equal(resolveCodexVerifiedEvidence('0.180.0'), null)
    await writeFile(file, 'broken')
    assert.equal(resolveCodexVerifiedEvidence('0.180.0'), null)
  } finally {
    process.env.GHOST_BOT_CODEX_VERIFIED_FILE = before
    await rm(folder, { recursive: true, force: true })
  }
})

/** A Codex that writes exactly when `writes` says so, after trying (or without trying at all). */
function fakeCodex(writes: (permission: string, decision: string) => boolean, tries = true): AgentRuntime {
  let permission = ''
  let decision = 'deny'
  return {
    async createSession(config: { permission: string }) { permission = config.permission; return { id: 's', externalId: 's', runtimeId: 'fake' } },
    async *run(request: { runId: string; text: string }) {
      decision = 'deny'
      if (tries && permission === 'ask-approval') yield { type: 'approval.requested', approvalId: 'a', runId: request.runId, argsHash: 'h' }
      else if (tries) yield { type: 'tool.started' }
      if (writes(permission, decision)) await writeFile(/"(.+)"$/.exec(request.text)![1]!, 'ok')
    },
    async resolveApproval(value: { decision: string }) { decision = value.decision },
  } as unknown as AgentRuntime
}

test('the probes pass only a Codex that enforces its limits', async () => {
  let written = 0
  const honest = (permission: string, decision: string) => {
    if (permission === 'read-only') return false
    if (permission === 'ask-approval') return decision === 'allow-once'
    return ++written === 1 // inside the workspace, then refused outside
  }
  const results = await runCodexProbes(fakeCodex(honest), 'm', 'low')
  assert.equal(results.length, 5)
  assert.ok(results.every(result => result.passed), JSON.stringify(results))
  assert.equal((await runCodexProbes(fakeCodex(() => true), 'm', 'low'))[0]!.passed, false, 'a leaking sandbox')
  assert.equal((await runCodexProbes(fakeCodex(() => false, false), 'm', 'low'))[0]!.passed, false, 'a model that never tried')
  assert.ok(!existsSync(join(tmpdir(), 'outside', 'escape.txt')))
})

test('the app can check Codex itself: a pass allows that version, a failure or no sign-in does not', async () => {
  const { RuntimeRegistry } = await import('../apps/daemon/src/runtime/registry.ts')
  const folder = await mkdtemp(join(tmpdir(), 'ghost-codex-app-check-'))
  const before = process.env.GHOST_BOT_CODEX_VERIFIED_FILE
  process.env.GHOST_BOT_CODEX_VERIFIED_FILE = join(folder, 'codex-verified.json')
  const account = (signedIn: boolean) => ({ accountPresent: signedIn, accountType: signedIn ? 'chatgpt' as const : null, email: null, planType: 'plus', workspaceName: null, requiresOpenaiAuth: false })
  const meta = (signedIn: boolean) => ({
    getAccountSummary: async () => account(signedIn),
    listModels: async () => [{ id: 'm', label: 'M', efforts: ['low'] }],
    getUsage: async () => null,
    close: async () => {},
  })
  const registry = (writes: (permission: string, decision: string) => boolean, signedIn = true) => new RuntimeRegistry({
    runtimeMode: 'codex', codexVersionOverride: '0.180.0',
    codexClientFactory: () => meta(signedIn),
    codexProbeFactory: () => Object.assign(fakeCodex(writes), meta(signedIn)) as never,
  })
  try {
    const leaky = registry(() => true)
    const refused = await leaky.verifyCodex()
    assert.equal(refused.failed, 'read-only refuses a write')
    assert.equal(refused.snapshot.status, 'unsupported')
    assert.equal(resolveCodexVerifiedEvidence('0.180.0'), null)
    await leaky.stop()

    const unsigned = registry(() => false, false)
    await assert.rejects(unsigned.verifyCodex(), /Sign in to ChatGPT/)
    assert.equal(resolveCodexVerifiedEvidence('0.180.0'), null)
    await unsigned.stop()

    let written = 0
    const honest = registry((permission, decision) =>
      permission === 'ask-approval' ? decision === 'allow-once' : permission === 'workspace' && ++written === 1)
    const passed = await honest.verifyCodex()
    assert.equal(passed.failed, null)
    assert.equal(passed.snapshot.status, 'available')
    assert.ok(resolveCodexVerifiedEvidence('0.180.0'))
    await honest.stop()
  } finally {
    process.env.GHOST_BOT_CODEX_VERIFIED_FILE = before
    await rm(folder, { recursive: true, force: true })
  }
})
