import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'

function socketSearch(socketPath: string, payload: unknown, token?: string): Promise<{status:number; body:unknown; cache:string|undefined}> {
  const body = JSON.stringify(payload)
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path: '/chat/search', method: 'POST', headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
    } }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => resolve({status: res.statusCode ?? 0, body: JSON.parse(Buffer.concat(chunks).toString('utf8')), cache: res.headers['cache-control']}))
    })
    req.on('error', reject)
    req.end(body)
  })
}

test('all-chat search is private socket-only and accepts bounded folded literals, never caller ownership', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-chat-search-'))
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\ghost-search-' + randomUUID() : join(root, 'daemon.sock')
  const token = randomUUID()
  const daemon = new GhostBotDaemon({ authToken: token, socketPath, dataDir: join(root, 'data'), runtimeMode: 'mock' })
  try {
    await daemon.start()
    assert.equal((await socketSearch(socketPath, {query:'sua loi'})).status, 401)
    assert.equal((await socketSearch(socketPath, {query:'sua loi'}, 'wrong-token')).status, 401)
    const reply = await socketSearch(socketPath, {query:'đăng nhập "*-'}, token)
    assert.deepEqual(reply, {status:200, body:{results:[]}, cache:'no-store'})
    for (const invalid of [{query:'hello', ownerId:'other'}, {query:'a'.repeat(257)}, {query:'abc',limit:41}, {query:'abc',projectId:'../../bad'}, {query:12}]) {
      assert.equal((await socketSearch(socketPath, invalid, token)).status, 400)
    }
  } finally {
    await daemon.stop()
    await rm(root, {recursive:true,force:true})
  }
})

test('search remains unavailable on test TCP listener even with a valid bearer', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-search-tcp-'))
  const token = randomUUID()
  const daemon = new GhostBotDaemon({ authToken: token, dataDir: root, runtimeMode:'mock' })
  try {
    const {address} = await daemon.start()
    const res = await fetch(address + '/chat/search', {method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}, body:JSON.stringify({query:'sua loi'})})
    assert.equal(res.status,404)
    await res.json()
    const anchor=await fetch(address+'/teams/local/messages?teamRunId=r&searchAnchorMessageId=hit',{headers:{Authorization:'Bearer '+token}})
    assert.equal(anchor.status,400)
    assert.match(JSON.stringify(await anchor.json()),/desktop socket/i)
  } finally {
    await daemon.stop()
    await rm(root, {recursive:true,force:true})
  }
})
