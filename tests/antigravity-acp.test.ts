import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AntigravityAcpAdapter, carrySignInMarker, inspectAntigravitySession, supportedAntigravityVersion, antigravityProjectReadSettings } from '../packages/runtime-adapters/antigravity/antigravity-acp.ts'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'

test('Only allowlisted personal tier and provider-discovered Gemini model qualify', () => {
  assert.throws(() => inspectAntigravitySession({}), /personal Google/)
  const session = {
    sessionId: 'my-session',
    _meta: { antigravity: { tier: { id: 'g1-pro-tier' } } },
    configOptions: [
      { id: 'model', currentValue: 'gemini-4-test', options: [{ value: 'gemini-4-test', name: 'Gemini Fixture' }] },
      { id: 'thought_level', currentValue: 'high', options: [{ value: 'low' }, { value: 'high' }, { value: 'nonsense' }] },
    ],
  }
  assert.equal(inspectAntigravitySession(session).tier, 'Google AI Pro')
  const withTier = (id: string) => inspectAntigravitySession({ ...session, _meta: { antigravity: { tier: { id } } } })
  assert.equal(withTier('g1-plus-tier').tier, 'Google AI Plus')
  for (const id of ['free-tier', 'standard-tier', 'g1-enterprise-tier']) assert.throws(() => withTier(id), /personal Google/)
  assert.deepEqual(inspectAntigravitySession(session).model, {
    id: 'gemini-4-test', label: 'Gemini Fixture', efforts: ['low', 'high'], defaultEffort: 'high',
  })
  assert.deepEqual(inspectAntigravitySession(session).offered, ['gemini-4-test'])
  assert.throws(() => inspectAntigravitySession({ ...session, configOptions: [] }), /usable model/)
  // Models from other makers count when agy offers them, also in groups and without thinking levels.
  const claude = inspectAntigravitySession({ ...session, configOptions: [{ id: 'model', currentValue: 'claude-opus-test',
    options: [{ group: 'a', options: [{ value: 'gemini-4-test' }] }, { group: 'b', options: [{ value: 'claude-opus-test', name: 'Claude Opus' }] }] }] })
  assert.deepEqual([claude.model, claude.offered], [{ id: 'claude-opus-test', label: 'Claude Opus', efforts: [], defaultEffort: '' }, ['gemini-4-test', 'claude-opus-test']])
})

test('Antigravity CLI versions from 1.5.23 within 1.x are accepted', () => {
  for (const version of ['1.5.23\n', '1.5.27', '1.6.1', '1.10.0']) assert.equal(supportedAntigravityVersion(version), true, version)
  for (const version of ['1.5.22', '1.4.99', '2.0.0', '0.9.9', '1.6', '1.6.1-beta', '']) assert.equal(supportedAntigravityVersion(version), false, version)
})

