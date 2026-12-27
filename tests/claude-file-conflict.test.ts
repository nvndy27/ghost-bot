import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunOrchestrator } from '../apps/daemon/src/execution/orchestrator.ts'
import { fileConflicts } from '../apps/daemon/src/projects/file-conflicts.ts'
import { ProjectRegistry } from '../apps/daemon/src/projects/registry.ts'
import { RuntimeRegistry } from '../apps/daemon/src/runtime/registry.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'
import { SettingsRepository } from '../apps/daemon/src/settings/repository.ts'
import { ClaudePlanCliAdapter } from '../packages/runtime-adapters/claude/claude-plan-cli.ts'

// The whole way from Claude Code's own output to the conflict check: testing the parts alone once missed that a run never joined them (#313).
test('a file Claude edits in a chat is in conflict with the bot that writes it too', { skip: process.platform === 'win32' && 'needs a script as claude' }, async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'ghost-claude-writes-'))), work = join(dir, 'shop'), bin = join(dir, 'claude'), gate = join(dir, 'gate')
  await mkdir(work)
  execFileSync('git', ['-C', work, 'init', '-qb', 'main'])
  const lines = [{ type: 'system', subtype: 'init', apiKeySource: 'none' },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'e', name: 'Edit', input: { file_path: join(work, 'shared.txt') } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'e', content: 'ok' }] } }]
  await writeFile(bin, `#!${process.execPath}
const fs = require('fs')
if (process.argv[2] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' })); process.exit(0) }
for (const line of ${JSON.stringify(lines)}) console.log(JSON.stringify(line))
const wait = setInterval(() => { if (fs.existsSync(${JSON.stringify(gate)})) return; clearInterval(wait)
  console.log(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } } }))
  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok' })); process.exit(0) }, 20)
`)
  await chmod(bin, 0o755)
  const db = await openGhostBotDatabase(join(dir, 'db'))
  seedInitialBotsIfNeeded(db)
  const adapter = new ClaudePlanCliAdapter(bin, dir)
  await adapter.connect()
  await writeFile(gate, '') // from here on the fake Claude works until the gate is gone
  const runtime = new RuntimeRegistry({ runtimeMode: 'codex', codexVersionOverride: null })
  runtime.getUnifiedExecutionAdapter = (async () => ({ adapter, generation: 1 })) as never
  runtime.getGenerationFor = () => 1
  const projects = new ProjectRegistry(db)
  await projects.register(work)
  const runs = new RunOrchestrator(db, { runtimeRegistry: runtime, settingsRepo: new SettingsRepository(db),
    getProviderPolicyInput: async (_runtimeId, requestedPermission, canonicalWorkspace) => ({ accountKey: 'claude-plan:personal',
      policyInput: { runtimeMode: 'claude-plan', codexVersion: null, authMethod: 'none', canonicalWorkspace, requestedPermission, claudePlanConnected: true } as never }) })
  t.after(async () => { await rm(gate, { force: true }); await runs.stop(); projects.stop(); await runtime.stop(); db.close(); await rm(dir, { recursive: true, force: true }) })
  db.sqlite.prepare("UPDATE agents SET runtime_id = 'claude-plan', model_id = 'sonnet', effort = 'medium', permission_mode = 'workspace', workspace_path = ?").run(work)
  const session = new SessionRepository(db).createSession({ agentId: 'developer', title: 'x' })
  const { run } = await runs.startRun({ sessionId: session.id, idempotencyKey: 'k', text: 'edit' })
  const ledger = fileConflicts(db)
  const workspace = await projects.writerScope(work, new AbortController().signal)
  assert.ok(workspace)
  ledger.record({ botId: 'chief', runId: 'other', sessionId: 'other', workspace }, ['shared.txt'])
  const writers = () => ledger.inspect([{ projectId: 'p', worktreeId: 'w', repositoryId: 'r', workspace, dirty: ['shared.txt'] }]).conflicts[0]?.writers ?? []
  for (let i = 0; i < 200 && !writers().length; i++) await new Promise(done => setTimeout(done, 20))
  assert.deepEqual(writers().map(w => [w.botId, w.finished]).sort(), [['chief', undefined], ['developer', undefined]], JSON.stringify(runs.getRun(run.id)))
  await rm(gate)
  for (let i = 0; i < 200 && runs.getRun(run.id).status === 'running'; i++) await new Promise(done => setTimeout(done, 20))
  assert.equal(runs.getRun(run.id).status, 'completed', JSON.stringify(runs.getRun(run.id).error))
  assert.deepEqual(writers().map(w => [w.botId, w.finished]).sort(), [['chief', undefined], ['developer', true]])
})
