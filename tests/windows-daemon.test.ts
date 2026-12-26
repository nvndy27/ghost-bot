import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { inspectGitPush, applyGitPush, createLocalPushFixture } from '../apps/daemon/src/projects/git-push.ts'
import { WindowsSecretStore } from '../apps/daemon/src/secrets/windows-store.ts'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'
import { windowsCodexEnv } from '../packages/runtime-adapters/codex/codex-app-server.ts'

// The real daemon, NTFS, Git for Windows and DPAPI. Nothing here can run on another system.
const skip = process.platform !== 'win32' && 'Windows only'
const temporary = (name: string) => realpathSync.native(mkdtempSync(join(realpathSync.native(tmpdir()), name)))
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })

function repository(folder: string) {
  mkdirSync(folder)
  git(folder, 'init', '-q', '-b', 'main')
  git(folder, 'config', 'user.name', 'Test')
  git(folder, 'config', 'user.email', 'test@example.invalid')
  writeFileSync(join(folder, 'crlf.txt'), 'one\r\ntwo\r\n')
  mkdirSync(join(folder, 'src'))
  writeFileSync(join(folder, 'src', 'a.txt'), 'a\n')
  git(folder, 'add', '.')
  git(folder, 'commit', '-qm', 'First')
}

test('projects, files and Git work over the named pipe', { skip }, async t => {
  const root = temporary('ghost-win-test-')
  const project = join(root, 'dự án một')
  repository(project)
  git(project, 'worktree', 'add', '-q', '-b', 'side', join(root, 'side tree'))
  const socketPath = '\\\\.\\pipe\\ghost-test-' + randomUUID()
  const authToken = randomBytes(32).toString('hex')
  const daemon = new GhostBotDaemon({ authToken, socketPath, dataDir: join(root, 'state'), runtimeMode: 'mock' })
  t.after(async () => { await daemon.stop(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }) })
  await daemon.start()

  const send = (path: string, body: unknown, token = authToken) => new Promise<{ status: number; body: any }>((resolve, reject) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const text = JSON.stringify(body)
    const call = request({ socketPath, path, method: 'POST', headers: { authorization: 'Bearer ' + token,
      'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, response => {
      let out = ''
      response.on('data', chunk => { out += chunk }).on('end', () => resolve({ status: response.statusCode!, body: JSON.parse(out) }))
    })
    call.on('error', reject).end(text)
  })
  const call = async (path: string, body: unknown) => {
    const result = await send('/project-registry/' + path, body)
    assert.equal(result.status, 200, `${path}: ${JSON.stringify(result.body)}`)
    return result.body
  }
  assert.equal((await send('/project-registry/list', {}, 'x'.repeat(64))).status, 401)

  const { projectId } = await call('register-selected', { path: project })
  assert.equal((await call('list', {})).projects[0].availability, 'available')
  const inventory = await call('worktrees', { projectId })
  assert.equal(inventory.kind, 'git', JSON.stringify(inventory))
  assert.equal(inventory.worktrees.length, 2, JSON.stringify(inventory))
  const target = { projectId, worktreeId: inventory.worktreeId }

  assert.deepEqual((await call('files/list', { projectId, relativePath: '' })).entries.map((entry: { name: string }) => entry.name).sort(), ['crlf.txt', 'src'])
  const file = await call('files/read', { projectId, relativePath: 'src/a.txt' })
  assert.equal(file.content, 'a\n')
  const content = 'xin chào\n'
  const ticket = await call('files/prepare-save', { projectId, relativePath: 'src/a.txt', expectedRevision: file.revision,
    generation: file.generation, digest: createHash('sha256').update(content).digest('hex') })
  await call('files/commit-save', { id: ticket.id, content })
  assert.equal(readFileSync(join(project, 'src', 'a.txt'), 'utf8'), content)

  // Only the saved file may show as changed; CRLF and file-mode differences are not changes.
  let state = await call('git/write-status', target)
  assert.deepEqual(state.files?.map((entry: { path: string }) => entry.path), ['src/a.txt'], JSON.stringify(state))
  const write = async (action: object) => call('git/apply-write', { id: (await call('git/prepare-write', { ...target, action })).id })
  await write({ kind: 'stage', path: 'src/a.txt', revision: state.revision })
  state = await call('git/write-status', target)
  assert.equal(state.files[0].staged, true, JSON.stringify(state))
  await write({ kind: 'commit', message: 'From Ghost Bot', revision: state.revision })
  assert.match(git(project, 'log', '-1', '--format=%s'), /^From Ghost Bot/)
  assert.equal(git(project, 'status', '--porcelain'), '')
  git(project, 'fsck', '--strict')
  const history = await call('git/inspect', { ...target, operationId: randomUUID(), view: { kind: 'history' } })
  assert.equal(history.commits?.length, 2, JSON.stringify(history))

  // A junction inside the project must not lead out of it.
  mkdirSync(join(root, 'outside'))
  writeFileSync(join(root, 'outside', 'secret.txt'), 'secret')
  symlinkSync(join(root, 'outside'), join(project, 'link'), 'junction')
  for (const relativePath of ['link/secret.txt', 'src/a.txt:stream', 'SRC~1/a.txt', '../outside/secret.txt'])
    assert.notEqual((await send('/project-registry/files/read', { projectId, relativePath })).status, 200, relativePath)

  // Same path, another folder: the registered identity no longer matches.
  renameSync(project, project + ' old')
  mkdirSync(project)
  assert.equal((await call('list', {})).projects[0].availability, 'changed')
})

