import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { OllamaLocalAdapter } from '../packages/runtime-adapters/ollama/ollama-adapter.ts'
import { openGhostBotDatabase } from '../apps/daemon/src/db/client.ts'
import { seedInitialBotsIfNeeded } from '../apps/daemon/src/db/seed.ts'
import { RunOrchestrator } from '../apps/daemon/src/execution/orchestrator.ts'
import { RuntimePolicyBroker } from '../apps/daemon/src/runtime/policy-broker.ts'
import { RuntimeRegistry } from '../apps/daemon/src/runtime/registry.ts'
import { SessionRepository } from '../apps/daemon/src/sessions/repository.ts'
import { runPrompt, agentState } from '../apps/desktop/src/workspace/terminalAgent.ts'
import { looksRunning, pasteIntoTerminal, readTerminalOutput, registerTerminal, setChatSeesTerminal, terminalReport } from '../apps/desktop/src/workspace/terminalLink.ts'

const stored = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value) } } })

// Made-up values in the shapes of real keys.
const output = 'echo ghp_FAKEfakeFAKEfake1234\nAWS_SECRET_ACCESS_KEY=fakeAwsValue123\nmatkhau=fakepass password: 123456'
const fakes = ['ghp_FAKE', 'fakeAwsValue123', 'fakepass', '123456']

test('a finished terminal is not sent back while Terminal is off, and is masked when on', () => {
  setChatSeesTerminal(false)
  assert.equal(terminalReport('Terminal 1', output, 'run it'), null)
  setChatSeesTerminal(true)
  for (const fake of fakes) assert.ok(!terminalReport('Terminal 1', output, 'run it')!.includes(fake), fake)
})

test('a command with a hidden secret never reaches a terminal', async () => {
  const sent: string[] = []
  const release = registerTerminal('p', { label: 'Terminal 1', projectId: 'x', send: async (data: string) => { sent.push(data) },
    terminal: () => ({ modes: {}, buffer: { active: { length: 0, getLine: () => undefined } } }) as never })
  try {
    await runPrompt('k', 'Terminal 1', 'echo [REDACTED] password=hunter2', 'x', () => {})
    assert.equal(agentState('k')?.phase, 'error')
    assert.match(await pasteIntoTerminal('curl -H "[hidden]"'), /^Not run/)
    assert.deepEqual(sent, [])
  } finally {
    release()
  }
})

test('the provider receives the same redacted text that is stored', async () => {
  const bodies: string[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.url === '/api/version') return void res.end('{"version":"0.5.0"}')
    if (req.url === '/api/tags') return void res.end('{"models":[{"name":"llama3.2:1b","model":"llama3.2:1b"}]}')
    if (req.url === '/api/chat') {
      bodies.push(body)
      return void res.end(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, done: true }) + '\n')
    }
    res.end('{}')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  const dataDir = await mkdtemp(join(tmpdir(), 'ghost-redact-'))
  const db = await openGhostBotDatabase(dataDir)
  try {
    seedInitialBotsIfNeeded(db)
    const now = new Date().toISOString()
    db.sqlite.prepare(`INSERT INTO agents (id, name, description, instructions, avatar_json, runtime_id, model_id, effort, workspace_path, permission_mode, created_at, updated_at)
      VALUES ('o', 'O', '', 'x', '{}', 'ollama', 'llama3.2:1b', 'medium', ?, 'read-only', ?, ?)`).run(dataDir, now, now)
    db.sqlite.prepare(`INSERT INTO sessions (id, agent_id, account_id, runtime_id, external_session_id, title, created_at, updated_at)
      VALUES ('s', 'o', 'ollama:local', 'ollama', NULL, 'S', ?, ?)`).run(now, now)
    const adapter = new OllamaLocalAdapter({ baseUrl: `http://127.0.0.1:${port}` })
    const registry = new RuntimeRegistry({ runtimeMode: 'mock', ollamaAdapter: adapter })
    registry.registerPersistentAdapter('ollama', adapter)
    const orchestrator = new RunOrchestrator(db, {
      runtimeRegistry: registry,
      policyBroker: new RuntimePolicyBroker(),
      getProviderPolicyInput: async (_id, permission, canonicalWorkspace) => ({ accountKey: 'ollama:local', policyInput: {
        runtimeMode: 'ollama', codexVersion: null, authMethod: 'none', requestedPermission: permission, canonicalWorkspace,
        ollamaExecutionAuthorized: true, ollamaAvailable: true, ollamaLoopbackVerified: true, ollamaLocalOnlyVerified: true } }),
    })
    const text = 'use ghp_FAKEfakeFAKEfake1234 please'
    const key = randomUUID()
    const { run } = await orchestrator.startRun({ sessionId: 's', idempotencyKey: key, text })
    for (let i = 0; i < 100 && orchestrator.getRun(run.id).status !== 'completed'; i++) await new Promise(r => setTimeout(r, 30))
    const shown = new SessionRepository(db).getSessionMessages('s').messages.find(m => m.role === 'user')!
    assert.ok(bodies.length, 'nothing was sent')
    assert.ok(!bodies.join('').includes('ghp_FAKE'))
    assert.ok(bodies.join('').includes('use [REDACTED] please'))
    assert.match(JSON.stringify(shown), /use \[REDACTED\] please/)
    // The same message sent twice is still the same message.
    await orchestrator.startRun({ sessionId: 's', idempotencyKey: key, text })
    await orchestrator.stop()
  } finally {
    db.close()
    server.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('an archived conversation can be brought back', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'ghost-undo-'))
  const db = await openGhostBotDatabase(dataDir)
  try {
    seedInitialBotsIfNeeded(db)
    const sessions = new SessionRepository(db)
    const { id } = sessions.createSession({ agentId: 'developer' })
    sessions.archiveSession(id)
    sessions.unarchiveSession(id)
    assert.equal(sessions.getSession(id).archivedAt, null)
  } finally {
    db.close()
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('a silent command in a mostly empty screen still counts as running', () => {
  const screen = (...lines: string[]) => ({ label: 'T', projectId: 'x', send: async () => {},
    terminal: () => ({ buffer: { active: { length: 50,
      getLine: (row: number) => ({ isWrapped: false, translateToString: () => lines[row] ?? '' }) } } }) as never })
  const busy = registerTerminal('busy', screen('PS C:\\p> Start-Sleep 60'))
  const idle = registerTerminal('idle', screen('PS C:\\p> ls', 'a.txt', 'PS C:\\p>'))
  try {
    assert.equal(looksRunning(readTerminalOutput('busy', 5)), true)
    assert.equal(looksRunning(readTerminalOutput('idle', 5)), false)
  } finally { busy(); idle() }
})
