import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { AgentEvent, AgentInput, SessionConfig } from '@ghost-bot/shared-types/runtime'
import { AntigravityAcpAdapter } from '../packages/runtime-adapters/antigravity/antigravity-acp.ts'
import { openClaudePictures } from '../packages/runtime-adapters/claude/claude-picture-chat.ts'
import { openCodexPictures, type CodexPictureClient } from '../packages/runtime-adapters/codex/codex-picture-chat.ts'

const posix = { skip: process.platform === 'win32' && 'The stand-in CLI is a script with a shebang.' }
const kind = (expected: string) => (error: unknown) => { assert.equal((error as { kind?: string }).kind, expected); return true }
const png = Buffer.from('picture')

async function folder(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-picture-test-'))
  try { await run(dir) } finally { await rm(dir, { recursive: true, force: true }) }
}
const gone = async (pid: number) => {
  for (let i = 0; i < 100; i++) { try { process.kill(pid, 0) } catch { return true } await new Promise(r => setTimeout(r, 20)) }
  return false
}

const claudeScript = (dir: string, key = 'none') => `#!${process.execPath}
const fs = require('node:fs'), rl = require('node:readline')
fs.appendFileSync(${JSON.stringify(join(dir, 'starts'))}, JSON.stringify({ pid: process.pid, cwd: process.cwd(), args: process.argv.slice(2), api: process.env.ANTHROPIC_API_KEY ?? null }) + '\\n')
const say = x => console.log(JSON.stringify(x))
let turn = 0
rl.createInterface({ input: process.stdin }).on('line', line => {
  const [text, image] = JSON.parse(line).message.content
  say({ type: 'system', subtype: 'init', apiKeySource: ${JSON.stringify(key)} })
  if (text.text === 'hang') return
  if (text.text === 'tool') return say({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', name: 'Bash' } } })
  if (text.text === 'limit') return say({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your weekly limit" })
  say({ type: 'result', subtype: 'success', is_error: false, result: ++turn + ':' + text.text + ':' + Buffer.from(image.source.data, 'base64') })
})
`
const claude = async (dir: string, key?: string) => {
  const command = join(dir, 'claude')
  await writeFile(command, claudeScript(dir, key), { mode: 0o700 })
  return openClaudePictures(command, dir, 'sonnet', 'low')
}
const starts = async (dir: string) => (await readFile(join(dir, 'starts'), 'utf8')).trim().split('\n').map(line => JSON.parse(line) as { pid: number; cwd: string; args: string[]; api: null })

test('Claude answers several pictures in one process without tools, and closing ends it', posix, () => folder(async dir => {
  const chat = await claude(dir)
  assert.equal(await chat.ask('one', png), '1:one:picture')
  assert.equal(await chat.ask('two', png), '2:two:picture')
  const [start, ...more] = await starts(dir)
  assert.equal(more.length, 0)
  assert.equal(start!.args[start!.args.indexOf('--tools') + 1], '')
  assert.equal(start!.api, null)
  await chat.close()
  assert.equal(await gone(start!.pid), true)
  assert.equal(existsSync(start!.cwd), false)
  await assert.rejects(chat.ask('three', png), kind('failed'))
}))

test('Claude: a tool, an API key, a used-up plan and Stop each end the process', posix, async () => {
  for (const [text, expected, key] of [['tool', 'tool'], ['limit', 'limit'], ['one', 'signed-out', 'ANTHROPIC_API_KEY']] as const) await folder(async dir => {
    const chat = await claude(dir, key)
    await assert.rejects(chat.ask(text, png), kind(expected))
    assert.equal(await gone((await starts(dir))[0]!.pid), true)
    await chat.close()
  })
  await folder(async dir => {
    const chat = await claude(dir)
    await chat.ask('one', png)
    const stop = new AbortController()
    const asked = chat.ask('hang', png, stop.signal)
    stop.abort()
    await assert.rejects(asked, kind('failed'))
    assert.equal(await gone((await starts(dir))[0]!.pid), true)
    await chat.close()
  })
})

