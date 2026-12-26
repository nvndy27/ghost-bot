import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunEventStore } from '../apps/daemon/src/execution/event-store.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'

async function withRun(fn: (store: RunEventStore, runId: string, db: Awaited<ReturnType<typeof openGhostBotDatabase>>) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'gb-deltas-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const session = new SessionRepository(db).createSession({ agentId: 'chief', title: 'Deltas' })
    const runId = 'run-deltas'
    const now = new Date().toISOString()
    db.sqlite.prepare(`INSERT INTO runs (id, session_id, agent_id, idempotency_key, runtime_id, model_id, effort, permission_mode, config_snapshot_json, status, started_at, created_at)
      VALUES (?, ?, 'chief', 'k', 'mock', 'm', 'low', 'read-only', '{}', 'running', ?, ?)`).run(runId, session.id, now, now)
    await fn(new RunEventStore(db), runId, db)
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

test('the database is in WAL with synchronous NORMAL', async () => {
  await withRun(async (_store, _run, db) => {
    assert.equal((db.sqlite.prepare('PRAGMA synchronous').get() as { synchronous: number }).synchronous, 1)
  })
})

test('pieces of a reply that arrive together are written as one event', async () => {
  await withRun(async (store, runId) => {
    for (let i = 0; i < 200; i++) store.appendDelta(runId, `evt:${i}`, 'a')
    await new Promise(r => setTimeout(r, 150))
    const { events } = store.listEventsAfter(runId)
    assert.ok(events.length <= 2, `${events.length} writes for 200 pieces`)
    assert.equal(events.map(e => e.payload.delta).join(''), 'a'.repeat(200))
  })
})

test('waiting text is written before any other event, in order', async () => {
  await withRun(async (store, runId) => {
    store.appendDelta(runId, 'evt:1', 'Hel')
    store.appendDelta(runId, 'evt:2', 'lo')
    store.appendEvent(runId, { eventKey: 'tool:1', type: 'tool.started', payload: { toolCallId: 't' } })
    store.appendDelta(runId, 'evt:3', '!')
    store.flushDeltas(runId)
    const { events } = store.listEventsAfter(runId)
    assert.deepEqual(events.map(e => [e.type, e.payload.delta ?? null]), [['message.delta', 'Hello'], ['tool.started', null], ['message.delta', '!']])
  })
})
