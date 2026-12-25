import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AntigravityAcpAdapter, CONNECT_RETRY_MS, reopenable } from '../packages/runtime-adapters/antigravity/antigravity-acp.ts'
import { JsonRpcClientError } from '../packages/runtime-adapters/json-rpc-client.ts'

const model = { id: 'gemini-test', label: 'Gemini', efforts: [], defaultEffort: '' }
const ready = (adapter: AntigravityAcpAdapter) =>
  Object.assign(adapter as unknown as { status: object }, { status: { ready: true, workspaceAuto: false, detail: '', tier: 'Google AI Pro', models: [model] } })
const config = (agentId: string) => ({ agentId, accountId: 'x', modelId: 'gemini-test', permission: 'read-only' as const, workspace: '/tmp', instructions: '' })

test('a slow or quitting agy is worth one more try, a refusal is not', () => {
  assert.equal(reopenable(new JsonRpcClientError('TIMEOUT', 'session/new timed out')), true)
  assert.equal(reopenable(new JsonRpcClientError('PROCESS_EXITED', 'exited')), true)
  assert.equal(reopenable(Object.assign(new Error('Command failed'), { killed: true })), true)
  assert.equal(reopenable(new JsonRpcClientError('RPC_ERROR', 'sign in', { rpcCode: -32000 })), false)
  assert.equal(reopenable(new Error('A personal Google AI Plus, Pro or Ultra plan was not verified.')), false)
  assert.deepEqual(CONNECT_RETRY_MS, [...CONNECT_RETRY_MS].sort((a, b) => a - b), 'each wait is longer than the last')
})

test('the 33rd conversation makes room by dropping the oldest one, never the one answering', async () => {
  const adapter = new AntigravityAcpAdapter(null, true)
  ready(adapter)
  const first = await adapter.createSession(config('a0'))
  ;(adapter as unknown as { active: object }).active = { id: 'run', agentId: 'a0', sessionId: first.externalId }
  const made = [first]
  for (let i = 1; i < 33; i++) made.push(await adapter.createSession(config('a' + i)))
  assert.equal(adapter.hasSession(first.externalId), true, 'the answering conversation stays')
  assert.equal(adapter.hasSession(made[1]!.externalId), false, 'the oldest idle one went')
  assert.equal(adapter.hasSession(made[32]!.externalId), true)
})

// mock agy (Linux shebang, like the other fixtures): the first start quits before the session opens.
async function flakyAgy(root: string) {
  const command = join(root, 'agy-fixture')
  await writeFile(command, `#!${process.execPath}
const fs = require('node:fs'), { join } = require('node:path')
const args = process.argv.slice(2)
if (args[0] === '--version') { console.log('1.6.1'); process.exit(0) }
const starts = join(${JSON.stringify(root)}, 'starts'), prompts = join(${JSON.stringify(root)}, 'prompts')
const n = (fs.existsSync(starts) ? Number(fs.readFileSync(starts, 'utf8')) : 0) + 1
fs.writeFileSync(starts, String(n))
const emit = x => console.log(JSON.stringify({ jsonrpc: '2.0', ...x }))
const session = { sessionId: 's' + n, _meta: { antigravity: { tier: { id: 'g1-pro-tier' } } },
  configOptions: [{ id: 'model', currentValue: 'gemini-test', options: [{ value: 'gemini-test' }] }, { id: 'mode', currentValue: 'plan' }] }
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const m = JSON.parse(line)
  if (m.method === 'initialize') emit({ id: m.id, result: { protocolVersion: 1, authMethods: [{ id: 'oauth-personal' }] } })
  else if (m.method === 'session/new') { if (n === 1) process.exit(3); emit({ id: m.id, result: session }) }
  else if (m.method === 'session/set_config_option') emit({ id: m.id, result: session })
  else if (m.method === 'session/prompt') {
    fs.appendFileSync(prompts, 'x')
    emit({ method: 'session/update', params: { sessionId: session.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' } } } })
    emit({ id: m.id, result: { stopReason: 'end_turn' } })
  }
})
`)
  await chmod(command, 0o755)
  return command
}

test('agy that quits before the prompt is opened again once, and the prompt goes once', { skip: process.platform === 'win32' && 'fake agy is a shebang script' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-agy-flaky-'))
  try {
    const adapter = new AntigravityAcpAdapter(await flakyAgy(root), true)
    ready(adapter)
    const session = await adapter.createSession(config('a'))
    const events = []
    for await (const e of adapter.run({ runId: 'r', session, text: 'hi' })) events.push(e)
    assert.deepEqual(events.map(e => e.type), ['message.delta', 'run.completed'])
    assert.equal(await readFile(join(root, 'prompts'), 'utf8'), 'x')
    assert.equal(await readFile(join(root, 'starts'), 'utf8'), '2')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
