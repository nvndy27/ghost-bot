import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { CodexAppServerAdapter } from '../packages/runtime-adapters/codex/codex-app-server.ts'
import type { AgentEvent } from '../packages/shared-types/runtime.ts'

// mock Codex app-server: reports a lost connection it retries itself, then answers (or gives up).
const server = `
const rl = require('node:readline').createInterface({ input: process.stdin });
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') out({ id: msg.id, result: { userAgent: 'codex-mock/0.172.0' } });
  else if (msg.method === 'account/read') out({ id: msg.id, result: { account: { type: 'chatgpt', email: 'u@example.invalid', planType: 'plus' }, requiresOpenaiAuth: true } });
  else if (msg.method === 'thread/start') out({ id: msg.id, result: { thread: { id: 'thr-1' } } });
  else if (msg.method === 'turn/start') {
    const turnId = 'turn-1';
    out({ id: msg.id, result: { turn: { id: turnId } } });
    const p = { threadId: 'thr-1', turnId };
    out({ method: 'error', params: { ...p, willRetry: true, error: { message: 'stream disconnected before completion' } } });
    out({ method: 'error', params: { ...p, willRetry: true, error: { message: 'stream disconnected before completion' } } });
    if (msg.params.input[0].text === 'give-up') {
      out({ method: 'error', params: { ...p, willRetry: false, error: { message: 'Reconnecting failed' } } });
      return;
    }
    out({ method: 'item/agentMessage/delta', params: { ...p, itemId: 'i1', delta: 'hello' } });
    out({ method: 'turn/completed', params: { threadId: 'thr-1', turn: { id: turnId, status: 'completed' } } });
  }
});
`

async function collect(text: string): Promise<AgentEvent[]> {
  const profileDir = await mkdtemp(join(tmpdir(), 'ghost-bot-codex-retry-'))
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

test('a Codex error with willRetry keeps the turn and reports each reconnect', async () => {
  const events = await collect('hi')
  const reconnects = events.filter(e => e.type === 'run.reconnecting')
  assert.deepEqual(reconnects.map(e => e.type === 'run.reconnecting' && [e.attempt, e.message]), [
    [1, 'stream disconnected before completion'],
    [2, 'stream disconnected before completion'],
  ])
  assert.ok(events.some(e => e.type === 'message.delta' && e.text === 'hello'))
  assert.equal(events.at(-1)?.type, 'run.completed')
  assert.ok(!events.some(e => e.type === 'run.failed'))
})

test('a Codex error without willRetry ends the turn with the message from error.message', async () => {
  const events = await collect('give-up')
  const last = events.at(-1)
  assert.equal(last?.type, 'run.failed')
  assert.equal(last?.type === 'run.failed' && last.message, 'Reconnecting failed')
})
