import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunOrchestrator } from '../apps/daemon/src/execution/orchestrator.ts'
import { RuntimeRegistry } from '../apps/daemon/src/runtime/registry.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'
import { SettingsRepository } from '../apps/daemon/src/settings/repository.ts'

test('a conversation is named after its first message and keeps the steps the bot ran', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ghost-history-'))
  const db = await openGhostBotDatabase(dataDir)
  seedInitialBotsIfNeeded(db)
  const sessions = new SessionRepository(db)
  const orchestrator = new RunOrchestrator(db, {
    runtimeRegistry: new RuntimeRegistry({ runtimeMode: 'mock' }),
    settingsRepo: new SettingsRepository(db),
  })
  try {
    const session = sessions.createSession({ agentId: 'developer' })
    const { run } = await orchestrator.startRun({
      sessionId: session.id, idempotencyKey: 'first',
      text: 'Sửa lỗi đăng nhập\n\n[Ghost Terminal · Terminal 1]\noutput',
    })
    assert.equal(sessions.getSession(session.id).title, 'Sửa lỗi đăng nhập')
    // Ends the mock reply, so nothing writes to the database after it closes.
    await orchestrator.stop()

    const add = db.sqlite.prepare(`INSERT INTO run_events (id, run_id, seq, event_key, type, payload_json, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
    const events: [string, object][] = [
      ['tool.started', { toolCallId: 'a', toolName: 'Read' }],
      ['tool.started', { toolCallId: 'b', toolName: 'Bash' }],
      ['tool.completed', { toolCallId: 'a', summary: 'ok' }],
      ['tool.completed', { toolCallId: 'b', summary: 'failed' }],
    ]
    events.forEach(([type, payload], at) =>
      add.run(`test-${at}`, run.id, 900 + at, `test-${at}`, type, JSON.stringify(payload), new Date().toISOString()))
    const reply = sessions.getSessionMessages(session.id).messages.find((message) => message.role === 'assistant')!
    assert.deepEqual((reply.meta?.tools as { label: string; status: string }[]).slice(-2).map((step) => `${step.label}:${step.status}`),
      ['Read:done', 'Bash:failed'])
  } finally {
    db.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})
