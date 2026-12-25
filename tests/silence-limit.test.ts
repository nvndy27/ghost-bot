import assert from 'node:assert/strict'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { silenceLimit, silenceMs } from '../packages/runtime-adapters/host-cli.ts'
import { ClaudePlanCliAdapter } from '../packages/runtime-adapters/claude/claude-plan-cli.ts'

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

test('a reply that keeps showing signs of life is never cut, a silent one is', async () => {
  let cut = 0
  const limit = silenceLimit(150, () => { cut++ })
  for (let i = 0; i < 6; i++) { await wait(60); limit.touch() } // 360 ms in all, never 150 ms quiet
  assert.equal(cut, 0)
  await wait(220)
  assert.equal(cut, 1)
  assert.equal(limit.fired(), true)
})

test('waiting for the person to approve does not count as silence', async () => {
  let cut = 0
  const limit = silenceLimit(100, () => { cut++ })
  limit.pause()
  await wait(250)
  assert.equal(cut, 0)
  limit.touch()
  limit.clear()
})

// mock Claude CLI that writes for longer than the limit, a little at a time, or stops writing
async function slowClaude(lines: Array<[number, object]>) {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-slow-claude-'))
  const bin = join(dir, 'claude')
  await writeFile(bin, `#!/usr/bin/env node
if (process.argv[2] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' })); process.exit(0) }
process.stdin.resume()
const lines = ${JSON.stringify(lines)}
let at = 0
for (const [delay, line] of lines) { at += delay; setTimeout(() => console.log(JSON.stringify(line)), at) }
setTimeout(() => process.exit(0), at + 50)
`)
  await chmod(bin, 0o755)
  return { dir, bin }
}

async function claudeTurn(lines: Array<[number, object]>) {
  const fake = await slowClaude(lines)
  const before = silenceMs.reading
  silenceMs.reading = 400
  try {
    const adapter = new ClaudePlanCliAdapter(fake.bin, '/home/someone')
    await adapter.connect()
    const session = await adapter.createSession({ agentId: 'a', accountId: 'x', modelId: 'sonnet', effort: 'low', permission: 'read-only', workspace: '/tmp', instructions: '' })
    const events = []
    for await (const e of adapter.run({ runId: 'r', session, text: 'hi' })) events.push(e)
    return events
  } finally {
    silenceMs.reading = before
    await rm(fake.dir, { recursive: true, force: true })
  }
}

const init = { type: 'system', subtype: 'init', apiKeySource: 'none' }
const text = (t: string) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } })

test('a Read only Claude reply longer than the limit finishes while it keeps writing', { skip: process.platform === 'win32' && 'fake CLI is a shebang script' }, async () => {
  const events = await claudeTurn([[0, init], ...Array.from({ length: 8 }, (_, i) => [150, text(String(i))] as [number, object]),
    [150, { type: 'result', subtype: 'success', result: '01234567' }]])
  assert.equal(events.at(-1)!.type, 'run.completed')
})

test('a Claude reply that falls silent fails with the reason, it is not cancelled', { skip: process.platform === 'win32' && 'fake CLI is a shebang script' }, async () => {
  const events = await claudeTurn([[0, init], [50, text('Hel')], [5000, text('lo')]])
  const last = events.at(-1) as { type: string; code?: string; message?: string }
  assert.equal(last.type, 'run.failed')
  assert.equal(last.code, 'CLAUDE_PLAN_SILENT')
  assert.match(last.message!, /sent nothing for/)
})

test('a reply the bot ends by itself fails with a reason, not an illegal running→cancelled', async () => {
  const { openGhostBotDatabase } = await import('../apps/daemon/src/db/client.ts')
  const { seedInitialBotsIfNeeded } = await import('../apps/daemon/src/db/seed.ts')
  const { RunOrchestrator } = await import('../apps/daemon/src/execution/orchestrator.ts')
  const { RuntimeRegistry } = await import('../apps/daemon/src/runtime/registry.ts')
  const { SessionRepository } = await import('../apps/daemon/src/sessions/repository.ts')
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const verified = join(mkdtempSync(join(tmpdir(), 'ghost-bot-codex-verified-')), 'codex-verified.json')
  writeFileSync(verified, JSON.stringify([{ version: '0.172.0', platform: process.platform }]))
  process.env.GHOST_BOT_CODEX_VERIFIED_FILE = verified
  const dir = await mkdtemp(join(tmpdir(), 'gb-stopped-itself-'))
  const db = await openGhostBotDatabase(dir)
  // mock Codex client whose reply is cut by its own time limit, as Claude and agy did before
  const client = {
    async getAccountSummary() { return { accountPresent: true, accountType: 'chatgpt', email: 'u@example.invalid', planType: 'plus', workspaceName: null, requiresOpenaiAuth: true } },
    async listModels() { return [{ id: 'gpt-5-codex', label: 'GPT-5 Codex', efforts: ['medium'], permissionModes: ['read-only'], supportsTools: true, supportsAttachments: false }] },
    async getUsage() { return null },
    async close() {},
    async createSession() { return { id: 's', externalId: 'thr-1', runtimeId: 'codex' } },
    async resumeSession() { return { id: 's', externalId: 'thr-1', runtimeId: 'codex' } },
    async *run() {
      yield { type: 'message.delta', text: 'Half', seq: 1, timestamp: new Date().toISOString() }
      yield { type: 'run.cancelled', seq: 2, timestamp: new Date().toISOString() }
    },
    async cancel() {},
  }
  const registry = new RuntimeRegistry({ runtimeMode: 'codex', codexVersionOverride: '0.172.0', codexClientFactory: () => client as never })
  const orchestrator = new RunOrchestrator(db, { runtimeRegistry: registry })
  try {
    seedInitialBotsIfNeeded(db)
    db.sqlite.prepare(`UPDATE agents SET runtime_id = 'codex', model_id = 'gpt-5-codex', effort = 'medium', permission_mode = 'read-only', workspace_path = ? WHERE id = 'chief'`).run(dir)
    const session = new SessionRepository(db).createSession({ agentId: 'chief', title: 'Cut' })
    const { run } = await orchestrator.startRun({ sessionId: session.id, idempotencyKey: 'k', text: 'hello' })
    for (let i = 0; i < 200 && !['failed', 'cancelled', 'completed'].includes(orchestrator.getRun(run.id).status); i++) await wait(10)
    const done = orchestrator.getRun(run.id)
    assert.equal(done.status, 'failed')
    assert.equal(done.error?.code, 'PROVIDER_STOPPED')
    assert.match(done.error!.message, /Retry/)
  } finally {
    await orchestrator.stop()
    await registry.stop()
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})
