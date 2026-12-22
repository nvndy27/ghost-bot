import assert from 'node:assert/strict'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ClaudePlanCliAdapter, claudePrintArgs, inspectClaudeAuth, projectFolder } from '../packages/runtime-adapters/claude/claude-plan-cli.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'

test('Only a Claude.ai plan login counts', () => {
  assert.equal(inspectClaudeAuth(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro' })).tier, 'Claude Pro')
  for (const status of [{ loggedIn: false, authMethod: 'claude.ai', subscriptionType: 'pro' },
    { loggedIn: true, authMethod: 'apiKey', subscriptionType: 'pro' }, { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'free' }]) {
    assert.equal(inspectClaudeAuth(JSON.stringify(status)).ready, false)
  }
  assert.equal(inspectClaudeAuth('not json').ready, false)
  const args = claudePrintArgs('sonnet', 'low')
  assert.equal(args[args.indexOf('--model') + 1], 'claude-sonnet-5-6')
  assert.equal(args[args.indexOf('--tools') + 1], '')
  assert.ok(args.includes('--strict-mcp-config') && args.includes('--no-session-persistence'))
})

test('Claude plan chat allows reading and project edits only, on a signed-in plan', () => {
  const policy = new RuntimePolicyBroker()
  const input = { runtimeMode: 'claude-plan', codexVersion: null, authMethod: 'none', canonicalWorkspace: '/tmp' } as const
  assert.equal(policy.authorize({ ...input, requestedPermission: 'read-only' }).allowed, false)
  assert.equal(policy.authorize({ ...input, claudePlanConnected: true, requestedPermission: 'read-only' }).allowed, true)
  assert.equal(policy.authorize({ ...input, claudePlanConnected: true, requestedPermission: 'workspace' }).allowed, true)
  for (const requestedPermission of ['ask-approval', 'auto', 'full-access'] as const) {
    assert.equal(policy.authorize({ ...input, claudePlanConnected: true, requestedPermission }).allowed, true)
    assert.equal(policy.authorize({ ...input, requestedPermission }).allowed, false)
  }
})

async function fakeClaude(lines: object[]) {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-fake-claude-'))
  const bin = join(dir, 'claude')
  await writeFile(bin, `#!/usr/bin/env node
const fs = require('fs')
if (process.argv[2] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' })); process.exit(0) }
fs.writeFileSync(${JSON.stringify(join(dir, 'seen.json'))}, JSON.stringify({ args: process.argv.slice(2), stdin: fs.readFileSync(0, 'utf8'), home: process.env.HOME, key: process.env.ANTHROPIC_API_KEY ?? null }))
for (const line of ${JSON.stringify(lines)}) console.log(JSON.stringify(line))
`)
  await chmod(bin, 0o755)
  return { dir, bin }
}

const init = (apiKeySource = 'none') => ({ type: 'system', subtype: 'init', apiKeySource })
const text = (t: string) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } })

async function turn(lines: object[], prompts = ['hi']) {
  const fake = await fakeClaude(lines)
  process.env.ANTHROPIC_API_KEY = 'must-not-leak'
  try {
    const adapter = new ClaudePlanCliAdapter(fake.bin, '/home/someone')
    assert.equal((await adapter.connect()).tier, 'Claude Max')
    const session = await adapter.createSession({ agentId: 'a', accountId: 'x', modelId: 'sonnet', effort: 'low', permission: 'read-only', workspace: '/tmp', instructions: '' })
    const runs = []
    for (const [i, prompt] of prompts.entries()) {
      const events = []
      for await (const e of adapter.run({ runId: 'r' + i, session, text: prompt })) events.push(e)
      runs.push(events)
    }
    return { runs, seen: JSON.parse(await readFile(join(fake.dir, 'seen.json'), 'utf8')) }
  } finally {
    delete process.env.ANTHROPIC_API_KEY
    await rm(fake.dir, { recursive: true, force: true })
  }
}

test('Streams the plan reply and keeps the conversation', async () => {
  const { runs, seen } = await turn([init(), text('Hel'), text('lo'), { type: 'result', subtype: 'success', result: 'Hello' }], ['first', 'second'])
  assert.deepEqual(runs[0].map(e => e.type), ['message.delta', 'message.delta', 'run.completed'])
  assert.equal(runs[0].filter(e => e.type === 'message.delta').map(e => (e as { text: string }).text).join(''), 'Hello')
  assert.equal(seen.home, '/home/someone')
  assert.equal(seen.key, null)
  assert.ok(seen.args.includes('--model') && seen.args.includes('claude-sonnet-5-6'))
  assert.deepEqual(JSON.parse(seen.stdin), { conversationHistory: [{ role: 'user', content: 'first' }, { role: 'assistant', content: 'Hello' }], latestUserMessage: 'second' })
})

test('Refuses API-key billing and tool use', async () => {
  const key = await turn([init('ANTHROPIC_API_KEY'), text('x'), { type: 'result', subtype: 'success', result: 'x' }])
  assert.equal(key.runs[0].at(-1)?.type, 'run.failed')
  assert.equal(key.runs[0].some(e => e.type === 'message.delta'), false)
  const tool = await turn([init(), { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use' } } }])
  assert.match(JSON.stringify(tool.runs[0].at(-1)), /CLAUDE_PLAN_TOOL_BLOCKED/)
  const limit = await turn([init(), { type: 'result', subtype: 'success', is_error: true, result: 'Usage limit reached' }])
  assert.match(JSON.stringify(limit.runs[0].at(-1)), /Usage limit reached/)
})

test('tools exist only inside a project and only for the chosen mode', () => {
  assert.equal(projectFolder('/home/someone/app', '/home/someone'), '/home/someone/app')
  assert.equal(projectFolder('/home/someone', '/home/someone'), null)
  assert.equal(projectFolder('/home', '/home/someone'), null)
  assert.equal(projectFolder('/', '/home/someone'), null)
  const value = (args: string[], flag: string) => args[args.indexOf(flag) + 1]
  assert.equal(value(claudePrintArgs('sonnet', 'low'), '--tools'), '')
  assert.equal(value(claudePrintArgs('sonnet', 'low', 'read-only'), '--tools'), 'Read,Grep,Glob')
  assert.equal(value(claudePrintArgs('sonnet', 'low', 'read-only'), '--permission-mode'), 'manual')
  assert.equal(value(claudePrintArgs('sonnet', 'low', 'workspace'), '--permission-mode'), 'acceptEdits')
  assert.doesNotMatch(claudePrintArgs('sonnet', 'low', 'workspace').join(' '), /Bash|bypass/)
  assert.equal(value(claudePrintArgs('sonnet', 'low', 'ask-approval'), '--permission-prompts'), 'host')
  assert.equal(value(claudePrintArgs('sonnet', 'low', 'auto'), '--permission-mode'), 'auto')
  assert.equal(value(claudePrintArgs('sonnet', 'low', 'full-access'), '--permission-mode'), 'bypassPermissions')
})
