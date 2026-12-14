import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'
import { InMemoryTestSecretStore } from '../apps/daemon/src/secrets/store.ts'
import { AnthropicClaudeApiAdapter } from '../packages/runtime-adapters/claude/anthropic-claude-api.ts'
import { GoogleGeminiApiAdapter } from '../packages/runtime-adapters/gemini/google-gemini-api.ts'

async function apiJson<T>(
  port: number,
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const text = await res.text()
  const data = (text ? JSON.parse(text) : {}) as T
  return { status: res.status, data }
}

async function waitForRunTerminal(
  port: number,
  token: string,
  runId: string,
  timeoutMs = 8000,
): Promise<{ status: string; error: { code: string; message: string } | null }> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const res = await apiJson<{ status: string; error: { code: string; message: string } | null }>(
      port,
      token,
      'GET',
      `/runs/${runId}`,
    )
    assert.equal(res.status, 200)
    if (['completed', 'failed', 'cancelled', 'interrupted'].includes(res.data.status)) {
      return res.data
    }
    await new Promise((r) => setTimeout(r, 30))
  }
  throw new Error(`Timed out waiting for run ${runId}`)
}

test('Cross-provider conversation keeps session history across Claude models and Gemini turns', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'ghost-cross-provider-'))
  chmodSync(tempRoot, 0o700)
  const dataDir = join(tempRoot, 'data')
  const workspaceDir = join(tempRoot, 'workspace')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(workspaceDir, { recursive: true })
  chmodSync(workspaceDir, 0o700)

  const secretStore = new InMemoryTestSecretStore()
  const authToken = `xprov-token-${randomUUID()}`

  const claudePayloads: Array<{ model?: string; messages?: Array<{ role: string; content: string }> }> = []
  const geminiPayloads: Array<{ url: string; contents?: Array<{ role: string; parts: Array<{ text: string }> }> }> = []

  const claudeAdapter = new AnthropicClaudeApiAdapter({
    resolveApiKey: () =>
      secretStore.resolveProviderSecret({
        ownerId: 'local-user',
        providerId: 'anthropic',
        accountRef: 'default',
      }),
    isExecutionAuthorized: () => true,
    getCredentialGeneration: () => 1,
    transport: async (url, init) => {
      if (url.endsWith('/v1/messages')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          model?: string
          messages?: Array<{ role: string; content: string }>
        }
        claudePayloads.push(body)
        const sse =
          `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","model":"${body.model}","usage":{"input_tokens":5}}}\n\n` +
          `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Claude reply (${body.model})"}}\n\n` +
          `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":4}}\n\n` +
          `event: message_stop\ndata: {"type":"message_stop"}\n\n`
        return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      }
      return new Response('Not found', { status: 404 })
    },
  })

  const geminiAdapter = new GoogleGeminiApiAdapter({
    resolveApiKey: () =>
      secretStore.resolveProviderSecret({
        ownerId: 'local-user',
        providerId: 'gemini',
        accountRef: 'default',
      }),
    isExecutionAuthorized: () => true,
    getCredentialGeneration: () => 1,
    getAccountRef: () => 'default',
    transport: async (url, init) => {
      if (url.includes(':streamGenerateContent')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          contents?: Array<{ role: string; parts: Array<{ text: string }> }>
        }
        geminiPayloads.push({ url, contents: body.contents })
        const sse =
          `data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Gemini reply"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":3}}\n\n`
        return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      }
      return new Response('Not found', { status: 404 })
    },
  })

  const daemon = new GhostBotDaemon({
    authToken,
    port: 0,
    dataDir,
    runtimeMode: 'mock',
    secretStore,
    testProviderAdapters: {
      'claude-api': claudeAdapter,
      'gemini-api': geminiAdapter,
    },
  })

  try {
    const info = await daemon.start()
    const port = Number(new URL(info.address).port)

    await apiJson(port, authToken, 'PUT', '/claude/credential', { apiKey: 'sk-ant-test-1234567890' })
    await apiJson(port, authToken, 'PUT', '/claude/authorization', { authorized: true })
    await apiJson(port, authToken, 'PUT', '/gemini/credential', { apiKey: 'AIzaSyDummyTestKey123456' })
    await apiJson(port, authToken, 'PUT', '/gemini/authorization', { authorized: true })

    // Create bot on Claude model A and start single shared conversation
    const botRes = await apiJson<{ id: string }>(port, authToken, 'POST', '/bots', {
      name: 'Multi-Model Bot',
      runtimeId: 'claude-api',
      modelId: 'claude-sonnet-4-6',
      effort: 'medium',
      permission: 'read-only',
      workspacePath: workspaceDir,
      instructions: 'Be concise.',
      avatar: { kind: 'preset', shape: 'ghost', color: '#418D79', eyes: 'classic', rotation: 0, animation: false },
    })
    assert.equal(botRes.status, 201)
    const botId = botRes.data.id

    const sessRes = await apiJson<{ id: string }>(port, authToken, 'POST', '/sessions', {
      agentId: botId,
      title: 'Unified multi-provider chat',
    })
    assert.equal(sessRes.status, 201)
    const sessionId = sessRes.data.id

    // Turn 1: Claude Sonnet 4.6
    const run1 = await apiJson<{ run: { id: string } }>(port, authToken, 'POST', '/runs', {
      sessionId,
      idempotencyKey: `k1-${randomUUID()}`,
      text: 'Turn 1 question',
    })
    assert.equal(run1.status, 201)
    assert.equal((await waitForRunTerminal(port, authToken, run1.data.run.id)).status, 'completed')

    // Turn 2: Switch model inside Claude -> must reuse exact same sessionId & pass Turn 1 history
    await apiJson(port, authToken, 'PATCH', `/bots/${botId}`, { modelId: 'claude-opus-4-6' })
    const run2 = await apiJson<{ run: { id: string } }>(port, authToken, 'POST', '/runs', {
      sessionId,
      idempotencyKey: `k2-${randomUUID()}`,
      text: 'Turn 2 with different Claude model',
    })
    assert.equal(run2.status, 201)
    assert.equal((await waitForRunTerminal(port, authToken, run2.data.run.id)).status, 'completed')
    assert.equal(claudePayloads[1]?.model, 'claude-opus-4-6')
    assert.ok(
      claudePayloads[1]?.messages?.some((m) => m.role === 'user' && m.content.includes('Turn 1 question')),
      'Second Claude model should receive Turn 1 user message in canonical history',
    )

    // Turn 3: Switch provider to Gemini inside the EXACT SAME sessionId
    await apiJson(port, authToken, 'PATCH', `/bots/${botId}`, {
      runtimeId: 'gemini-api',
      modelId: 'gemini-2.5-flash',
    })
    const inspRes = await apiJson<{ resumable: boolean }>(port, authToken, 'GET', `/sessions/${sessionId}/inspect`)
    assert.equal(inspRes.status, 200)
    assert.equal(inspRes.data.resumable, true)

    const run3 = await apiJson<{ run: { id: string } }>(port, authToken, 'POST', '/runs', {
      sessionId,
      idempotencyKey: `k3-${randomUUID()}`,
      text: 'Turn 3 ask Gemini',
    })
    assert.equal(run3.status, 201)
    assert.equal((await waitForRunTerminal(port, authToken, run3.data.run.id)).status, 'completed')
    assert.ok(geminiPayloads[0]?.url.includes('gemini-2.5-flash'))
    assert.ok(
      geminiPayloads[0]?.contents?.some(
        (c) => c.role === 'model' && c.parts.some((p) => p.text.includes('Claude reply (claude-opus-4-6)')),
      ),
      'Gemini should receive prior Claude assistant reply in canonical history',
    )

    // Verify all 6 messages remain in the single continuous session
    const msgsRes = await apiJson<{ messages: Array<{ role: string; text: string }> }>(
      port,
      authToken,
      'GET',
      `/sessions/${sessionId}/messages`,
    )
    assert.equal(msgsRes.status, 200)
    assert.equal(msgsRes.data.messages.length, 6)
  } finally {
    await daemon.stop()
    rmSync(tempRoot, { recursive: true, force: true })
  }
})
