import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunOrchestrator } from '../apps/daemon/src/execution/orchestrator.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'

test('a call keeps what was said to a task and how long it was', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gb-call-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const sessions = new SessionRepository(db)
    const { id } = sessions.createSession({ agentId: 'chief', title: 'Call' })
    assert.equal(sessions.noteCall(id, { call: 'c1', ms: 5000 }), false, 'nothing was said in it')
    assert.equal(sessions.noteCall(id, { call: 'c1', text: 'mở Notepad' }), true)
    assert.equal(sessions.noteCall(id, { call: 'c1', text: 'viết xin chào' }), true)
    assert.equal(sessions.noteCall(id, { call: 'c2', text: 'khác' }), true)
    assert.equal(sessions.noteCall(id, { call: 'c1', ms: 67_000 }), true)
    const spoken = { steered: true, spoken: true }
    assert.deepEqual(sessions.getSessionMessages(id).messages.map(({ role, text, meta, runId }) => ({ role, text, meta, runId })), [
      { role: 'user', text: 'mở Notepad', meta: { ...spoken, call: 'c1' }, runId: null },
      { role: 'user', text: 'viết xin chào', meta: { ...spoken, call: 'c1', callMs: 67_000 }, runId: null },
      { role: 'user', text: 'khác', meta: { ...spoken, call: 'c2' }, runId: null }])
    sessions.archiveSession(id)
    assert.equal(sessions.noteCall(id, { call: 'c1', text: 'x' }), false)
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

test('a message joins a running reply only when its provider takes it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gb-steer-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const sessions = new SessionRepository(db)
    const orchestrator = new RunOrchestrator(db)
    const session = sessions.createSession({ agentId: 'chief', title: 'Steer' })
    const { run } = await orchestrator.startRun({ sessionId: session.id, idempotencyKey: 'k', text: 'Please run slow-cancel test' })
    const controls = (orchestrator as unknown as { activeControls: Map<string, { liveSteer?: (id: string, text: string) => Promise<boolean>; donePromise: Promise<void> }> }).activeControls

    while (orchestrator.getRun(run.id).status !== 'running') await new Promise((resolve) => setTimeout(resolve, 10))
    // The mock provider cannot take one.
    assert.deepEqual(await orchestrator.steerRun(run.id, 'also this'), { accepted: false })
    const taken: string[] = []
    controls.get(run.id)!.liveSteer = async (_, text) => { taken.push(text); return true }
    assert.deepEqual(await orchestrator.steerRun(run.id, 'also this'), { accepted: true })
    assert.deepEqual(taken, ['also this'])
    const added = sessions.getSessionMessages(session.id).messages.at(-1)!
    assert.deepEqual([added.role, added.text, added.meta?.steered, added.runId], ['user', 'also this', true, run.id])

    const done = controls.get(run.id)!.donePromise
    orchestrator.cancelRun(run.id)
    assert.deepEqual(await orchestrator.steerRun(run.id, 'too late'), { accepted: false })
    await done
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
})

