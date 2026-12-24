import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'
import { encodeDaemonBody, steerRequest } from '../apps/desktop/electron/daemon-request.ts'

const token = '0123456789abcdef0123456789abcdef'

/** Sends a request the way the desktop's queryDaemon does: one encode of the body. */
function call(socketPath: string, path: string, method: string, payload?: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path, method, headers: { Authorization: `Bearer ${token}`,
      ...(payload !== undefined ? { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(payload) } : {}) } }, res => {
      const chunks: Buffer[] = []
      res.on('data', (c: Buffer) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }))
    })
    req.on('error', reject)
    req.end(payload)
  })
}

test('"Send into this reply" goes from the IPC params through HTTP into the running reply', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gb-steer-ipc-'))
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\ghost-steer-' + randomUUID() : join(root, 'daemon.sock')
  const daemon = new GhostBotDaemon({ authToken: token, socketPath, dataDir: join(root, 'data'), runtimeMode: 'mock' })
  await daemon.start()
  try {
    const session = (await call(socketPath, '/sessions', 'POST', encodeDaemonBody({ agentId: 'chief', title: 'Steer' }))).body as { id: string }
    const started = await call(socketPath, '/runs', 'POST', encodeDaemonBody({ sessionId: session.id, idempotencyKey: 'k1', text: 'Please run slow-cancel test' }))
    assert.equal(started.status, 201, JSON.stringify(started.body))
    const runId = (started.body as { run: { id: string } }).run.id
    const orchestrator = (daemon as unknown as { runOrchestrator: { getRun(id: string): { status: string }; cancelRun(id: string): void;
      activeControls: Map<string, { liveSteer?: (id: string, text: string) => Promise<boolean>; donePromise: Promise<void> }> } }).runOrchestrator
    while (orchestrator.getRun(runId).status !== 'running') await new Promise(resolve => setTimeout(resolve, 10))
    // The mock provider cannot take a message; stand in for one that can.
    const taken: string[] = []
    orchestrator.activeControls.get(runId)!.liveSteer = async (_, text) => { taken.push(text); return true }

    const { path, options } = steerRequest({ runId, text: 'also this' })
    const sent = await call(socketPath, path, options.method, encodeDaemonBody(options.body))
    assert.deepEqual([sent.status, sent.body], [200, { accepted: true }])
    assert.deepEqual(taken, ['also this'])

    // The 0.2.50 handler encoded the body twice: the daemon saw a JSON string and refused it.
    const twice = await call(socketPath, path, 'POST', encodeDaemonBody(JSON.stringify(options.body)))
    assert.equal(twice.status, 400)

    const done = orchestrator.activeControls.get(runId)!.donePromise
    orchestrator.cancelRun(runId)
    await done
  } finally {
    await daemon.stop()
    await rm(root, { recursive: true, force: true }).catch(() => {})
  }
})
