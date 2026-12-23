import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { SessionRepository, serializeMessageContent } from '../apps/daemon/src/sessions/repository.ts'

test('old prompt titles are shortened, typed names are kept, and a reply says what it used', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-refs-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const sessions = new SessionRepository(db)
    const prompt = 'Can you please explain how the update check works and why it runs every six hours?'
    const auto = sessions.createSession({ agentId: 'developer', title: prompt.slice(0, 60) })
    const named = sessions.createSession({ agentId: 'developer', title: 'My own name' })
    const now = new Date().toISOString()
    for (const { id } of [auto, named]) db.sqlite.prepare(`INSERT INTO messages (id, session_id, role, content_json, seq_order, status, created_at, updated_at)
      VALUES (?, ?, 'user', ?, 1, 'complete', ?, ?)`).run(`msg_${id}`, id, serializeMessageContent(prompt), now, now)
    sessions.retitleFromPrompts()
    assert.equal(sessions.getSession(auto.id).title, 'Explain how the update check works and…')
    assert.equal(sessions.getSession(named.id).title, 'My own name')

    db.sqlite.prepare(`INSERT INTO runs (id, session_id, agent_id, idempotency_key, runtime_id, model_id, permission_mode, status, created_at, effort, config_snapshot_json, started_at)
      VALUES ('run_refs', ?, 'developer', 'k', 'mock', 'm', 'read-only', 'completed', ?, 'low', '{}', ?)`).run(auto.id, now, now)
    db.sqlite.prepare(`INSERT INTO messages (id, session_id, role, content_json, seq_order, status, created_at, updated_at, run_id)
      VALUES ('msg_reply', ?, 'assistant', ?, 2, 'complete', ?, ?, 'run_refs')`).run(auto.id, serializeMessageContent('Done'), now, now)
    db.sqlite.prepare(`INSERT INTO run_events (id, run_id, seq, event_key, type, payload_json, timestamp) VALUES ('evt_refs', 'run_refs', 1, 'c', 'run.context_prepared', ?, ?)`)
      .run(JSON.stringify({ memoryContext: { status: 'attached', count: 2 }, knowledgeContext: { status: 'attached', attachedSources: [{ title: 'Guide' }, { title: 'Guide' }] } }), now)
    assert.deepEqual(sessions.getSessionMessages(auto.id).messages[1]!.meta?.references, { notes: 2, documents: ['Guide'] })
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true })
  }
})