test('the separate home gets the sign-in marker, empty, only when the real home has it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-agy-marker-'))
  try {
    await mkdir(join(root, 'home', '.gemini'), { recursive: true })
    await mkdir(join(root, 'isolated'))
    await carrySignInMarker(join(root, 'home'), join(root, 'isolated'))
    assert.deepEqual(await readdir(join(root, 'isolated')), [])
    await writeFile(join(root, 'home', '.gemini', 'antigravity-unified-session'), 'private')
    await carrySignInMarker(join(root, 'home'), join(root, 'isolated'))
    assert.equal(await readFile(join(root, 'isolated', '.gemini', 'antigravity-unified-session'), 'utf8'), '')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('Antigravity authorization is opt-in and read-only', () => {
  const policy = new RuntimePolicyBroker()
  const input = { runtimeMode: 'antigravity-acp', codexVersion: null, authMethod: 'none', canonicalWorkspace: '/tmp' } as const
  assert.equal(policy.authorize({ ...input, requestedPermission: 'read-only' }).allowed, false)
  assert.equal(policy.authorize({ ...input, antigravityConnected: true, requestedPermission: 'read-only' }).allowed, true)
  assert.equal(policy.authorize({ ...input, antigravityConnected: true, requestedPermission: 'workspace' }).allowed, false)
})

test('ACP fixture verifies isolated settings, blocks callbacks, returns reply and aborts on a tool attempt', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-agy-test-'))
  const command = join(root, 'agy-fixture')
  await writeFile(command, `#!${process.execPath}
const { createInterface } = require('node:readline')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const args = process.argv.slice(2)
if (args[0] === '--version') { console.log('1.6.1'); process.exit(0) }
const settings = JSON.parse(readFileSync(join(args[args.indexOf('--gemini-dir')+1], 'antigravity-cli/settings.json')))
assert.equal(settings.useG1Credits, false)
assert.equal(settings.toolPermission, 'strict')
assert.ok(settings.permissions.deny.includes('command(*)'))
assert.equal(process.env.GEMINI_API_KEY, undefined)
const emit = x => console.log(JSON.stringify({jsonrpc:'2.0',...x}))
const update = update => emit({method:'session/update', params:{sessionId:'fixture', update}})
let waiting = null
let effort = 'high'
let model = 'gemini-4-test'
let mode = 'default'
const opts = () => [
  { id: 'model', currentValue: model, options: [{value: 'gemini-4-test', name: 'Gemini Test'}, {value: 'gemini-4-other', name: 'Gemini Other'}, {value: 'gemini-4-refused'}, {value: 'claude-plain', name: 'Claude Plain'}] },
  { id: 'mode', currentValue: mode },
  ...model === 'claude-plain' ? [] : [{ id: 'thought_level', currentValue: effort, options: (model === 'gemini-4-other' ? ['low','high'] : ['low','medium','high','xhigh']).map(value => ({value})) }],
]
createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line), p=msg.params
  const reply = result => emit({id:msg.id,result})
  if (msg.id === 'permission') {
    assert.equal(msg.result?.outcome?.outcome, 'cancelled')
    update({sessionUpdate:'agent_thought_chunk', content:{type:'text',text:'PRIVATE THOUGHT'}})
    update({sessionUpdate:'agent_message_chunk', content:{type:'text',text:'ACP fixture reply'}})
    emit({id:waiting,result:{stopReason:'end_turn'}});return
  }
  if (msg.method === 'initialize') {
    assert.equal(p.clientCapabilities.terminal,false)
    assert.equal(p.clientCapabilities.fs.readTextFile,false)
    reply({protocolVersion:1,authMethods:[{id:'oauth-personal'}]})
  } else if (msg.method === 'session/new') {
    assert.deepEqual(p.mcpServers,[])
    assert.ok(p.cwd.endsWith('/empty-workspace'))
    reply({sessionId:'fixture',_meta:{antigravity:{tier:{id:'g1-pro-tier'}}},
      configOptions:opts()})
  } else if (msg.method === 'session/set_config_option') {
    if (p.configId === 'model' && p.value !== 'gemini-4-refused') { model = p.value; effort = 'high' }
    if (p.configId === 'mode') mode = p.value
    if (p.configId === 'thought_level') effort = p.value
    reply({configOptions:opts()})
  } else if (msg.method === 'session/prompt') {
    assert.equal(p.prompt.length, 1)
    assert.equal(mode,'plan')
    const latest = JSON.parse(p.prompt[0].text).latestUserMessage
    assert.equal(effort, latest === 'fixture route' ? 'medium' : 'low')
    if (JSON.parse(p.prompt[0].text).latestUserMessage === 'try tool') {
      update({sessionUpdate:'tool_call',toolCallId:'fixture-tool'})
      return
    }
    assert.equal(model, latest === 'other model' ? 'gemini-4-other' : 'gemini-4-test')
    waiting = msg.id
    emit({id:'permission',method:'session/request_permission',params:{sessionId:'fixture'}})
  }
})
`, { mode: 0o700 })
  const adapter = new AntigravityAcpAdapter(command, true)
  try {
    assert.equal((await adapter.connect()).ready, true)
    const session = await adapter.createSession({
      accountId: 'fixture', agentId: 'fixture', modelId: 'gemini-4-test-high', effort: 'low',
      workspace: '/not-forwarded', permission: 'read-only', instructions: '',
    })
    const events = await Array.fromAsync(adapter.run({ runId: 'one', session, text: 'say hello' }))
    assert.deepEqual(events.map(e => e.type), ['message.delta', 'run.completed'])
    assert.equal(events[0].type === 'message.delta' && events[0].text, 'ACP fixture reply')
    // Every model agy lets this account select is offered, each with its own thinking levels.
    assert.deepEqual((await adapter.listModels()).map(m => [m.id, m.efforts]),
      [['gemini-4-test', ['low', 'medium', 'high', 'xhigh']], ['gemini-4-other', ['low', 'high']], ['claude-plain', []]])
    const other = { accountId: 'fixture', agentId: 'fixture', modelId: 'gemini-4-other', workspace: '/not-forwarded', permission: 'read-only' as const, instructions: '' }
    await assert.rejects(adapter.createSession({ ...other, effort: 'medium' }), /thinking level/)
    const switched = await adapter.createSession({ ...other, effort: 'low' })
    assert.equal((await Array.fromAsync(adapter.run({ runId: 'other', session: switched, text: 'other model' }))).at(-1)?.type, 'run.completed')
    // A second conversation asking while the first still runs waits for it.
    const both = await Promise.all(['q1', 'q2'].map(runId => Array.fromAsync(adapter.run({ runId, session, text: 'say hello' }))))
    assert.deepEqual(both.map(list => list.at(-1)?.type), ['run.completed', 'run.completed'])
    const blocked = await Array.fromAsync(adapter.run({ runId: 'two', session, text: 'try tool' }))
    assert.equal(blocked[0].type === 'run.failed' && blocked[0].code, 'ANTIGRAVITY_TOOL_BLOCKED')
    const socketPath = join(root, 'ghost.sock')
    const workspacePath = join(root, 'project')
    await mkdir(workspacePath)
    const token = randomUUID()
    const daemon = new GhostBotDaemon({ authToken: token, socketPath, dataDir: join(root, 'data'),
      runtimeMode: 'codex', codexVersion: null, antigravityCommand: command })
    const json = (method: string, path: string, payload?: unknown) =>
      new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
        const req = request({ socketPath, path, method,
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } }, res => {
          let out = ''
          res.setEncoding('utf8')
          res.on('data', chunk => { out += chunk })
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(out) }))
        })
        req.on('error', reject)
        req.end(payload === undefined ? undefined : JSON.stringify(payload))
      })
    try {
      await daemon.start()
      const validSeed = (await json('GET', '/bots')).body.activeBotId
      assert.equal(typeof validSeed, 'string')
      assert.doesNotMatch(String(validSeed), /^[a-f0-9-]{36}$/)
      const seedWorkspace = { botId: validSeed, workspace: workspacePath }
      assert.deepEqual(await json('POST', '/antigravity/check-workspace', seedWorkspace), { status: 200, body: false })
      assert.deepEqual(await json('POST', '/antigravity/authorize-workspace', seedWorkspace), { status: 200, body: false })
      assert.deepEqual(await json('POST', '/antigravity/revoke-workspace', { botId: validSeed }), { status: 200, body: true })
      assert.equal((await json('POST', '/antigravity/authorize-workspace', { ...seedWorkspace, botId: 'missing-bot' })).status, 404)
      assert.equal((await json('POST', '/antigravity/check-workspace', { ...seedWorkspace, botId: '../outside' })).status, 400)
      assert.equal((await json('GET', '/antigravity/status')).body.ready, false)
      assert.equal((await json('POST', '/antigravity/connect')).body.ready, true)
      const bot = await json('POST', '/bots', { name: 'Antigravity fixture', runtimeId: 'antigravity-acp',
        modelId: 'gemini-4-test', effort: 'medium', permission: 'read-only', workspacePath, instructions: '',
        avatar: { kind: 'preset', shape: 'assistant', color: '#2563eb', eyes: 'classic', rotation: 0, animation: false } })
      assert.equal(bot.status, 201, JSON.stringify(bot.body))
      const selected = await json('POST', '/sessions', { agentId: bot.body.id, title: 'Fixture conversation' })
      assert.equal(selected.status, 201, JSON.stringify(selected.body))
      const started = await json('POST', '/runs', { sessionId: selected.body.id, idempotencyKey: randomUUID(), text: 'fixture route' })
      assert.equal(started.status, 201, JSON.stringify(started.body))
      const run = started.body.run as { id: string }
      const deadline = Date.now() + 5000
      let state
      do {
        state = await json('GET', `/runs/${run.id}`)
        if (state.body.status === 'completed' || state.body.status === 'failed') break
        await new Promise(r => setTimeout(r, 30))
      } while (Date.now() < deadline)
      assert.equal(state.body.status, 'completed', JSON.stringify(state.body))
      const messages = await json('GET', `/sessions/${selected.body.id}/messages`)
      assert.match(JSON.stringify(messages.body), /ACP fixture reply/)
    } finally {
      await daemon.stop()
    }
  } finally {
    await adapter.disconnect()
    await rm(root, { recursive: true, force: true })
  }
})

test('project reading allows only reading the mounted project', () => {
  assert.deepEqual(antigravityProjectReadSettings.permissions.allow, ['read_file(/workspace)'])
  for (const rule of ['write_file(*)', 'command(*)', 'mcp(*)', 'read_url(*)']) assert.ok(antigravityProjectReadSettings.permissions.deny.includes(rule), rule)
  assert.equal(antigravityProjectReadSettings.allowNonWorkspaceAccess, false)
})
