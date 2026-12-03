import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { JsonRpcStdioClient } from '../packages/runtime-adapters/json-rpc-client.ts'
import { windowsCodexAuthEnvironment, windowsCodexSha256 } from '../packages/runtime-adapters/codex/windows-codex-auth.ts'

const native = process.platform === 'win32' && process.arch === 'x64'
const localDiagnostic = process.argv[3] === '--local-diagnostic' && process.platform === 'linux'
assert(native || localDiagnostic, 'Requires native Windows x64')
assert(process.argv.length === (localDiagnostic ? 4 : 3), 'Pass the official Codex executable')
const executable = await realpath(resolve(process.argv[2]))
if (native) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(executable)) hash.update(chunk)
  assert.equal(hash.digest('hex'), windowsCodexSha256, 'Unexpected Windows Codex executable')
  assert(process.env.SystemRoot, 'Windows system folder unavailable')
}
const root = await mkdtemp(join(await realpath(process.env.RUNNER_TEMP || tmpdir()), 'ghost-codex-text-'))
const home = join(root, 'profile')
const cwd = join(root, 'empty')
let client
let seen = false
let complete
const captured = new Promise(resolve => { complete = resolve })
const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/responses') {
    res.writeHead(404).end()
    return
  }
  const data = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 1024 * 1024) return req.destroy()
    data.push(chunk)
  }
  let request
  try { request = JSON.parse(Buffer.concat(data).toString('utf8')) }
  catch { /* malformed payload fails the assertion below */ }
  if (!seen) {
    seen = true
    complete({ request, authorization: req.headers.authorization })
  }
  // Never return a model reply or tool request. This fixture only inspects the outbound envelope.
  res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":{"message":"Fixture stopped before inference"}}')
})
let timeout
try {
  for (const p of [home, cwd, ...['tmp', 'local', 'roaming'].map(name => join(home, name))]) await mkdir(p)
  await new Promise((done, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', done)
  })
  const port = server.address().port
  const config = [
    'model_providers.fixture.name="Ghost Bot loopback test"',
    `model_providers.fixture.base_url="http://127.0.0.1:${port}/v1"`,
    'model_providers.fixture.wire_api="responses"',
    'model_providers.fixture.requires_openai_auth=false',
    'model_providers.fixture.request_max_retries=0',
    'model_providers.fixture.stream_max_retries=0',
    'model_providers.fixture.supports_websockets=false',
    'features.shell_tool=false',
    'features.apps=false',
    'features.plugins=false',
    'features.multi_agent=false',
    'features.multi_agent_v2=false',
    'features.image_generation=false',
    'features.browser_use=false',
    'features.computer_use=false',
    'features.hooks=false',
    'features.goals=false',
    'features.view_image=false',
    'features.default_mode_request_user_input=false',
    'tools.experimental_request_user_input.enabled=false',
    'features.memories=false',
    'features.tool_search=false',
    'tools.update_plan.enabled=false',
    'project_doc_max_bytes=0',
    'include_environment_context=false',
    'include_permissions_instructions=false',
    'allow_login_shell=false',
    'web_search="disabled"',
    'approval_policy="never"',
    'sandbox_mode="read-only"',
  ]
  const env = native ? windowsCodexAuthEnvironment(home, process.env.SystemRoot)
    : { PATH: '/usr/bin:/bin', HOME: home, CODEX_HOME: home, TMPDIR: join(home, 'tmp') }
  const unexpectedRequests = []
  client = new JsonRpcStdioClient({
    command: executable,
    args: [...config.flatMap(option => ['-c', option]), 'app-server', '--listen', 'stdio://'],
    cwd, env,
    defaultTimeoutMs: 10_000,
    onServerRequest: ({ method }) => {
      unexpectedRequests.push(method)
      throw new Error('No approval or tool handling is permitted in the fixture')
    },
  })
  client.start()
  await client.request('initialize', {
    clientInfo: { name: 'ghost-bot-text-boundary-fixture', version: '0.2.0' },
    capabilities: { experimentalApi: true },
  })
  client.notify('initialized')
  const result = await client.request('thread/start', {
    cwd, modelProvider: 'fixture', model: 'gpt-5.4', ephemeral: true,
    approvalPolicy: 'never', sandbox: 'read-only', environments: [],
  })
  assert.equal(typeof result?.thread?.id, 'string')
  await client.request('turn/start', {
    threadId: result.thread.id, input: [{ type: 'text', text: 'Test message, no external context.' }],
    environments: [], approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly', networkAccess: false },
  })
  const envelope = await Promise.race([captured, new Promise((_, reject) => {
    timeout = setTimeout(() => reject(new Error('No request reached the loopback fixture')), 15_000)
  })])
  assert.equal(envelope.authorization, undefined, 'Fixture unexpectedly received credentials')
  assert(Array.isArray(envelope.request?.tools), 'Responses tool inventory missing or invalid')
  const userTexts = envelope.request.input?.filter(item => item.role === 'user')
    .flatMap(item => item.content ?? []).filter(item => item.type === 'input_text').map(item => item.text)
  assert.deepEqual(userTexts, ['Test message, no external context.'], 'Unexpected user context in the fixture')
  const tools = envelope.request.tools.map(tool => tool.name ?? tool.type)
  assert.deepEqual(tools, [], 'Text-only pilot cannot advertise tools')
  assert.deepEqual(unexpectedRequests, [], 'Unexpected server request')
  console.log('PASS: zero tools on a synthetic text turn; no credentials, live inference, or installer.')
} finally {
  clearTimeout(timeout)
  try { await client?.close() }
  finally {
    server.closeAllConnections()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true })
  }
}
