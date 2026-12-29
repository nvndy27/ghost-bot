import assert from 'node:assert/strict'
import { access, chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ClaudePlanCliAdapter, claudeApiRetry, claudePrintArgs, inspectClaudeAuth, inspectClaudeModels, projectFolder } from '../packages/runtime-adapters/claude/claude-plan-cli.ts'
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

test('The plan offers the models Claude Code lists, each with its own effort levels', () => {
  assert.deepEqual(inspectClaudeModels([
    { value: 'default', resolvedModel: 'claude-opus-9' },
    { value: 'opus', resolvedModel: 'claude-opus-9', displayName: 'Opus 9', supportedEffortLevels: ['low', 'high', 'odd'] },
    { value: 'claude-small', displayName: 'Small' }, { value: 'locked', disabled: true }, { value: '--flag' }, null,
  ]), [{ id: 'opus', label: 'Opus 9', efforts: ['low', 'high'], defaultEffort: 'low', exact: 'claude-opus-9' },
    { id: 'claude-small', label: 'Small', efforts: [], defaultEffort: '' }])
  assert.deepEqual(inspectClaudeModels(undefined), [])
  assert.equal(claudePrintArgs('claude-small', '').includes('--effort'), false)
})

async function fakeClaude(lines: object[]) {
  const dir = await mkdtemp(join(tmpdir(), 'ghost-fake-claude-'))
  const bin = join(dir, 'claude')
  await writeFile(bin, `#!/usr/bin/env node
const fs = require('fs')
if (process.argv[2] === 'auth') { console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' })); process.exit(0) }
fs.writeFileSync(${JSON.stringify(join(dir, 'seen.json'))}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), stdin: fs.readFileSync(0, 'utf8'), home: process.env.HOME, key: process.env.ANTHROPIC_API_KEY ?? null }))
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
  // Claude Code holds the first turn, so only the new message is sent.
  assert.ok(seen.args.includes('--resume') && seen.args.includes('--disable-slash-commands'))
  assert.equal(seen.stdin, 'second')
})

test('A conversation is saved in Claude Code, and only /compact may run a command', async () => {
  const value = (args: string[], flag: string) => args[args.indexOf(flag) + 1]
  const first = claudePrintArgs('sonnet', 'low', undefined, { id: 'abc', resume: false })
  assert.equal(value(first, '--session-id'), 'abc')
  assert.ok(first.includes('--disable-slash-commands') && !first.includes('--no-session-persistence'))
  const compact = claudePrintArgs('sonnet', 'low', undefined, { id: 'abc', resume: true, compact: true })
  assert.equal(value(compact, '--resume'), 'abc')
  assert.equal(compact.includes('--disable-slash-commands'), false)

  const { runs, seen } = await turn([init(), { type: 'system', subtype: 'compact_boundary', compact_metadata: { pre_tokens: 4121, post_tokens: 997 } },
    { type: 'result', subtype: 'success', result: '' }], ['hi', '/compact'])
  assert.equal(seen.stdin, '/compact')
  assert.deepEqual(runs[1]!.map(e => e.type), ['message.delta', 'run.completed'])
  assert.match(JSON.stringify(runs[1]), /4121 → 997/)
})

test('Outside a project, a chosen mode runs with its tools in the bot folder and reading alone gets none', async () => {
  const home = await mkdtemp(join(tmpdir(), 'ghost-fake-home-'))
  const fake = await fakeClaude([init(), text('ok'), { type: 'result', subtype: 'success', result: 'ok' }])
  try {
    const adapter = new ClaudePlanCliAdapter(fake.bin, home)
    await adapter.connect()
    for (const [permission, tools, cwd] of [['auto', 'auto', home], ['full-access', 'bypassPermissions', home], ['read-only', undefined, undefined]] as const) {
      const session = await adapter.createSession({ agentId: 'a', accountId: 'x', modelId: 'sonnet', effort: 'low', permission, workspace: home, instructions: '' })
      const events = []
      for await (const e of adapter.run({ runId: permission, session, text: 'hi' })) events.push(e)
      assert.equal(events.at(-1)?.type, 'run.completed')
      const seen = JSON.parse(await readFile(join(fake.dir, 'seen.json'), 'utf8'))
      if (cwd) assert.equal(await realpath(seen.cwd), await realpath(cwd))
      else assert.notEqual(await realpath(home), seen.cwd)
      if (tools) assert.equal(seen.args[seen.args.indexOf('--permission-mode') + 1], tools)
      else assert.equal(seen.args[seen.args.indexOf('--tools') + 1], '')
    }
    await access(home)
  } finally {
    await rm(home, { recursive: true, force: true })
    await rm(fake.dir, { recursive: true, force: true })
  }
})

test('A step passes on what it returned, or why it failed', async () => {
  const use = (id: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: id } }] } })
  const result = (id: string, more: object) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, ...more }] } })
  const { runs } = await turn([init(), use('a'), result('a', { content: 'line one' }), use('b'), result('b', { is_error: true, content: [{ type: 'text', text: 'File does not exist.' }] }),
    { type: 'result', subtype: 'success', result: 'ok' }])
  assert.deepEqual(runs[0]!.flatMap(e => e.type === 'tool.completed' ? [[e.callId, e.summary, e.output]] : []),
    [['a', 'ok', 'line one'], ['b', 'failed', 'File does not exist.']])
})

test('a saved file is named for the conflict check, only when it worked and only inside the project', async () => {
  const use = (id: string, name: string, file_path: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: { file_path } }] } })
  const result = (id: string, is_error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content: 'x' }] } })
  const { runs } = await turn([init(), use('a', 'Edit', '/tmp/shop/a.ts'), result('a'), use('b', 'Write', '/tmp/shop/b.ts'), result('b', true), use('c', 'Write', '/etc/passwd'), result('c'),
    use('d', 'Read', '/tmp/shop/d.ts'), result('d'), { type: 'result', subtype: 'success', result: 'ok' }])
  assert.deepEqual(runs[0]!.flatMap(e => e.type === 'tool.completed' ? [[e.callId, e.writtenPaths]] : []), [['a', ['shop/a.ts']], ['b', undefined], ['c', undefined], ['d', undefined]])
})

test('a saved file says how many lines changed, when Claude Code tells it', async () => {
  const use = (id: string) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Edit', input: { file_path: `/tmp/shop/${id}.ts` } }] } })
  const result = (id: string, tool_use_result: unknown) => ({ type: 'user', tool_use_result, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x' }] } })
  const { runs } = await turn([init(), use('a'), result('a', { structuredPatch: [{ lines: [' same', '-old', '+new', '+more'] }, { lines: ['+end'] }] }), use('b'), result('b', { type: 'create', content: 'one\ntwo\n', structuredPatch: [] }),
    use('c'), result('c', 'nothing known'), { type: 'result', subtype: 'success', result: 'ok' }])
  assert.deepEqual(runs[0]!.flatMap(e => e.type === 'tool.completed' ? e.edits ?? [] : []).map(({ added, removed }) => [added, removed]), [[3, 1], [2, 0], [undefined, undefined]])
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

test('Claude Code retrying the API is a reconnect, not silence', () => {
  assert.deepEqual(claudeApiRetry({ type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10, error_status: 529, retry_delay_ms: 2000 }),
    { type: 'run.reconnecting', attempt: 2, maxAttempts: 10, message: 'Claude answered 529' })
  assert.deepEqual(claudeApiRetry({ type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 10, error_status: null }),
    { type: 'run.reconnecting', attempt: 1, maxAttempts: 10, message: 'Connection problem' })
  assert.equal(claudeApiRetry({ type: 'system', subtype: 'init' }), null)
})

test('Each API retry reaches the chat, then the reply', async () => {
  const retry = (attempt: number) => ({ type: 'system', subtype: 'api_retry', attempt, max_retries: 10, error_status: 529 })
  const { runs } = await turn([init(), retry(1), retry(2), retry(3), retry(4), retry(5), text('Hello'), { type: 'result', subtype: 'success', result: 'Hello' }])
  assert.deepEqual(runs[0].map(e => e.type), [...Array(5).fill('run.reconnecting'), 'message.delta', 'run.completed'])
})
