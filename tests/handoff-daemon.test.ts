import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { GhostBotDaemon } from '../apps/daemon/src/server.ts'
import { gitFor } from '../apps/desktop/src/state/handoffGit.ts'

// Hand off against the real service: a made-up answer once hid that it stopped before it read anything (#311).
test('Hand off reads the branch and changed files of a bot whose folder was never allowed by hand', async t => {
  const root = realpathSync.native(mkdtempSync(join(realpathSync.native(tmpdir()), 'ghost-handoff-'))), folder = join(root, 'shop')
  mkdirSync(folder)
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd: folder })
  git('init', '-q', '-b', 'topic')
  writeFileSync(join(folder, 'shared.txt'), 'a\n')
  git('add', '.')
  git('commit', '-qm', 'First')
  writeFileSync(join(folder, 'shared.txt'), 'b\n')
  const socketPath = process.platform === 'win32' ? '\\\\.\\pipe\\ghost-handoff-' + randomUUID() : join(root, 's')
  const authToken = randomBytes(32).toString('hex')
  const daemon = new GhostBotDaemon({ authToken, socketPath, dataDir: join(root, 'state'), runtimeMode: 'mock' })
  t.after(async () => { await daemon.stop(); rmSync(root, { recursive: true, force: true, maxRetries: 5 }) })
  await daemon.start()
  const send = (path: string, body: unknown) => new Promise<never>((resolve, reject) => {
    const text = JSON.stringify(body)
    request({ socketPath, path, method: 'POST', headers: { authorization: 'Bearer ' + authToken, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, response => {
      let out = ''
      response.on('data', chunk => { out += chunk }).on('end', () => response.statusCode! < 300 ? resolve(JSON.parse(out) as never) : reject(new Error(`${path}: ${out}`)))
    }).on('error', reject).end(text)
  })
  const { projectId } = await send('/project-registry/register-selected', { path: folder }) as { projectId: string }
  const bot = await send('/bots', { name: 'Dev', description: '', instructions: '', avatar: { kind: 'preset', shape: 'ghost', color: '#292929', eyes: 'classic', rotation: 0, animation: false }, runtimeId: 'mock-offline',
    modelId: 'gpt-6.2-mock', effort: 'medium', workspacePath: folder, projectId, permission: 'ask-approval' }) as { id: string }
  const bridge = {
    resolveWorkspaceContext: (body: unknown) => send('/workspace/context', body), inspectWorkspaceGit: (body: unknown) => send('/workspace/git/inspect', body),
    listProjects: () => send('/project-registry/list', {}), listProjectWorktrees: (id: string) => send('/project-registry/worktrees', { projectId: id }),
    inspectProjectGitWrite: (body: unknown) => send('/project-registry/git/write-status', body),
  }
  const read = await gitFor(bridge as never, bot.id)
  assert.equal(read.branch, 'topic')
  // As root the service lists no files; it still names the branch.
  if (process.getuid?.() !== 0) assert.deepEqual([read.files, read.available], [['shared.txt'], true])
})
