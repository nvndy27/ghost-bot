import assert from 'node:assert/strict'
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase, type DatabaseHandle } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunOrchestrator } from '../apps/daemon/src/execution/orchestrator.ts'
import { RuntimeRegistry } from '../apps/daemon/src/runtime/registry.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'
import { JsonRpcClientError } from '../packages/runtime-adapters/json-rpc-client.ts'
import { safeFailure } from '../packages/runtime-adapters/antigravity/antigravity-acp.ts'
import { runAntigravityCli } from '../packages/runtime-adapters/antigravity/antigravity-cli.ts'

const verified = join(mkdtempSync(join(tmpdir(), 'ghost-bot-codex-verified-')), 'codex-verified.json')
writeFileSync(verified, JSON.stringify([{ version: '0.172.0', platform: process.platform }]))
process.env.GHOST_BOT_CODEX_VERIFIED_FILE = verified
const now = () => new Date().toISOString()

/** A reply from a mock provider whose stream is `events`; returns the finished run. */
async function replyFrom(events: object[], watch?: (orchestrator: RunOrchestrator, runId: string, dir: DatabaseHandle) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'gb-silent-end-'))
  const db = await openGhostBotDatabase(dir)
  // mock Codex client: only the reply stream matters here
  const client = {
    async getAccountSummary() { return { accountPresent: true, accountType: 'chatgpt', email: 'u@example.invalid', planType: 'plus', workspaceName: null, requiresOpenaiAuth: true } },
    async listModels() { return [{ id: 'gpt-5-codex', label: 'GPT-5 Codex', efforts: ['medium'], permissionModes: ['read-only'], supportsTools: true, supportsAttachments: false }] },
    async getUsage() { return null },
    async close() {},
    async createSession() { return { id: 's', externalId: 'thr-1', runtimeId: 'codex' } },
    async resumeSession() { return { id: 's', externalId: 'thr-1', runtimeId: 'codex' } },
    async *run() { for (const e of events) { yield e; if (watch) await new Promise(r => setTimeout(r, 60)) } },
    async cancel() {},
  }
  const registry = new RuntimeRegistry({ runtimeMode: 'codex', codexVersionOverride: '0.172.0', codexClientFactory: () => client as never })
  const orchestrator = new RunOrchestrator(db, { runtimeRegistry: registry })
  try {
    seedInitialBotsIfNeeded(db)
    db.sqlite.prepare(`UPDATE agents SET runtime_id = 'codex', model_id = 'gpt-5-codex', effort = 'medium', permission_mode = 'read-only', workspace_path = ? WHERE id = 'chief'`).run(dir)
    const session = new SessionRepository(db).createSession({ agentId: 'chief', title: 'End' })
    const { run } = await orchestrator.startRun({ sessionId: session.id, idempotencyKey: 'k', text: 'hello' })
    await watch?.(orchestrator, run.id, db)
    for (let i = 0; i < 300 && !['failed', 'cancelled', 'completed', 'interrupted'].includes(orchestrator.getRun(run.id).status); i++) await new Promise(r => setTimeout(r, 10))
    return orchestrator.getRun(run.id)
  } finally {
    await orchestrator.stop()
    await registry.stop()
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

test('"done" with nothing written fails with a reason and Retry, not an empty "No reply."', async () => {
  const run = await replyFrom([{ type: 'run.completed', seq: 1, timestamp: now() }])
  assert.equal(run.status, 'failed')
  assert.equal(run.error?.code, 'EMPTY_REPLY')
  assert.equal(run.error?.retryable, true)
  assert.match(run.error!.message, /without writing a reply/)
})

test('a reply that wrote text still completes', async () => {
  const run = await replyFrom([{ type: 'message.delta', text: 'Hi', seq: 1, timestamp: now() }, { type: 'run.completed', seq: 2, timestamp: now() }])
  assert.equal(run.status, 'completed')
})

test('a stream cut mid-way says so in words, and can be retried', async () => {
  const run = await replyFrom([{ type: 'message.delta', text: 'Hal', seq: 1, timestamp: now() }])
  assert.equal(run.status, 'failed')
  assert.equal(run.error?.retryable, true)
  assert.match(run.error!.message, /cut off/)
})

test('when agy quits, what it said on stderr is the reason', () => {
  const exited = new JsonRpcClientError('PROCESS_EXITED', 'Process exited with code 1')
  assert.match(safeFailure(exited, 'Error: quota exhausted for this account'), /quit before finishing.*quota exhausted for this account\. Retry/)
  assert.doesNotMatch(safeFailure(exited), /subscription/, 'an exit is not called a rejected request')
})

test('agy in Auto that exits early keeps its stderr in the reason', { skip: process.platform === 'win32' && 'fake CLI is a shebang script' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-agy-exit-'))
  const bin = join(dir, 'agy')
  // mock agy: reads the prompt, complains on stderr, quits without a result
  await writeFile(bin, `#!/usr/bin/env node
process.stdin.resume(); process.stdin.on('end', () => { console.error('Error: model capacity exceeded, try later'); process.exit(3) })
`)
  await chmod(bin, 0o755)
  try {
    const events = []
    for await (const e of runAntigravityCli({ command: bin, home: dir, cwd: dir, args: [], prompt: 'hi', signal: new AbortController().signal })) events.push(e)
    const last = events.at(-1) as { type: string; message?: string }
    assert.equal(last.type, 'run.failed')
    assert.match(last.message!, /capacity exceeded/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('in a group, a bot that finishes with nothing says why, and only that bot is marked failed', async () => {
  const { BotRepository } = await import('../apps/daemon/src/bots/repository.ts')
  const { RuntimePolicyBroker } = await import('../apps/daemon/src/runtime/policy-broker.ts')
  const { TeamDiscussion } = await import('../apps/daemon/src/teams/discussion.ts')
  const { TeamsExecutionBridge } = await import('../apps/daemon/src/teams/execution-bridge.ts')
  const { TeamMemberRoutingService } = await import('../apps/daemon/src/teams/member-routing.ts')
  const { TeamsService } = await import('../apps/daemon/src/teams/service.ts')
  const dir = await mkdtemp(join(tmpdir(), 'gb-group-empty-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const bots = new BotRepository(db)
    const registry = new RuntimeRegistry({ runtimeMode: 'mock' })
    const teams = new TeamsService(db, bots, new TeamsExecutionBridge({ dbHandle: db, botRepo: bots, sessionRepo: new SessionRepository(db), orchestrator: {} as never,
      policyBroker: new RuntimePolicyBroker(), getRuntimeState: () => ({ runtimeMode: 'mock', codexVersion: null, authMethod: 'none', accountId: null }) }))
    const routing = new TeamMemberRoutingService(db, bots, () => registry.getTeamRoutingCatalogs())
    // mock runtime: the developer bot ends its reply with no text
    const runtime = {
      id: 'mock-offline',
      createSession: async (cfg: { agentId: string }) => ({ id: `s-${cfg.agentId}`, externalId: cfg.agentId, runtimeId: 'mock-offline' }),
      async *run(req: { runId: string; session: { externalId: string } }) {
        if (req.session.externalId !== 'developer') yield { runId: req.runId, seq: 1, timestamp: now(), type: 'message.delta', text: 'Looks good.' }
        yield { runId: req.runId, seq: 2, timestamp: now(), type: 'run.completed' }
      },
      cancel: async () => {},
    }
    const discussion = new TeamDiscussion(db, teams, routing, { getOfflineDiscussionRuntime: () => runtime, getGeneration: () => 1, getGenerationFor: () => 1 } as never)
    const team = teams.createTeam({ name: 'Empty reply team', leadBotId: 'chief', memberBotIds: ['chief', 'developer'] })
    const turn = await discussion.send({ teamId: team.id, operationId: '00000000-0000-4000-8000-0000000000e1', text: 'review this' })
    const developer = turn.replies.find(r => r.botId === 'developer')!
    assert.equal(developer.failed, true)
    assert.match(developer.text, /without writing a reply/)
    assert.equal(turn.replies.find(r => r.botId === 'chief')!.failed, undefined)
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

test('what a running command has printed goes with its run while it runs, hidden secrets and all, and is never saved', async () => {
  const seen = new Set<string>()
  let saved = ''
  const run = await replyFrom([
    { type: 'tool.started', tool: 'commandExecution', callId: 'c1', summary: 'pnpm test', seq: 1, timestamp: now() },
    { type: 'tool.output', callId: 'c1', output: 'one', seq: 2, timestamp: now() },
    { type: 'tool.output', callId: 'c1', output: 'one\nsk-' + 'a'.repeat(20), seq: 3, timestamp: now() },
    { type: 'tool.completed', tool: 'commandExecution', callId: 'c1', summary: 'failed', output: 'whole', exitCode: 2, seq: 4, timestamp: now() },
    { type: 'message.delta', text: 'Done', seq: 5, timestamp: now() }, { type: 'run.completed', seq: 6, timestamp: now() },
  ], async (orchestrator, runId, db) => {
    while (['queued', 'starting', 'running'].includes(orchestrator.getRun(runId).status)) {
      seen.add(JSON.stringify(orchestrator.getRun(runId).liveOutput ?? null))
      await new Promise(r => setTimeout(r, 5))
    }
    saved = JSON.stringify(db.sqlite.prepare('SELECT type, payload_json FROM run_events WHERE run_id = ?').all(runId))
  })
  assert.deepEqual([...seen], ['null', '{"c1":"one"}', '{"c1":"one\\n[REDACTED]"}'])
  assert.equal(run.liveOutput, undefined)
  assert.doesNotMatch(saved, /tool\.output|REDACTED/)
  assert.match(saved, /\\"exitCode\\":2/)
})
