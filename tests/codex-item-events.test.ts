import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { CodexAppServerAdapter } from '../packages/runtime-adapters/codex/codex-app-server.ts'
import type { AgentEvent } from '../packages/shared-types/runtime.ts'

// mock Codex app-server. The order of events is the one codex-cli 0.180.0 sent for the same model output.
const server = `
const rl = require('node:readline').createInterface({ input: process.stdin });
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') out({ id: msg.id, result: { userAgent: 'codex-mock/0.180.0' } });
  else if (msg.method === 'account/read') out({ id: msg.id, result: { account: { type: 'chatgpt', email: 'u@example.invalid', planType: 'plus' }, requiresOpenaiAuth: true } });
  else if (msg.method === 'thread/start') out({ id: msg.id, result: { thread: { id: 'thr-1' } } });
  else if (msg.method === 'turn/start') {
    const p = { threadId: 'thr-1', turnId: 'turn-1' };
    out({ id: msg.id, result: { turn: { id: 'turn-1' } } });
    const item = (type, id, extra) => { for (const at of ['started', 'completed']) out({ method: 'item/' + at, params: { ...p, item: { type, id, ...extra } } }); };
    const say = (itemId, delta) => out({ method: 'item/agentMessage/delta', params: { ...p, ...(itemId ? { itemId } : {}), delta } });
    const mode = msg.params.input[0].text;
    item('userMessage', 'u1'); item('reasoning', 'r1');
    if (mode === 'plain') say('m1', 'hello');
    else if (mode === 'overlap') {
      say('m1', 'M');
      item('commandExecution', 'c1', { command: 'echo hi', exitCode: 0, status: 'completed' });
      say('m1', 'ình đang làm.');
      item('reasoning', 'r2');
      say('m2', 'Xong.');
    } else if (mode === 'unknown') { item('somethingNew', 'x1'); say('m1', 'hello'); }
    else { say('', 'one'); item('commandExecution', 'c1', { command: 'echo hi', exitCode: 0, status: 'completed' }); say('', 'two'); }
    out({ method: 'turn/completed', params: { threadId: 'thr-1', turn: { id: 'turn-1', status: 'completed' } } });
  }
});
`

async function collect(text: string): Promise<AgentEvent[]> {
  const profileDir = await mkdtemp(join(tmpdir(), 'ghost-bot-codex-items-'))
  const adapter = new CodexAppServerAdapter({
    profileDir,
    command: process.execPath,
    args: ['-e', server],
    permissionEvidence: { sandboxEnforced: true, approvalEnforced: true, sensitiveActionsEnforced: true, verifiedModes: ['read-only'] },
  })
  try {
    const session = await adapter.createSession({ agentId: 'a1', accountId: 'acc1', modelId: 'gpt-5-codex', permission: 'read-only', workspace: profileDir, instructions: '' })
    const events: AgentEvent[] = []
    for await (const ev of adapter.run({ runId: 'run-1', session, text })) events.push(ev)
    return events
  } finally {
    await adapter.close()
    await rm(profileDir, { recursive: true, force: true })
  }
}
const tools = (events: AgentEvent[]) => events.flatMap(e => e.type === 'tool.started' || e.type === 'tool.completed' ? [e.type + ' ' + e.tool] : [])
const written = (events: AgentEvent[]) => events.map(e => e.type === 'message.delta' ? e.text : '').join('')

test('the prompt itself and thinking are not tools, so a text-only reply reports none', async () => {
  const events = await collect('plain')
  assert.deepEqual(tools(events), [])
  assert.equal(written(events), 'hello')
  assert.equal(events.at(-1)?.type, 'run.completed')
})

test('a real step is still a tool, and so is a kind of item this version does not know', async () => {
  assert.deepEqual(tools(await collect('overlap')), ['tool.started commandExecution', 'tool.completed commandExecution'])
  assert.deepEqual(tools(await collect('unknown')), ['tool.started somethingNew', 'tool.completed somethingNew'])
})

test('a step that runs while Codex writes does not cut the message in two; the next message is a new paragraph', async () => {
  assert.equal(written(await collect('overlap')), 'Mình đang làm.\n\nXong.')
  assert.equal(written(await collect('no item ids')), 'one\n\ntwo')
})
