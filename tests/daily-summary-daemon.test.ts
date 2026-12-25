import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'

function socketRequest(socketPath: string, path: string, token?: string, payload?: unknown): Promise<{ status: number; body: unknown; cache: string | undefined }> {
  const body = payload === undefined ? undefined : JSON.stringify(payload)
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path, method: body === undefined ? 'GET' : 'POST',
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }) },
    }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')), cache: res.headers['cache-control'] }))
    })
    req.on('error', reject)
    req.end(body)
  })
}

test('daily summary is socket-only, authenticated, bounded and returns no summary for an empty day', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-daily-route-'))
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\ghost-daily-' + randomUUID() : join(root, 'daemon.sock')
  const token = randomUUID()
  const daemon = new GhostBotDaemon({ authToken: token, socketPath, dataDir: join(root, 'data'), runtimeMode: 'mock' })
  try {
    await daemon.start()
    assert.equal((await socketRequest(socketPath, '/daily-summary')).status, 401)
    assert.equal((await socketRequest(socketPath, '/daily-summary', 'wrong-token')).status, 401)
    const empty = await socketRequest(socketPath, '/daily-summary', token)
    assert.deepEqual(empty, {status: 200, body: {summary: null}, cache: 'no-store'})
    assert.equal((await socketRequest(socketPath, '/daily-summary/dismiss', token, {displayDay: '2026-12-25', ownerId: 'other'})).status, 400)
    assert.equal((await socketRequest(socketPath, '/daily-summary/dismiss', token, {displayDay: 'not-a-date'})).status, 400)
    assert.deepEqual((await socketRequest(socketPath, '/daily-summary/dismiss', token, {displayDay: '2000-01-01'})).body, {dismissed: false})
  } finally {
    await daemon.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test('daily summary does not expose a new TCP capability even with the bearer token', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-daily-tcp-'))
  const token = randomUUID()
  const daemon = new GhostBotDaemon({ authToken: token, dataDir: root, runtimeMode: 'mock' })
  try {
    const { address } = await daemon.start()
    const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
    for (const [path, init] of [
      ['/daily-summary', { headers }],
      ['/daily-summary/dismiss', { method: 'POST', headers, body: JSON.stringify({displayDay: '2000-01-01'}) }],
    ] as const) {
      const response = await fetch(address + path, init)
      assert.equal(response.status, 404)
      await response.json()
    }
  } finally {
    await daemon.stop()
    await rm(root, { recursive: true, force: true })
  }
})