test('push publishes exactly the reviewed commit', { skip }, async t => {
  const root = temporary('ghost-push-test-')
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const project = join(root, 'project')
  const remote = join(root, 'remote.git')
  repository(project)
  // A local clone would hard-link the objects, and linked metadata is refused.
  git(root, 'clone', '-q', '--bare', '--no-hardlinks', project, remote)
  git(project, 'remote', 'add', 'origin', 'https://github.com/example/project.git')
  git(project, 'switch', '-qc', 'feature')
  git(project, 'commit', '-q', '--allow-empty', '-m', 'Feature')
  const { identify, pinDirectory } = await import('../apps/daemon/src/projects/directory.ts')
  const signal = AbortSignal.timeout(60_000)
  const handle = await pinDirectory(project, signal)
  const registered = { path: project, identity: await identify(handle, project) }
  await handle.close()
  const push = await createLocalPushFixture(remote)
  const plan = await push.inspect(registered as Parameters<typeof inspectGitPush>[0], signal)
  // The remote already has the first commit on its default branch (#267).
  assert.equal(plan.outgoing?.count, 1)
  await push.apply(registered as Parameters<typeof applyGitPush>[0], plan.revision, signal)
  assert.equal(git(remote, 'rev-parse', 'feature'), git(project, 'rev-parse', 'HEAD'))
})

test('credentials are readable again but never stored as text', { skip }, t => {
  const root = temporary('ghost-secret-test-')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new WindowsSecretStore(root)
  const coord = { ownerId: 'local', providerId: 'gemini', accountRef: 'default' }
  store.storeProviderSecret(coord, 'Gemini', 'khoá-bí-mật-123')
  assert.equal(new WindowsSecretStore(root).resolveProviderSecret(coord), 'khoá-bí-mật-123')
  const stored = execFileSync('cmd.exe', ['/c', 'type', join(root, 'secrets', '*')], { stdio: ['ignore', 'pipe', 'ignore'] })
  assert.equal(stored.includes('123'), false)
  assert.equal(store.deleteProviderSecret(coord), true)
  assert.throws(() => store.resolveProviderSecret(coord))
})

test('a PowerShell command Codex runs leaves no module cache in the project', { skip }, t => {
  const root = temporary('ghost-win-cache-')
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const run = (name: string, extra: NodeJS.ProcessEnv) => {
    const project = join(root, name), profile = join(root, name + '-profile')
    mkdirSync(project); mkdirSync(profile)
    // The cache is written in the background some seconds after a module loads.
    execFileSync(join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', 'Get-Command Get-FileHash | Out-Null; Get-FileHash $PSHOME\\powershell.exe | Out-Null; Start-Sleep 15'],
      { cwd: project, env: { ...windowsCodexEnv(profile), PATH: process.env.PATH, ...extra }, timeout: 60_000 })
    return existsSync(join(project, 'Microsoft'))
  }
  t.diagnostic('without the setting the cache lands in the project: ' + run('before', { PSModuleAnalysisCachePath: undefined }))
  assert.equal(run('after', {}), false)
})
