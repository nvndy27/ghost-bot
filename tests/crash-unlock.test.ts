import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunOrchestrator } from '../apps/daemon/src/execution/orchestrator.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'

// mock provider CLI: a node process that waits, standing in for a Claude or agy left behind by a crash.
const startCli = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: process.platform !== 'win32' })
const exited = (child: ReturnType<typeof startCli>) => new Promise<void>(resolve => child.exitCode !== null ? resolve() : child.once('exit', () => resolve()))

/** A daemon that died during a Claude reply, whose run had started `pid` at `startedAtMs`. */
async function afterCrash(pid: number, startedAtMs: number, check: (o: RunOrchestrator, sessionId: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'gb-crash-'))
  const db = await openGhostBotDatabase(dir)
  try {
    seedInitialBotsIfNeeded(db)
    const session = new SessionRepository(db).createSession({ agentId: 'chief', title: 'Crash' })
    const now = new Date().toISOString()
    db.sqlite.prepare(`INSERT INTO runs (id, session_id, agent_id, idempotency_key, runtime_id, model_id, effort, permission_mode, config_snapshot_json, status, started_at, created_at)
      VALUES ('run-c', ?, 'chief', 'k', 'claude-plan', 'sonnet', 'low', 'read-only', '{}', 'running', ?, ?)`).run(session.id, now, now)
    db.sqlite.prepare(`INSERT INTO settings (key, value_json, updated_at) VALUES ('execution.runProcesses.v1', ?, ?)`)
      .run(JSON.stringify({ 'run-c': { sessionId: session.id, pid, startedAtMs } }), now)
    const orchestrator = new RunOrchestrator(db)
    orchestrator.reconcileOnStartup()
    const locked = (orchestrator as unknown as { sessionsWithUnconfirmedStop: Map<string, number> }).sessionsWithUnconfirmedStop
    assert.equal(locked.has(session.id), true, 'locked right after the restart')
    await check(orchestrator, session.id)
  } finally {
    db.close()
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

test('a chat whose CLI is gone unlocks by itself after a crash', async () => {
  const cli = startCli()
  const pid = cli.pid!
  cli.kill()
  await exited(cli)
  await afterCrash(pid, Date.now(), async (o, sessionId) => {
    assert.deepEqual(await o.releaseStopsAfterRestart(), [sessionId])
  })
})

test('a CLI still running from before the crash is stopped, then the chat unlocks', async () => {
  const cli = startCli()
  const gone = exited(cli)
  await new Promise(r => setTimeout(r, 300))
  await afterCrash(cli.pid!, Date.now(), async (o, sessionId) => {
    assert.deepEqual(await o.releaseStopsAfterRestart(), [sessionId])
    await gone
  })
})

test('a pid now used by another process is not stopped, and the chat unlocks', async () => {
  const other = startCli()
  try {
    await new Promise(r => setTimeout(r, 300))
    await afterCrash(other.pid!, Date.now() - 3_600_000, async (o, sessionId) => {
      assert.deepEqual(await o.releaseStopsAfterRestart(), [sessionId])
      assert.equal(other.exitCode, null, 'the other process still runs')
    })
  } finally {
    other.kill()
  }
})