test('Codex keeps one read-only conversation with its tools asked off, and any tool ends the answer', async () => {
  const created: [SessionConfig, Record<string, unknown> | undefined][] = []
  const sent: AgentInput[] = []
  const cancelled: string[] = []
  let events: (id: string) => AgentEvent[] = id => [{ type: 'message.delta', runId: id, text: '{"action":' }, { type: 'message.delta', runId: id, text: '"look"}' }, { type: 'run.completed', runId: id }] as AgentEvent[]
  const client: CodexPictureClient = {
    createSession: async (config, thread) => { created.push([config, thread]); return { id: 's', agentId: 'computer-use', providerSessionId: 't', config } as never },
    async *run(input) { sent.push(input); yield* events(input.runId) },
    cancel: async id => { cancelled.push(id) },
  }
  const chat = await openCodexPictures(client, 'gpt-6.1-terra', 'low')
  assert.equal(await chat.ask('one', png), '{"action":"look"}')
  await chat.ask('two', png)
  assert.equal(created.length, 1)
  assert.equal(created[0]![0].permission, 'read-only')
  assert.equal(created[0]![1]!['features.shell_tool'], false)
  assert.equal(sent[1]!.attachments![0]!.data, png.toString('base64'))
  events = id => [{ type: 'tool.started', runId: id, tool: 'shell', callId: 'x' }] as unknown as AgentEvent[]
  await assert.rejects(chat.ask('tool', png), kind('tool'))
  assert.deepEqual(cancelled, [sent[2]!.runId])
  events = id => [{ type: 'run.failed', runId: id, message: "You've hit your usage limit." }] as unknown as AgentEvent[]
  await assert.rejects(chat.ask('limit', png), kind('limit'))
  await chat.close()
  assert.equal(existsSync(created[0]![0].workspace), false)
})

test('Antigravity answers several pictures on one connection in plan mode, and a tool closes it', posix, () => folder(async dir => {
  const command = join(dir, 'agy')
  await writeFile(command, `#!${process.execPath}
const fs = require('node:fs')
if (process.argv.includes('--version')) { console.log('1.5.23'); process.exit(0) }
const emit = x => console.log(JSON.stringify({ jsonrpc: '2.0', ...x }))
const update = u => emit({ method: 'session/update', params: { sessionId: 'f', update: u } })
let mode = 'default', effort = 'high', turns = 0
const opts = () => [{ id: 'model', currentValue: 'gemini-helium', options: [{ value: 'gemini-helium', name: 'Gemini Helium' }] }, { id: 'mode', currentValue: mode },
  { id: 'thought_level', currentValue: effort, options: ['low', 'high'].map(value => ({ value })) }]
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line), p = msg.params, reply = result => emit({ id: msg.id, result })
  if (msg.method === 'initialize') reply({ protocolVersion: 1, authMethods: [{ id: 'oauth-personal' }] })
  if (msg.method === 'session/new') reply({ sessionId: 'f', _meta: { antigravity: { tier: { id: 'g1-pro-tier' } } }, configOptions: opts() })
  if (msg.method === 'session/set_config_option') { if (p.configId === 'mode') mode = p.value; if (p.configId === 'thought_level') effort = p.value; reply({ configOptions: opts() }) }
  if (msg.method === 'session/prompt') {
    fs.appendFileSync(${JSON.stringify(join(dir, 'prompts'))}, process.pid + '\\n')
    if (p.prompt[0].text === 'tool') return update({ sessionUpdate: 'tool_call', toolCallId: 'x' })
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: [++turns, mode, effort, p.prompt[1].type, Buffer.from(p.prompt[1].data, 'base64')].join(':') } })
    reply({ stopReason: 'end_turn' })
  }
})
`, { mode: 0o700 })
  const adapter = new AntigravityAcpAdapter(command, true)
  try {
    const status = await adapter.connect()
    assert.equal(status.ready, true, status.detail)
    const chat = await adapter.openPictures('gemini-helium', 'low')
    assert.equal(await chat.ask('one', png), '1:plan:low:image:picture')
    assert.equal(await chat.ask('two', png), '2:plan:low:image:picture')
    await assert.rejects(chat.ask('tool', png), kind('tool'))
    const pids = (await readFile(join(dir, 'prompts'), 'utf8')).trim().split('\n')
    assert.equal(new Set(pids).size, 1)
    assert.equal(await gone(Number(pids[0])), true)
    await chat.close()
    await assert.rejects(adapter.openPictures('not-there'), kind('signed-out'))
  } finally { await adapter.disconnect() }
}))
