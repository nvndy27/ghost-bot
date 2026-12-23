import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import test from 'node:test'
import { antigravityCliArgs, saveImages } from '../packages/runtime-adapters/antigravity/antigravity-cli.ts'
import { AnthropicClaudeApiAdapter } from '../packages/runtime-adapters/claude/anthropic-claude-api.ts'
import { GoogleGeminiApiAdapter } from '../packages/runtime-adapters/gemini/google-gemini-api.ts'
import { KimiAcpAdapter, type KimiAcpTransport } from '../packages/runtime-adapters/kimi/kimi-acp.ts'
import { OllamaLocalAdapter } from '../packages/runtime-adapters/ollama/ollama-adapter.ts'
import { LmStudioLocalAdapter } from '../packages/runtime-adapters/openai-compat/lmstudio-adapter.ts'
import type { AgentEvent, AgentRuntime } from '@ghost-bot/shared-types/runtime'

const image = { mime: 'image/png', data: Buffer.from('picture').toString('base64') }

async function send(adapter: AgentRuntime, modelId: string): Promise<AgentEvent | undefined> {
  const session = await adapter.createSession({ agentId: 'b', accountId: 'local', modelId, permission: 'read-only', workspace: '/tmp', instructions: '' })
  let last: AgentEvent | undefined
  for await (const event of adapter.run({ runId: 'r', session, text: 'look', attachments: [image] })) last = event
  return last
}

test('each API provider receives the image in its own format', async t => {
  let body: { messages?: unknown[]; contents?: unknown[] } = {}
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    if (init?.method !== 'POST' || String(url).endsWith('/api/show')) return Response.json({ version: '1', models: [{ name: 'llava' }], data: [{ id: 'local' }] })
    body = JSON.parse(String(init.body))
    return new Response('{}', { status: 500 })
  })
  const key = { resolveApiKey: () => 'test-key', isExecutionAuthorized: () => true }

  await send(new AnthropicClaudeApiAdapter(key), 'claude-opus-5-5')
  assert.deepEqual(body.messages?.at(-1), { role: 'user', content: [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: image.data } }, { type: 'text', text: 'look' }] })

  await send(new GoogleGeminiApiAdapter(key), 'gemini-2.5-flash')
  assert.deepEqual(body.contents?.at(-1), { role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: image.data } }, { text: 'look' }] })

  await send(new OllamaLocalAdapter({ baseUrl: 'http://127.0.0.1:11434' }), 'llava')
  assert.deepEqual(body.messages?.at(-1), { role: 'user', content: 'look', images: [image.data] })

  await send(new LmStudioLocalAdapter({ baseUrl: 'http://127.0.0.1:1234/v1', isExecutionAuthorized: () => true }), 'local')
  assert.deepEqual(body.messages?.at(-1), { role: 'user', content: [
    { type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${image.data}` } }] })
})

test('Kimi receives images only when its CLI says it can', async () => {
  for (const able of [true, false]) {
    let prompt: unknown
    const transport: KimiAcpTransport = {
      async sendRequest(method, params = {}) {
        if (method === 'initialize') return { protocolVersion: 1, authenticated: true, models: [{ id: 'k' }], agentCapabilities: { promptCapabilities: { image: able } } }
        if (method === 'session/new') return { sessionId: 's' }
        if (method === 'session/prompt') { prompt = params.prompt; return { stopReason: 'end_turn' } }
        return {}
      },
      sendNotification() {}, respondToAgentRequest() {},
      onNotification: () => () => {}, onAgentRequest: () => () => {}, onClose: () => () => {},
      close: async () => ({ confirmed: true }),
    }
    const last = await send(new KimiAcpAdapter({ transportFactory: () => transport, isExecutionAuthorized: () => true }), 'k')
    assert.equal(last?.type, able ? 'run.completed' : 'run.failed')
    assert.deepEqual(prompt, able ? [{ type: 'text', text: 'look' }, { type: 'image', mimeType: 'image/png', data: image.data }] : undefined)
  }
})

test('Antigravity commands read images from a folder they are given', async () => {
  const saved = await saveImages([image, { ...image, mime: 'image/jpeg' }])
  try {
    const paths = saved.note.trim().split('\n').slice(1)
    assert.deepEqual(paths.map(path => path.slice(saved.dir.length + 1)), ['image-1.png', 'image-2.jpeg'])
    assert.equal(await readFile(paths[0]!, 'utf8'), 'picture')
    for (const mode of ['auto', 'full-access'] as const) {
      const args = antigravityCliArgs(mode, 'm', 'low', saved.dir)
      assert.equal(args[args.indexOf('--add-dir') + 1], saved.dir)
    }
    assert.ok(!antigravityCliArgs('auto', 'm', 'low').includes('--add-dir'))
  } finally { await rm(saved.dir, { recursive: true, force: true }) }
})
