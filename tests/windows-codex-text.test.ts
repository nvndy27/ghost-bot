import assert from 'node:assert/strict'
import test from 'node:test'
import type { JsonRpcNotification, JsonRpcStdioClient } from '../packages/runtime-adapters/json-rpc-client.ts'
import { runWindowsCodexText } from '../packages/runtime-adapters/codex/windows-codex-text.ts'

type Request = JsonRpcStdioClient['request']

function fixture(accountType: string, events: string[] = ['reply', 'done'], controller = new AbortController()) {
  let listener: ((event: JsonRpcNotification) => void) | undefined
  const calls: string[] = []
  function event(value: string) {
    if (value === 'cancel') return controller.abort()
    if (value === 'done') listener?.({
      method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } },
    })
    else listener?.({
      method: 'item/completed', params: { threadId: value === 'foreign' ? 'elsewhere' : 'thread', turnId: 'turn',
        item: value === 'tool' ? { type: 'commandExecution' }
          : { type: 'agentMessage', text: value === 'long' ? 'x'.repeat(17 * 1024) : 'Example reply' } },
    })
  }
  const request = (async (method: string, params: unknown) => {
    calls.push(method)
    switch (method) {
      case 'account/read': return { requiresOpenaiAuth: true, account: { type: accountType } }
      case 'thread/start':
        assert.deepEqual(params, { cwd: 'empty', ephemeral: true, modelProvider: 'openai',
          approvalPolicy: 'never', sandbox: 'read-only', environments: [] })
        return { thread: { id: 'thread' } }
      case 'turn/start':
        assert.deepEqual(params, { threadId: 'thread', input: [{ type: 'text', text: 'Hello' }],
          approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly', networkAccess: false }, environments: [] })
        for (const value of events) event(value)
        return { turn: { id: 'turn' } }
      default: throw new Error('Unexpected request')
    }
  }) as Request
  return { calls, start: (text = 'Hello') => runWindowsCodexText(request, fn => {
    listener = fn
    return () => { listener = undefined }
  }, 'empty', text, controller.signal) }
}

test('requires a genuine ChatGPT account before any thread or turn', async () => {
  const f = fixture('apiKey')
  await assert.rejects(f.start(), /ChatGPT account is required/)
  assert.deepEqual(f.calls, ['account/read'])
})

test('sends one bounded text turn and uses only events for that thread', async () => {
  const f = fixture('chatgpt', ['foreign', 'reply', 'done'])
  assert.equal(await f.start(), 'Example reply')
  assert.deepEqual(f.calls, ['account/read', 'thread/start', 'turn/start'])
})

test('rejects non-text events or oversized replies before delivering output', async () => {
  await assert.rejects(fixture('chatgpt', ['tool', 'reply', 'done']).start(), /Unexpected non-text/)
  await assert.rejects(fixture('chatgpt', ['long', 'done']).start(), /Invalid Codex text response/)
})

test('rejects invalid prompts and withholds output when cancelled', async () => {
  const f = fixture('chatgpt')
  await assert.rejects(f.start('a'.repeat(1501)), /Invalid text prompt/)
  assert.deepEqual(f.calls, [])
  await assert.rejects(fixture('chatgpt', ['cancel', 'reply', 'done']).start(), /cancelled/)
})
