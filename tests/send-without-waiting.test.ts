import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunOrchestrator } from '../apps/daemon/src/execution/orchestrator.ts'
import type { CodexMetadataClient } from '../apps/daemon/src/runtime/registry.ts'
import { RuntimeRegistry } from '../apps/daemon/src/runtime/registry.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'

const verified = join(mkdtempSync(join(tmpdir(), 'ghost-bot-codex-verified-')), 'codex-verified.json')
writeFileSync(verified, JSON.stringify([{ version: '0.172.0', platform: process.platform }]))
process.env.GHOST_BOT_CODEX_VERIFIED_FILE = verified

test('sending to Codex does not wait for an old snapshot to be fetched again', async () => {
  let usageDelayMs = 0
  let accountReads = 0
  // mock Codex client whose plan-usage query can be made slow, like a network call.
  const client: CodexMetadataClient = {
    async getAccountSummary() {
      accountReads += 1
      return { accountPresent: true, accountType: 'chatgpt', email: 'u@example.invalid', planType: 'plus', workspaceName: null, requiresOpenaiAuth: true }
    },
    async listModels() { return [] },
    async getUsage() { await new Promise(r => setTimeout(r, usageDelayMs)); return null },
    async close() {},
    async createSession() { throw new Error('unused') },
    async resumeSession() { throw new Error('unused') },
    async *run() {},
    async cancel() {},
  }
  const reg = new RuntimeRegistry({ runtimeMode: 'codex', codexVersionOverride: '0.172.0', codexClientFactory: () => client, cacheTtlMs: 1 })
  try {
    await reg.getSnapshot(false)
    usageDelayMs = 20_000
    await new Promise(r => setTimeout(r, 5))
    const before = accountReads
    const started = Date.now()
    const exec = await reg.getExecutionAdapter()
    assert.ok(Date.now() - started < 1000, 'the cached snapshot is used while a fresh one is fetched')
    assert.equal(exec.snapshot.status, 'available')
    assert.ok(accountReads > before, 'the signed-in account is still checked before the run')
  } finally {
    await reg.stop()
  }
})

test('two starts with one idempotency key make one run, also while Codex is still being checked', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gb-start-twice-'))
  const db = await openGhostBotDatabase(dir)
  // mock Codex client: the account check takes a moment, which is when a second click or a retry arrives.
  const client: CodexMetadataClient = {
    async getAccountSummary() {
      await new Promise(r => setTimeout(r, 50))
      return { accountPresent: true, accountType: 'chatgpt', email: 'u@example.invalid', planType: 'plus', workspaceName: null, requiresOpenaiAuth: true }
    },
    async listModels() {
      return [{ id: 'gpt-5-codex', label: 'GPT-5 Codex', efforts: ['medium'], permissionModes: ['read-only'], supportsTools: true, supportsAttachments: false }]
    },
    async getUsage() { return null },
    async close() {},
    async createSession() { return { id: 's', externalId: 'thr-1', runtimeId: 'codex' } },
    async resumeSession() { return { id: 's', externalId: 'thr-1', runtimeId: 'codex' } },
    async *run() {},
    async cancel() {},
  }
  const registry = new RuntimeRegistry({ runtimeMode: 'codex', codexVersionOverride: '0.172.0', codexClientFactory: () => client })
  const orchestrator = new RunOrchestrator(db, { runtimeRegistry: registry })
  try {
    seedInitialBotsIfNeeded(db)
    db.sqlite.prepare(`UPDATE agents SET runtime_id = 'codex', model_id = 'gpt-5-codex', effort = 'medium', permission_mode = 'read-only', workspace_path = ? WHERE id = 'chief'`).run(dir)
    const session = new SessionRepository(db).createSession({ agentId: 'chief', title: 'Twice' })
    const input = { sessionId: session.id, idempotencyKey: 'same-key', text: 'hello' }
    const [a, b] = await Promise.all([orchestrator.startRun(input), orchestrator.startRun(input)])
    assert.equal(a.run.id, b.run.id)
    const runs = db.sqlite.prepare('SELECT COUNT(*) AS n FROM runs WHERE session_id = ?').get(session.id) as { n: number }
    assert.equal(runs.n, 1)
  } finally {
    await orchestrator.stop()
    await registry.stop()
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

test('a start that timed out is asked again once, and other errors are not', async () => {
  const { askAgainOnTimeout, DAEMON_TIMEOUT } = await import('../apps/desktop/electron/daemon-request.ts')
  let asks = 0
  const run = await askAgainOnTimeout(async () => {
    asks += 1
    if (asks === 1) throw new Error(DAEMON_TIMEOUT)
    return 'run-1'
  })
  assert.deepEqual([run, asks], ['run-1', 2])
  asks = 0
  await assert.rejects(askAgainOnTimeout(async () => { asks += 1; throw new Error('Session busy') }), /Session busy/)
  assert.equal(asks, 1)
})
